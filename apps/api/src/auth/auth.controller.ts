import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser, Public, NoImpersonation } from '../common/decorators.js';
import { clientInfo, type AuthUser } from '../common/types.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { EmailVerificationService } from './email-verification.service.js';
import { PhoneVerificationService } from '../access/phone-verification.service.js';
import { PasswordService } from './password.service.js';
import { TwoFactorService, type MfaChallenge } from './two-factor.service.js';
import { AuthService, REFRESH_RACE } from './auth.service.js';
import {
  disableTwoFactorSchema,
  enableTwoFactorSchema,
  loginSchema,
  loginTwoFactorSchema,
  passwordOnlySchema,
  verifyEmailSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  registerInvitedSchema,
  sendPhoneCodeSchema,
  verifyPhoneSchema,
  resetPasswordSchema,
  type ChangePasswordInput,
  type ResetPasswordInput,
  registerSchema,
  updateProfileSchema,
  type LoginInput,
  type RegisterInput,
  type RegisterInvitedInput,
  type UpdateProfileInput,
} from './auth.schemas.js';
import type { IssuedSession } from './tokens.service.js';

export const REFRESH_COOKIE = 'taqrir_rt';
const REFRESH_COOKIE_PATH = '/api/auth';

/** The refresh token goes in an http-only cookie, never in the response body. */
export function setRefreshCookie(res: Response, session: IssuedSession) {
  res.cookie(REFRESH_COOKIE, session.refreshToken, {
    httpOnly: true,
    secure:
      (process.env.COOKIE_SECURE ??
        String(process.env.NODE_ENV === 'production')) === 'true',
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    expires: session.refreshExpiresAt,
  });
}

const authLimit = () => Number(process.env.AUTH_RATE_LIMIT ?? 10);

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly passwords: PasswordService,
    private readonly twoFactor: TwoFactorService,
    private readonly verification: EmailVerificationService,
    private readonly phones: PhoneVerificationService,
  ) {}

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @Post('register')
  async register(
    @Body(new ZodPipe(registerSchema)) body: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(await this.auth.register(body, clientInfo(req)), res);
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @Post('register-invited')
  async registerInvited(
    @Body(new ZodPipe(registerInvitedSchema)) body: RegisterInvitedInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      await this.auth.registerInvited(body, clientInfo(req)),
      res,
    );
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respondOrChallenge(
      await this.auth.login(body, clientInfo(req)),
      res,
    );
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login/2fa')
  async loginTwoFactor(
    @Body(new ZodPipe(loginTwoFactorSchema))
    body: { mfaToken: string; code: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      await this.twoFactor.completeLogin(
        body.mfaToken,
        body.code,
        clientInfo(req),
      ),
      res,
    );
  }

  /** Public: the link may be opened on a device where the user isn't signed in. */
  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @Post('verify-email')
  verifyEmail(
    @Body(new ZodPipe(verifyEmailSchema)) body: { token: string },
    @Req() req: Request,
  ) {
    return this.verification.verify(body.token, clientInfo(req));
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('verify-email/resend')
  async resendVerification(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return { result: await this.verification.send(user.id, clientInfo(req)) };
  }

  @Get('2fa')
  twoFactorStatus(@CurrentUser() user: AuthUser) {
    return this.twoFactor.status(user.id);
  }

  @HttpCode(200)
  @NoImpersonation()
  @Post('2fa/setup')
  twoFactorSetup(@CurrentUser() user: AuthUser) {
    return this.twoFactor.setup(user.id);
  }

  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @NoImpersonation()
  @Post('2fa/enable')
  twoFactorEnable(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(enableTwoFactorSchema)) body: { code: string },
    @Req() req: Request,
  ) {
    return this.twoFactor.enable(user.id, body.code, clientInfo(req));
  }

  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(204)
  @NoImpersonation()
  @Post('2fa/disable')
  async twoFactorDisable(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(disableTwoFactorSchema))
    body: { password: string; code: string },
    @Req() req: Request,
  ) {
    await this.twoFactor.disable(
      user.id,
      body.password,
      body.code,
      clientInfo(req),
    );
  }

  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @NoImpersonation()
  @Post('2fa/recovery-codes')
  twoFactorRecoveryCodes(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(passwordOnlySchema)) body: { password: string },
    @Req() req: Request,
  ) {
    return this.twoFactor.regenerateRecoveryCodes(
      user.id,
      body.password,
      clientInfo(req),
    );
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!raw) throw new UnauthorizedException('No session');
    try {
      return await this.respond(
        await this.auth.refresh(raw, clientInfo(req)),
        res,
      );
    } catch (err) {
      // On a race the browser already holds the winning tab's new cookie: keep it.
      const lostRace =
        err instanceof UnauthorizedException &&
        (err.getResponse() as { code?: string }).code === REFRESH_RACE;
      if (!lostRace) this.clearCookie(res);
      throw err;
    }
  }

  /** Always 202: the reply never says whether the address has an account. */
  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(202)
  @Post('forgot-password')
  forgotPassword(
    @Body(new ZodPipe(forgotPasswordSchema)) body: { email: string },
    @Req() req: Request,
  ) {
    this.passwords.requestReset(body.email, clientInfo(req));
    return { ok: true };
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @Get('reset-password/:token')
  resetLookup(@Param('token') token: string) {
    return this.passwords.lookup(token);
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @Post('reset-password')
  async resetPassword(
    @Body(new ZodPipe(resetPasswordSchema)) body: ResetPasswordInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respondOrChallenge(
      await this.passwords.reset(body.token, body.password, clientInfo(req)),
      res,
    );
  }

  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @NoImpersonation()
  @Post('change-password')
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(changePasswordSchema)) body: ChangePasswordInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      await this.passwords.change(
        user.id,
        body.currentPassword,
        body.newPassword,
        clientInfo(req),
      ),
      res,
    );
  }

  @Public()
  @HttpCode(204)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const raw = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (raw) await this.auth.logout(raw, clientInfo(req));
    this.clearCookie(res);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @NoImpersonation()
  @Post('phone')
  sendPhoneCode(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(sendPhoneCodeSchema)) body: { phone?: string },
    @Req() req: Request,
  ) {
    return this.phones.send(user.id, body.phone, clientInfo(req));
  }

  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @NoImpersonation()
  @Post('phone/verify')
  async verifyPhone(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(verifyPhoneSchema)) body: { code: string },
    @Req() req: Request,
  ) {
    const { startedTrial } = await this.phones.verify(
      user.id,
      body.code,
      clientInfo(req),
    );
    return { startedTrial, user: await this.auth.me(user.id) };
  }

  @NoImpersonation()
  @Patch('me')
  updateMe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(updateProfileSchema)) body: UpdateProfileInput,
    @Req() req: Request,
  ) {
    return this.auth.updateProfile(user.id, body, clientInfo(req));
  }

  private async respond(session: IssuedSession, res: Response) {
    setRefreshCookie(res, session);
    return {
      accessToken: session.accessToken,
      user: await this.auth.me(session.userId),
    };
  }

  private respondOrChallenge(
    result: IssuedSession | MfaChallenge,
    res: Response,
  ) {
    return 'mfaRequired' in result ? result : this.respond(result, res);
  }

  private clearCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
  }
}
