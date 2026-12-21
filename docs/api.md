# API routes

Every route the API serves, grouped by area. They all live under `/api` on port 3001; in the browser they go through the web app's proxy.

The access rules, so they don't have to be repeated on every line:

- Every route needs a bearer access token unless it's marked **public**.
- Routes on clinic data also need `X-Organization-Id` (it can be left out when the user is in one clinic only). They check membership and role, the clinic's 2FA rule and the account's access status, which is where `403 phone_unverified`, `access_expired`, `account_suspended` and `two_factor_required` come from.
- A patient the user can't see answers 404, same as one that doesn't exist. Sessions, reports, recordings, therapy and invoices follow their patient.
- Errors look like `{message, code?}`. The `code` is stable (`consent_required`, `version_conflict`, `overlap`…) and it's what the web app reacts to. Invalid bodies get 400 with `{message: "Validation failed", issues: [{path, message}]}`.

Request and response shapes are the zod schemas next to each controller (`*.schemas.ts`). This list was generated from the controllers, so if the two ever disagree, the controllers are right.

## Auth and profile

Access tokens last 15 minutes. The refresh token is an httpOnly cookie (`taqrir_rt`, 30 days), rotated on each refresh. When 2FA is on, login answers `{mfaRequired, mfaToken}` instead of a session, and `/auth/login/2fa` finishes it. Password, 2FA and phone routes are refused during support access. The sensitive ones are limited to 10 requests a minute per IP.

| | Route | |
|---|---|---|
| POST | `/api/auth/register` | public |
| POST | `/api/auth/register-invited` | public |
| POST | `/api/auth/login` | public |
| POST | `/api/auth/login/2fa` | public |
| POST | `/api/auth/verify-email` | public |
| POST | `/api/auth/verify-email/resend` |  |
| GET | `/api/auth/2fa` |  |
| POST | `/api/auth/2fa/setup` |  |
| POST | `/api/auth/2fa/enable` |  |
| POST | `/api/auth/2fa/disable` |  |
| POST | `/api/auth/2fa/recovery-codes` |  |
| POST | `/api/auth/refresh` | public |
| POST | `/api/auth/forgot-password` | public |
| GET | `/api/auth/reset-password/:token` | public |
| POST | `/api/auth/reset-password` | public |
| POST | `/api/auth/change-password` |  |
| POST | `/api/auth/logout` | public |
| GET | `/api/auth/me` |  |
| POST | `/api/auth/phone` |  |
| POST | `/api/auth/phone/verify` |  |
| PATCH | `/api/auth/me` |  |

## Organizations, team and invitations

`/organizations/current` is the clinic named in `X-Organization-Id`. Editing it and managing members and invitations is for owners and admins, but anyone can remove themselves (that's leaving). An invitation link only appears in the response that created it.

| | Route | |
|---|---|---|
| GET | `/api/organizations` |  |
| GET | `/api/organizations/current` |  |
| PATCH | `/api/organizations/current` |  |
| GET | `/api/organizations/current/members` |  |
| PATCH | `/api/organizations/current/members/:userId` |  |
| DELETE | `/api/organizations/current/members/:userId` |  |
| GET | `/api/organizations/current/invitations` |  |
| POST | `/api/organizations/current/invitations` |  |
| DELETE | `/api/organizations/current/invitations/:id` |  |
| GET | `/api/invitations/:token` | public |
| POST | `/api/invitations/:token/accept` |  |

## Categories

Any member can read them. Owners and admins create, rename, delete (only when empty) and appoint leads. A lead adds and removes the plain members of their category.

| | Route | |
|---|---|---|
| GET | `/api/organizations/current/categories` |  |
| GET | `/api/organizations/current/categories/overview` |  |
| POST | `/api/organizations/current/categories` |  |
| PATCH | `/api/organizations/current/categories/:id` |  |
| DELETE | `/api/organizations/current/categories/:id` |  |
| PUT | `/api/organizations/current/categories/:id/members/:userId` |  |
| DELETE | `/api/organizations/current/categories/:id/members/:userId` |  |
| PUT | `/api/patients/:id/categories` |  |

## Patients

Any member, assistants included, manages identity, guardians and consents. Archiving is for clinicians and managers. Every call is audited.

| | Route | |
|---|---|---|
| GET | `/api/patients` |  |
| POST | `/api/patients` |  |
| GET | `/api/patients/:id` |  |
| PATCH | `/api/patients/:id` |  |
| POST | `/api/patients/:id/archive` |  |
| POST | `/api/patients/:id/restore` |  |
| POST | `/api/patients/:id/guardians` |  |
| DELETE | `/api/patients/:id/guardians/:guardianId` |  |
| POST | `/api/patients/:id/consents` |  |
| POST | `/api/patients/:id/consents/:consentId/revoke` |  |

## Templates and library

Assistants can read templates but not change them. `POST /templates/generate` proposes a template with AI and saves nothing (5 a minute). Taking a library entry down (`/library/:id/remove`) is for platform admins.

| | Route | |
|---|---|---|
| GET | `/api/templates/:id/library` |  |
| PUT | `/api/templates/:id/library` |  |
| DELETE | `/api/templates/:id/library` |  |
| GET | `/api/library` |  |
| GET | `/api/library/:id` |  |
| POST | `/api/library/:id/copy` |  |
| POST | `/api/library/:id/remove` |  |
| GET | `/api/templates` |  |
| POST | `/api/templates` |  |
| POST | `/api/templates/generate` |  |
| GET | `/api/templates/:id` |  |
| POST | `/api/templates/:id/duplicate` |  |
| PATCH | `/api/templates/:id` |  |
| DELETE | `/api/templates/:id` |  |

## Sessions

Clinicians and managers only, never assistants. Creating one needs the `data_processing` consent. `PUT /sessions/:id/answers` is a partial save: `{answers: {fieldKey: value | null}}`.

| | Route | |
|---|---|---|
| GET | `/api/sessions` |  |
| GET | `/api/sessions/progress` |  |
| POST | `/api/sessions` |  |
| GET | `/api/sessions/:id` |  |
| PATCH | `/api/sessions/:id` |  |
| PUT | `/api/sessions/:id/answers` |  |

## Recordings

Clinicians only. Uploading needs the `audio_recording` consent (multipart `audio`, 20 a minute). Every listen is audited.

| | Route | |
|---|---|---|
| GET | `/api/sessions/:sessionId/recordings` |  |
| POST | `/api/sessions/:sessionId/recordings` |  |
| GET | `/api/sessions/:sessionId/recordings/:id/audio` |  |
| POST | `/api/sessions/:sessionId/recordings/:id/transcribe` |  |
| PUT | `/api/sessions/:sessionId/recordings/:id/transcript` |  |
| DELETE | `/api/sessions/:sessionId/recordings/:id/audio` |  |
| DELETE | `/api/sessions/:sessionId/recordings/:id` |  |

## Reports

Clinicians only, every access audited. AI drafts are limited to 10 a minute, the assistant and step-to-text to 20. `/report/assist` streams newline-delimited JSON. Live editing goes over the WebSocket at `/api/collab`, not through these routes.

| | Route | |
|---|---|---|
| GET | `/api/sessions/:sessionId/report` |  |
| POST | `/api/sessions/:sessionId/report` |  |
| PUT | `/api/sessions/:sessionId/report` |  |
| POST | `/api/sessions/:sessionId/report/steps/:stepKey/text` |  |
| POST | `/api/sessions/:sessionId/report/assist` |  |
| POST | `/api/sessions/:sessionId/report/finalize` |  |
| POST | `/api/sessions/:sessionId/report/reopen` |  |
| GET | `/api/sessions/:sessionId/report/messages` |  |
| POST | `/api/sessions/:sessionId/report/messages` |  |

## Therapy

Clinicians and managers, audited without the text. Writes need an open file and the data consent.

| | Route | |
|---|---|---|
| GET | `/api/therapy/prescriptions` |  |
| POST | `/api/therapy/prescriptions` |  |
| PATCH | `/api/therapy/prescriptions/:id` |  |
| GET | `/api/therapy/prescriptions/:id/calendar` |  |
| GET | `/api/therapy/exercises` |  |
| POST | `/api/therapy/exercises` |  |
| PATCH | `/api/therapy/exercises/:id` |  |
| GET | `/api/therapy/goals` |  |
| POST | `/api/therapy/goals` |  |
| PATCH | `/api/therapy/goals/:id` |  |
| GET | `/api/therapy/sessions` |  |
| POST | `/api/therapy/sessions` |  |
| PUT | `/api/therapy/sessions/:id` |  |
| DELETE | `/api/therapy/sessions/:id` |  |

## Appointments

Every member, assistants included. `GET` takes `from` and `to` (three months at most) and optionally `practitionerId` or `patientId`.

| | Route | |
|---|---|---|
| GET | `/api/appointments` |  |
| POST | `/api/appointments` |  |
| PATCH | `/api/appointments/:id` |  |

## Invoicing

Every member, for the patients they can see. The price list, cancellations and the export are for owners and admins.

| | Route | |
|---|---|---|
| GET | `/api/invoicing/acts` |  |
| POST | `/api/invoicing/acts` |  |
| PATCH | `/api/invoicing/acts/:id` |  |
| GET | `/api/invoicing/patients/:id/insurance` |  |
| PATCH | `/api/invoicing/patients/:id/insurance` |  |
| GET | `/api/invoicing/patients/:id/unbilled` |  |
| GET | `/api/invoicing/balances` |  |
| GET | `/api/invoicing/invoices` |  |
| GET | `/api/invoicing/export` |  |
| GET | `/api/invoicing/invoices/:id` |  |
| POST | `/api/invoicing/invoices` |  |
| PATCH | `/api/invoicing/invoices/:id` |  |
| DELETE | `/api/invoicing/invoices/:id` |  |
| POST | `/api/invoicing/invoices/:id/issue` |  |
| POST | `/api/invoicing/invoices/:id/cancel` |  |
| POST | `/api/invoicing/invoices/:id/payments` |  |
| POST | `/api/invoicing/invoices/:id/payments/:paymentId/cancel` |  |

## Sharing

`/shares` is the clinician side. `/public/shares/:token` is the family side: no account, 20 requests a minute, and everything past the first look needs the patient's birth date.

| | Route | |
|---|---|---|
| GET | `/api/shares` |  |
| POST | `/api/shares` |  |
| POST | `/api/shares/:id/revoke` |  |
| GET | `/api/public/shares/:token` | public |
| POST | `/api/public/shares/:token/open` | public |
| POST | `/api/public/shares/:token/exercise-log` | public |
| POST | `/api/public/shares/:token/sign` | public |

## Privacy

Export and access log for clinicians, erasure for owners and admins on archived files only. The clinic export is owner only, asks for the password again, is refused during support access, and is limited to 5 an hour.

| | Route | |
|---|---|---|
| POST | `/api/privacy/clinic-export` |  |
| GET | `/api/privacy/patients/:id/export` |  |
| GET | `/api/privacy/patients/:id/access-log` |  |
| POST | `/api/privacy/patients/:id/erase` |  |
| GET | `/api/privacy/retention` |  |

## Platform admin

Only for `users.is_platform_admin`. Everyone else gets a 404. `/auth/impersonation` is called from inside an account under support access, to show the banner and end it.

| | Route | |
|---|---|---|
| GET | `/api/admin/ai-usage` |  |
| POST | `/api/admin/accounts/:id/impersonate` |  |
| GET | `/api/admin/accounts/:id/impersonations` |  |
| POST | `/api/admin/accounts` |  |
| POST | `/api/admin/accounts/:id/welcome-link` |  |
| GET | `/api/admin/accounts` |  |
| GET | `/api/admin/accounts/:id/history` |  |
| POST | `/api/admin/accounts/:id/activate` |  |
| POST | `/api/admin/accounts/:id/trial` |  |
| POST | `/api/admin/accounts/:id/suspend` |  |
| GET | `/api/admin/organizations` |  |
| GET | `/api/admin/organizations/:id` |  |
| GET | `/api/auth/impersonation` |  |
| POST | `/api/auth/impersonation/end` |  |
| GET | `/api/admin/errors` |  |
| POST | `/api/admin/errors/:id/resolve` |  |
| GET | `/api/admin/stats` |  |

## Other

The demo routes and the health check are public. The web app posts browser errors to `/monitoring/client-errors` (public, 20 a minute).

| | Route | |
|---|---|---|
| GET | `/api/demo` | public |
| POST | `/api/demo` | public |
| GET | `/api/health` | public |
| POST | `/api/monitoring/client-errors` | public |
