# Taqrir

[![tests](https://github.com/NagiAk/Taqrir/actions/workflows/tests.yml/badge.svg)](https://github.com/NagiAk/Taqrir/actions/workflows/tests.yml)

Taqrir is a reporting tool for speech therapists and psychologists in Morocco. During an assessment you fill in a structured questionnaire (on a laptop, or on a phone with a bad connection), and Taqrir drafts the report from your answers in French, Arabic or Darija. You read it, fix it, maybe edit it with a colleague, then send it to the family.

Around that there's everything a small practice deals with every week: patient files and consents, a calendar with SMS reminders, therapy follow-up with goals and home exercises, invoices and receipts in dirhams, and the law 09-08 side of things (access log, export, erasure, retention).

Not in production yet. Everything here runs on one machine.

![Therapy follow-up in French, with goals and session scores](docs/screenshots/therapy.png)

![Weekly calendar in Arabic, right to left](docs/screenshots/calendar-arabic.png)

The screenshots come from the demo clinic. The patients are fictional.

## What it does

- Patient files with parents/guardians, consents, categories (who in the clinic can see which files)
- Assessment templates: built-in ones, your own, or generated with AI from a description. A shared library lets practitioners copy each other's question lists
- Session form that saves as you type and keeps working offline
- Report drafted by Claude from the answers (anonymized before it leaves the server), or assembled without AI
- Report editor with live co-editing, a discussion thread, a writing assistant, print and Word export
- Score norms by age, and progress across assessments
- Therapy follow-up: goals, scored sessions, home exercises the family ticks from their phone, doctor's prescriptions and the session calendar for AMO claims
- Calendar with reminders the day before (SMS, WhatsApp later)
- Invoices, receipts, care certificates, per-patient balances, CSV for the accountant
- Links for families: read a report, sign consents, follow exercises. Opened with the child's birth date
- Data protection: access log, file export, permanent deletion, retention review, a CNDP declaration draft, whole-clinic ZIP export
- Accounts: SMS-confirmed phone, 14-day trial, paid periods recorded by hand, 2FA
- Admin area for the Taqrir team: accounts, statistics, error tracking, AI cost, support access
- French and Arabic interface (right to left)
- A demo clinic anyone can open from the home page, erased after 24 hours

The details of each feature, with the rules behind them, are in [docs/features.md](docs/features.md). Every API route is listed in [docs/api.md](docs/api.md).

## Stack

| | |
|---|---|
| `apps/web` | Next.js 16, React 19, TypeScript, Tailwind 4, TipTap + Yjs for the editor. Port 3000 |
| `apps/api` | NestJS 12, Drizzle ORM, zod, Hocuspocus for live editing. Port 3001, everything under `/api` |
| Database | MySQL 8.4 in Docker, host port 3310 |
| E-mail in dev | Mailpit, inbox at http://localhost:8025 |
| AI | Claude through the Anthropic SDK (optional) |

The browser only ever talks to the web app. Next.js proxies `/api/*` to the API (see `apps/web/next.config.ts`), so the refresh cookie stays first-party and there's no CORS to deal with.

## Running it locally

You need Docker Desktop and Node 24.

The first time, create the API's env file and fill in the three keys:

```bash
cd apps/api
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # run 3 times
```

Paste the outputs into `DATA_ENCRYPTION_KEY`, `BLIND_INDEX_KEY` and `JWT_SECRET`. Then install packages in both apps (the API runs in Docker, but the tests and migrations run from your machine):

```bash
cd apps/api && npm install
cd ../web && npm install
```

After that, every time:

```bash
docker compose up -d          # from the project root: MySQL, the API, Mailpit
cd apps/web && npm run dev    # http://localhost:3000
```

The API container runs the migrations and syncs the built-in templates when it starts. The quickest way in is "Essayer la démo" on the home page. Keep your own local test logins in `docs/dev-accounts.md`, which git ignores.

A few things worth knowing:

- After changing API code, rebuild its container: `docker compose up -d --build api`.
- For hot reload on the API, stop the container (`docker compose stop api`) and run `npm run start:dev` in `apps/api`.
- If Docker Desktop was closed, everything stops with it, including the web app's proxy target. Start Docker again and run `docker compose up -d`.
- Text messages aren't sent anywhere yet. In dev they land in Mailpit as e-mails to `sms-212…@sms.taqrir.test`, which is where you'll find the phone confirmation codes.

### Changing the database

Edit `apps/api/src/db/schema.ts`, then in `apps/api`:

```bash
npx drizzle-kit generate --name what_changed
npm run db:migrate
```

Or rebuild the API container, which migrates on start. [docs/schema.md](docs/schema.md) walks through every table and the reasons behind them; `schema.ts` has the exact columns.

## Configuration

The API reads `apps/api/.env`. Only the first block is required, the rest has sensible defaults.

| Variable | Default | What it's for |
|---|---|---|
| `DATABASE_URL` | | MySQL connection (Compose overrides it inside Docker) |
| `DATA_ENCRYPTION_KEY` | | 32 bytes, base64. Encrypts patient data and audio. **Lose it and the data is gone**, so back it up somewhere other than the database |
| `BLIND_INDEX_KEY` | | 32 bytes, base64. HMAC for exact lookups on encrypted columns |
| `JWT_SECRET` | | At least 32 characters |
| `WEB_ORIGIN` | `http://localhost:3000` | Used in links inside e-mails |
| `TRUST_PROXY` | | The reverse proxy's address, so rate limits and the audit log see real IPs |
| `COOKIE_SECURE` | | `true` in production (HTTPS) |
| `ANTHROPIC_API_KEY` | | Without it, reports are drafted offline from the answers |
| `AI_PROVIDER` | `anthropic` with a key, else `offline` | Force `offline` to turn AI off |
| `AI_MODEL`, `AI_EFFORT` | `claude-opus-5-5`, `medium` | |
| `AI_PRICE_INPUT_PER_MTOK`, `AI_PRICE_OUTPUT_PER_MTOK` | `4`, `20` | Only for the cost estimate in the admin area |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | | No `SMTP_HOST` means nothing is sent and a line is logged |
| `SMS_TRANSPORT` | `mail` with SMTP, else `log` | No real SMS provider yet |
| `TRIAL_DAYS` | `14` | |
| `REMINDERS_INTERVAL_MINUTES` | `60` | Trial/subscription reminder e-mails, `0` turns them off |
| `APPOINTMENT_REMINDERS_INTERVAL_MINUTES` | `10` | `0` turns them off |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE`, `WHATSAPP_API_VERSION` | template `rappel_rendez_vous` | Untested against Meta so far |
| `SUPPORT_EMAIL` | `contact@taqrir.ma` | Placeholder |
| `AUDIO_STORAGE_DIR`, `AUDIO_MAX_MB` | `storage/audio`, `150` | |
| `TRANSCRIPTION_PROVIDER` | `offline` | The only option for now, writes a placeholder transcript |
| `DEMO_ENABLED`, `DEMO_HOURS`, `DEMO_RATE_LIMIT` | `true`, `24`, `5` | |
| `APP_VERSION` | `dev` | Shown on the admin errors page and in `/api/health` |

The web app only has optional ones: `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_SUPPORT_PHONE` (shown on the paywall) and `NEXT_PUBLIC_COLLAB_URL` (live editing WebSocket; by default the same host, or port 3001 in dev).

## How it's put together

**Clinics and roles.** Every user belongs to one or more organizations: a solo practice, a clinic, a center. Roles are owner, admin, practitioner and assistant. Assistants handle the calendar, patient identity and billing, but never see clinical content (sessions, reports, audio, therapy notes). A clinic can also split its team into categories, and then a file with categories is only visible to their members plus the owners and admins. Platform admins (the Taqrir team) are a separate flag on the user, not a clinic role.

The web app sends `X-Organization-Id` on every request. `OrgGuard` checks membership, role, the clinic's 2FA rule and the account's access status, and every query on clinic data filters by that organization. A patient the user can't see gets the same 404 as one that doesn't exist.

**Encryption.** Names, contact details, answers, reports, notes, transcripts and audio are encrypted in the API with AES-256-GCM before they reach MySQL. Search on names happens in memory after decryption (fine for a clinic's few thousand patients). Exact lookups use a blind index.

**Audit log.** Every read and write on patient data goes into `audit_logs`, with ids and never content. It's what the "Journal des accès" on each file is built from. Actions done during support access carry the admin's id.

**AI.** Before anything goes to Claude, the patient's and parents' names, phone numbers and e-mails are swapped for placeholders, and only age and sex are sent, never the birth date. The first name is put back afterwards. It can't catch every way a person can be named in free text, which is one reason the practitioner reviews every draft. Calls are logged in `ai_generations` (model, tokens, latency), never their content. Without a key, or in tests, or in a demo clinic, everything still works with plain drafts built from the answers.

**Sign-in.** Short access token (15 min) plus a refresh token in an httpOnly cookie, rotated on every use. A rotated token that comes back is handled three ways: a lost reply gets a new token, two tabs racing get a soft `refresh_race`, anything else is treated as theft and ends all of the user's sessions. Optional TOTP 2FA with recovery codes; a clinic can make it mandatory.

## Tests

In `apps/api`:

```bash
npx vitest run       # unit tests
npm run test:e2e     # end-to-end, against a separate taqrir_test database
npm run lint
```

The e2e tests need the MySQL container running. They never call a real AI provider, and e-mails and texts are kept in memory.

In `apps/web`:

```bash
npx tsc --noEmit -p .
npx eslint src --quiet
```

## Before going live

Nothing's deployed yet. When it is:

- Route `/api/*` from the reverse proxy straight to the API, not through Next.js, set `TRUST_PROXY`, and make sure WebSocket upgrades on `/api/collab` get through.
- `COOKIE_SECURE=true`, fresh keys (never the dev ones), and a backup of `DATA_ENCRYPTION_KEY` kept apart from the database backups.
- A real SMTP provider, and an SMS provider plugged into `src/sms/sms.service.ts`.
- An uptime monitor (UptimeRobot or similar) on `GET /api/health`, and `APP_VERSION` set per build.
- Database and audio backups. Not done yet.
- The legal side: CNDP declaration, the AI provider's data terms (it's outside Morocco), and the consent wording for audio and AI. The app helps with drafts, it doesn't replace a lawyer.

## Known gaps

- No SMS provider and no real speech-to-text provider. Both have a placeholder that keeps the flow working.
- WhatsApp reminders are written but untested against Meta.
- No backups yet.
- The session form works offline only once the page is loaded. There's no service worker.
- The built-in templates are drafts and need review by practising clinicians.
- AMO/CNOPS rules (sessions covered, prior approval, filing deadlines) couldn't be confirmed from official sources, so the app tracks prescriptions and prints the session calendar but doesn't enforce any of them.
- Prices aren't decided, so the landing page doesn't show any.
