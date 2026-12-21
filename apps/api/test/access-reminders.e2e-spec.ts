import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { confirmPhone, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { DB } = await import('../src/db/db.module.js');
const { users } = await import('../src/db/schema.js');
const { MailService } = await import('../src/mail/mail.service.js');
const { AccessRemindersService } =
  await import('../src/access/access-reminders.service.js');
type Db = import('../src/db/db.module.js').Db;

const DAY = 24 * 3600 * 1000;

describe('Trial and subscription reminders (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let mail: InstanceType<typeof MailService>;
  let reminders: InstanceType<typeof AccessRemindersService>;

  const mailsTo = (to: string) =>
    mail.outbox
      .filter((m) => m.to === to && /(essai|abonnement)/.test(m.subject))
      .map((m) => m.subject);

  async function account(email: string) {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Salwa',
        lastName: 'Idrissi',
        profession: 'speech_therapy',
        organization: { name: `Cabinet ${email}`, kind: 'solo_practice' },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    const [u] = await db
      .select()
      .from(users)
      .where(eq(users.id, res.body.user.id));
    return u!;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DB);
    mail = app.get(MailService);
    reminders = app.get(AccessRemindersService);
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app.close();
  });

  it('reminds 3 days and 1 day before the trial ends, then once when it has ended', async () => {
    const u = await account('rappel.essai@example.ma');
    const end = u.trialEndsAt!.getTime();
    const at = (msBeforeEnd: number) => new Date(end - msBeforeEnd);

    await reminders.sweep(at(5 * DAY));
    expect(mailsTo(u.email)).toEqual([]);

    await reminders.sweep(at(2.5 * DAY));
    await reminders.sweep(at(2 * DAY)); // same window: not sent twice
    expect(mailsTo(u.email)).toEqual([
      'Votre essai Taqrir se termine dans 3 jours',
    ]);

    await reminders.sweep(at(0.5 * DAY));
    expect(mailsTo(u.email).at(-1)).toBe('Dernier jour de votre essai Taqrir');

    await reminders.sweep(at(-1 * 3600 * 1000));
    await reminders.sweep(at(-DAY));
    expect(mailsTo(u.email)).toHaveLength(3);
    expect(mailsTo(u.email).at(-1)).toBe('Votre essai Taqrir est terminé');

    const last = mail.outbox.filter((m) => m.to === u.email).at(-1)!;
    expect(last.text).toContain('/app/settings#abonnement');
    expect(last.text).toContain('Vos dossiers restent conservés');

    const [after] = await db
      .select({ s: users.accessStatus })
      .from(users)
      .where(eq(users.id, u.id));
    expect(after!.s).toBe('expired');
  });

  it('a long-expired account gets nothing, and an extended trial is reminded again', async () => {
    const u = await account('rappel.ancien@example.ma');
    const end = u.trialEndsAt!.getTime();

    await reminders.sweep(new Date(end + 10 * DAY));
    expect(mailsTo(u.email)).toEqual([]);

    // Admin extends the trial: a new end date means its reminders go out again.
    const newEnd = new Date(end + 30 * DAY);
    await db
      .update(users)
      .set({ trialEndsAt: newEnd })
      .where(eq(users.id, u.id));
    await reminders.sweep(new Date(newEnd.getTime() - 2 * DAY));
    expect(mailsTo(u.email)).toEqual([
      'Votre essai Taqrir se termine dans 3 jours',
    ]);
  });

  it('reminds 7 days before a paid period ends and when it ends; admins and suspended accounts are skipped', async () => {
    const paid = await account('rappel.abonne@example.ma');
    const paidUntil = new Date(paid.trialEndsAt!.getTime() + 60 * DAY);
    await db.update(users).set({ paidUntil }).where(eq(users.id, paid.id));

    const staff = await account('rappel.staff@example.ma');
    await db
      .update(users)
      .set({ isPlatformAdmin: true, paidUntil })
      .where(eq(users.id, staff.id));
    const off = await account('rappel.suspendu@example.ma');
    await db
      .update(users)
      .set({ paidUntil, suspendedAt: new Date() })
      .where(eq(users.id, off.id));

    await reminders.sweep(new Date(paidUntil.getTime() - 20 * DAY));
    expect(mailsTo(paid.email)).toEqual([]);

    await reminders.sweep(new Date(paidUntil.getTime() - 6 * DAY));
    expect(mailsTo(paid.email)).toEqual([
      'Votre abonnement Taqrir se termine dans 7 jours',
    ]);

    await reminders.sweep(new Date(paidUntil.getTime() + 3600 * 1000));
    expect(mailsTo(paid.email).at(-1)).toBe(
      'Votre abonnement Taqrir est terminé',
    );

    expect(mailsTo(staff.email)).toEqual([]);
    expect(mailsTo(off.email)).toEqual([]);
  });
});
