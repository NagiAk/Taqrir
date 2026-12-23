import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull, lt } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { DB, type Db } from '../db/db.module.js';
import { refreshTokens, users } from '../db/schema.js';
import type { ClientInfo } from '../common/types.js';

export const ACCESS_TOKEN_TTL = '15m';
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type IssuedSession = {
  userId: string;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
};

export type RotateResult =
  | { ok: true; session: IssuedSession; recovered: boolean }
  | {
      ok: false;
      reason: 'unknown' | 'expired' | 'reused' | 'race' | 'user_gone';
      userId?: string;
    };

/** A rotated token replayed within this window is a concurrent refresh, not a theft. */
export const ROTATION_GRACE_MS = 10_000;

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

@Injectable()
export class TokensService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly jwt: JwtService,
  ) {}

  signAccessToken(userId: string, email: string): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId, email, typ: 'access' },
      { expiresIn: ACCESS_TOKEN_TTL },
    );
  }

  async issue(
    userId: string,
    email: string,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const refresh = this.newRefreshToken();
    // Every refresh adds a row: a sign-in clears the user's expired ones.
    await this.db
      .delete(refreshTokens)
      .where(
        and(
          eq(refreshTokens.userId, userId),
          lt(refreshTokens.expiresAt, new Date()),
        ),
      );
    await this.db.insert(refreshTokens).values({
      id: refresh.id,
      userId,
      tokenHash: refresh.hash,
      expiresAt: refresh.expiresAt,
      ip: client.ip,
      userAgent: client.userAgent,
    });
    return {
      userId,
      accessToken: await this.signAccessToken(userId, email),
      refreshToken: refresh.raw,
      refreshExpiresAt: refresh.expiresAt,
    };
  }

  /**
   * Exchanges a refresh token for a new one (rotation). A rotated token presented again is
   * a lost reply if its replacement was never used (recovered), a tab race within
   * ROTATION_GRACE_MS, and otherwise a leak: every session of that user is revoked.
   */
  async rotate(raw: string, client: ClientInfo): Promise<RotateResult> {
    const outcome = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, sha256(raw)))
        .for('update');

      if (!row) return { ok: false as const, reason: 'unknown' as const };

      if (row.expiresAt.getTime() <= Date.now()) {
        return {
          ok: false as const,
          reason: 'expired' as const,
          userId: row.userId,
        };
      }

      // Set when this token was already rotated but its replacement never reached the client.
      let lostReplacementId: string | null = null;

      if (row.revokedAt) {
        const [successor] = row.replacedById
          ? await tx
              .select({
                id: refreshTokens.id,
                revokedAt: refreshTokens.revokedAt,
              })
              .from(refreshTokens)
              .where(eq(refreshTokens.id, row.replacedById))
              .for('update')
          : [];

        if (successor && successor.revokedAt === null) {
          // The replacement was never used: the reply carrying it was lost (network drop,
          // server restart). This is the client retrying, not a thief. Issue a new token
          // and retire the lost one. Theft is still caught once both parties use the family.
          lostReplacementId = successor.id;
        } else if (
          successor &&
          Date.now() - row.revokedAt.getTime() < ROTATION_GRACE_MS
        ) {
          // Two tabs refreshing at once, and the winner already used the replacement.
          // Refuse without treating it as theft; the tab retries with the newer cookie.
          return {
            ok: false as const,
            reason: 'race' as const,
            userId: row.userId,
          };
        } else {
          // A token whose replacement is in use (or that was logged out) came back: theft.
          await tx
            .update(refreshTokens)
            .set({ revokedAt: new Date() })
            .where(
              and(
                eq(refreshTokens.userId, row.userId),
                isNull(refreshTokens.revokedAt),
              ),
            );
          return {
            ok: false as const,
            reason: 'reused' as const,
            userId: row.userId,
          };
        }
      }

      const [user] = await tx
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(and(eq(users.id, row.userId), isNull(users.deletedAt)));
      if (!user)
        return {
          ok: false as const,
          reason: 'user_gone' as const,
          userId: row.userId,
        };

      const next = this.newRefreshToken();
      await tx.insert(refreshTokens).values({
        id: next.id,
        userId: user.id,
        tokenHash: next.hash,
        expiresAt: next.expiresAt,
        ip: client.ip,
        userAgent: client.userAgent,
      });
      if (lostReplacementId) {
        // Retire the replacement nobody received; presenting it later counts as theft.
        await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date(), replacedById: null })
          .where(eq(refreshTokens.id, lostReplacementId));
      }
      await tx
        .update(refreshTokens)
        .set({ revokedAt: row.revokedAt ?? new Date(), replacedById: next.id })
        .where(eq(refreshTokens.id, row.id));

      return {
        ok: true as const,
        user,
        next,
        recovered: lostReplacementId !== null,
      };
    });

    if (!outcome.ok) return outcome;
    return {
      ok: true,
      recovered: outcome.recovered,
      session: {
        userId: outcome.user.id,
        accessToken: await this.signAccessToken(
          outcome.user.id,
          outcome.user.email,
        ),
        refreshToken: outcome.next.raw,
        refreshExpiresAt: outcome.next.expiresAt,
      },
    };
  }

  async revokeAll(userId: string): Promise<void> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)),
      );
  }

  async revoke(raw: string): Promise<string | null> {
    const hash = sha256(raw);
    const [row] = await this.db
      .select({ id: refreshTokens.id, userId: refreshTokens.userId })
      .from(refreshTokens)
      .where(
        and(eq(refreshTokens.tokenHash, hash), isNull(refreshTokens.revokedAt)),
      );
    if (!row) return null;
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(refreshTokens.id, row.id));
    return row.userId;
  }

  private newRefreshToken() {
    const raw = randomBytes(48).toString('base64url');
    return {
      id: uuidv7(),
      raw,
      hash: sha256(raw),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    };
  }
}
