# Features, in detail

The rules behind each part of Taqrir, for whoever works on it next. The README has the short version, [api.md](api.md) has every route.

- [Accounts, trial and access](#accounts-trial-and-access)
- [Account security](#account-security)
- [Clinics, team and categories](#clinics-team-and-categories)
- [Patients and consents](#patients-and-consents)
- [Templates](#templates)
- [Sessions](#sessions)
- [Audio and transcription](#audio-and-transcription)
- [Reports](#reports)
- [Score progress](#score-progress)
- [Therapy follow-up](#therapy-follow-up)
- [Calendar and reminders](#calendar-and-reminders)
- [Invoices and receipts](#invoices-and-receipts)
- [Sharing with families](#sharing-with-families)
- [Data protection (law 09-08)](#data-protection-law-09-08)
- [Admin area](#admin-area)
- [Landing page and demo](#landing-page-and-demo)
- [Arabic interface](#arabic-interface)
- [E-mail and SMS](#e-mail-and-sms)

## Accounts, trial and access

Trial and subscription belong to the **account**, not the clinic.

1. Sign-up asks for a Moroccan mobile (06/07, written any usual way, stored as `+2126XXXXXXXX`). Invited colleagues too. An SMS code goes out right away.
2. Confirming the number starts the 14-day trial (`TRIAL_DAYS`). A number can only belong to one confirmed account, so making a new account doesn't get you a new trial. Changing the number later needs a new code and doesn't restart anything.
3. When the trial ends the user can still sign in, but clinic data answers `403 access_expired` and the app shows a paywall. Payments happen outside the app (transfer, cash, cheque); a platform admin records the payment and opens a paid period. Paying early extends from the current end date, so no days are lost. The same payment recorded twice within 10 minutes is refused until the admin confirms it's a second one (`409 duplicate_payment`). The latest payment can be cancelled, which takes its months back.
4. Platform admins skip all of this.

`users.access_status` (`phone_required`, `trial`, `active`, `expired`, `suspended`) is derived from `phone_verified_at`, `trial_ends_at`, `paid_until` and `suspended_at` by `AccessService`. OrgGuard checks it on every clinic route.

Codes are 6 digits, valid 10 minutes, 5 tries, one per minute and 5 per hour, stored hashed.

**Reminder e-mails** go out 3 days and 1 day before a trial ends, 7 days before a paid period ends, and once when either has ended (only if that was in the last 2 days, so old accounts never get mailed out of nowhere). Each one is recorded per period end in `access_reminders`, which means it's sent once even with several API instances, and goes out again after an extension. Admins and suspended accounts get none.

**Accounts opened by the team** (Admin → Créer un compte), three cases:

- Indépendant: a `solo_practice` with its owner.
- Cabinet ou centre: a clinic and its owner, the rest of the team is added afterwards.
- Membre d'un cabinet: someone joins an existing clinic with a role and, optionally, categories.

A new account has no usable password. The owner gets an e-mail with a link to choose one (7 days, single use), and the admin sees the same link in case the e-mail doesn't arrive. Opening it confirms the e-mail; the phone and trial then work like a normal sign-up. A new link can be sent only to accounts that never signed in. If the address already has an account, it's only given access to the clinic, with an e-mail saying so.

## Account security

- **E-mail verification.** Sign-up sends a 48-hour link. Unverified accounts can work but see a banner and can't invite anyone (`403 email_unverified`). Invitation links and password resets count as proof of the address.
- **Passwords.** At least 10 characters. Easy ones are refused wherever a password is chosen: a common word with digits or symbols around it, keyboard runs, repeated characters, or only digits (dates, phone numbers). The word list is short and lives in `apps/api/src/auth/common-password.ts`.
- **Password guessing.** 10 tries a minute per address. After 10 wrong passwords in 15 minutes on one account, from any addresses, it's paused for new addresses (`429 login_paused`). Addresses the user has signed in from still work, so a stranger can't lock them out.
- **Password reset.** Always answers 202, so it never says whether an address has an account. One link a minute, valid 1 hour, only the newest works. A reset or a password change ends every other session and sends a notice.
- **Two-factor (TOTP).** Any authenticator app (RFC 6238, 6 digits, 30 s, one step of drift either way, a code can't be used twice). The secret is encrypted, the 10 recovery codes are stored as SHA-256. Five wrong codes lock the second step for 15 minutes. A password reset doesn't get around it. Turning it on or off, using a recovery code and generating new codes each send an e-mail.
- **Clinic requirement.** Owners and admins can tick « Exiger la double authentification » (only if they use it themselves). Members without it get `403 two_factor_required` and a setup screen, and can't turn it off while a clinic requires it.
- **Refresh tokens.** Rotated on every refresh. When an already-rotated token comes back: if its replacement was never used, the reply was lost, so a new token is issued (`auth.refresh_recovered`). If the replacement was used less than 10 seconds ago, two tabs raced and the second gets `401 refresh_race` and retries. Anything else is treated as theft and every session of the user is revoked (`auth.refresh_token_reused`).

## Clinics, team and categories

Roles: owner, admin, practitioner, assistant. Admins manage everyone except owners and can't create owners. Nobody changes their own role, and the last owner can't leave or be demoted.

Invitations carry a role, live 7 days, and the token is stored hashed, so the link is shown once. Inviting the same address again replaces the link.

**Categories** are free-named groups inside a clinic ("Orthophonie", "Pôle adultes"). A member can be in several, and each category can have leads.

- A file with categories is visible only to their members, plus owners and admins. A file with none is visible to the whole clinic. Sessions, reports and recordings follow their patient.
- New files go into the creator's own categories unless they pick others among theirs. Owners and admins default to none.
- A template can be limited to a category (`categoryId`, null meaning the whole clinic). Its leads and the owners/admins edit it.
- Leads add and remove plain members, re-file patients within the categories they lead, and manage their category's templates. A lead can't leave a file with no category at all, since that would open it to everyone.
- A category can only be deleted when it's empty, for the same reason.
- The home page has one card per category with its activity, linking to `/app/patients?categoryId=…` (`none` for files with no category).

## Patients and consents

Identity, contact details, notes and guardian names are encrypted. Search runs in the API after decryption, ignoring accents and case, and also matches phone digits. The search term itself never goes in the audit log, only the fact that a search happened.

Consents: `data_processing`, `audio_recording`, `ai_processing`. Minors (under 18) need a guardian as the grantor. Withdrawing keeps the history, and a guardian who gave a consent can't be deleted. Most clinical writes need `data_processing`; recordings need `audio_recording`; anything that calls AI needs `ai_processing`.

Health cover (AMO CNSS/CNOPS, mutual, private insurer), the membership number and the insured parent's name are on the file too, encrypted.

## Templates

**Built-in templates** live in `apps/api/src/templates/builtin.ts` and are synced into the database on every API start. A changed definition becomes a new version; sessions already started keep the version they used. The content is a draft and has to be reviewed with practising clinicians.

Clinics duplicate a built-in template to customize it, or create their own. Saving sends `baseVersion`, and saving over a newer version gets `409 version_conflict`. Field keys are unique across the whole template since answers are stored per key.

**Report wording.** Each question can carry the practitioner's own sentence for the report (`sentence`, plus `sentenceNo` for yes/no, and per option for choices). Placeholders: `{prénom}`, `{réponse}`, `{âge}` and `{masculin|féminin}` like `{évalué|évaluée}` or `{il|elle}`, picked from the patient's sex (both forms when it's not recorded). Accents in placeholders are optional. Without AI these sentences are used as they are; with AI they're passed to Claude as wording to keep.

**Age norms.** A number or score field can carry norms: age bands in months (typed as `5;6`), mean and SD from the test manual, whether higher is better (off for errors and times), and the zone limits (−1 and −2 SD by default). The patient's age on the session day picks the band, and the form shows SD, percentile and zone as the score is typed. Summaries, sentences (`{ET}`, `{percentile}`, `{zone}`) and the AI notes include them. Taqrir ships no publisher norms; each clinic types the ones for tests it owns. The computation is in `apps/api/src/templates/norms.ts`, mirrored in `apps/web/src/lib/norms.ts`.

**AI template builder.** "Créer avec l'IA": the practitioner describes their assessment and can paste an old report (they're asked to remove names; phones and e-mails are stripped anyway). Claude answers in a strict JSON schema, the server makes the keys, enforces limits and validates it like any template. Nothing is saved until the editor saves it. Without AI it makes one section per item of the description.

**Shared library.** A clinic template can be published to every Taqrir user (Bibliothèque in the sidebar). It's a frozen copy of the current version with a public title and description. The author confirms there's no patient data in the questions, help texts or sentences, and chooses whether to show their name, title and city. Later edits only reach the library when the author updates it. Withdrawing (or archiving the template) takes it out, but copies already made stay. A copy is a new template of the clinic, version 1, free to change, and remembers its source, so if it's published in turn it shows « Adapté de … ». Copies from the author's own clinic don't count. Platform admins can take an entry down for good with a reason. Built-in templates and demo clinics can't publish.

## Sessions

A session pins the template's current version and needs the `data_processing` consent. Status goes scheduled → in_progress → completed (which can be reopened), or cancelled. Completing needs every required field.

Answers are saved partially (`{fieldKey: value | null}`), checked against the pinned version, locked once the session is completed. They're encrypted, and the audit log records which fields were saved, never the values.

**Offline.** The form is meant for the session itself, often on a phone, sometimes in a school or a home with no network.

- Each answer is written to the device first (IndexedDB, `lib/answer-outbox.ts`) and sent about a second later. The device copy goes once the server confirms it.
- With no connection the answers wait on the device. Retries every 5 s, backing off to once a minute, and immediately when the browser is back online.
- Reopening the session puts unsent answers back over the server's and sends them. The page only warns before leaving when the device couldn't keep them (private browsing, storage refused).
- Only unconfirmed answers stay on the device, never the patient's identity. Sign-out erases them, and warns first if some were never sent.
- On a phone a bar at the bottom shows the save state ("Hors ligne · 2 en attente"), the progress and a section menu.
- The page has to be loaded while online, there's no service worker.

## Audio and transcription

Recordings need the `audio_recording` consent. They're encrypted with the same key as patient data and stored under `AUDIO_STORAGE_DIR` (the `audio_data` volume), 150 MB max by default. The web proxy allows 150 MB bodies and 10-minute uploads.

Transcription runs in the background: `transcribing` → `transcribed` or `failed`. A restart marks unfinished jobs failed so they can be retried. Transcripts are encrypted per segment, editable, and feed the AI draft (anonymized, and flagged as speech-to-text that the notes override). A transcript alone is enough to start a draft.

`TRANSCRIPTION_PROVIDER=offline` is the only provider so far and writes a placeholder. A real one plugs into `src/recordings/transcription.service.ts`. Audio can't be anonymized, so that needs the provider's data terms and matching consent wording. Each run is logged in `ai_generations` with the audio length.

Every listen is audited. The audio can be erased while keeping the transcript.

## Reports

**Draft.** `source: 'ai'` drafts from the session's answers (needs `ai_processing`), `blank` gives empty sections. Rate-limited to 10 a minute. The draft leaves `[À compléter]`-style markers, and a report can't be finalized while any marker or empty section is left, or before the session is completed.

**One page, edited together.** The report is a single TipTap document with the section titles as fixed headings (they can't be typed into, moved or deleted locally). Everyone who can open the report edits it live with named cursors, over Yjs and WebSocket served by Hocuspocus inside the API at `/api/collab`. The server applies the same checks as the REST routes. A finalized report opens read-only, and so does a report opened during support access.

The shared document is saved encrypted in `reports.ydoc_enc` about 2 s after edits (10 s at most). Each save also rewrites the sections as rich text (`doc`) and plain text (`content`, used by the finalize checks and the AI). An AI redraft or a REST save is pushed into the open document, or into the saved one when nobody has it open, keeping its history so an editor reconnecting with an old copy merges instead of duplicating the page.

**Toolbar.** Undo/redo, styles, font, size, emphasis, colours, alignment, lists, quote, tables, separator, print. The printed document also downloads as a Word file, built in the browser from the same rich text (nothing leaves the machine), right to left for Arabic reports.

**Questionnaires in the page.** "Questionnaire" inserts a template step as a block whose questions are answered in place. They're the session's own answers, so the session page and the AI see the same data, and colleagues' blocks reload live. Under the questions the block keeps a "Question : réponse" summary, which is what prints. A block can be collapsed, removed (the answers stay), or converted to prose: Claude writes the answers as report text (anonymized, needs the AI consent), or without AI the template's own sentences are used.

**Writing assistant** (the "Assistant" menu, needs the AI consent):

- On a selection: rewrite for the parents, or polish.
- At the cursor: conclusion, recommendations, or a comparison with the previous assessment (that one also works without AI, from the scores).
- Letters: to the school, or to the insurer. These stay out of the report and are copied or downloaded as Word on the clinic's letterhead.

The answer streams as newline-delimited JSON (`{"text"}` pieces, then `{"done":true,"source"}` or `{"error","code"}`). Identity is removed before the call and put back in the stream, holding a placeholder back if it's split across two pieces. Nothing enters the report until the practitioner clicks Insert or Replace, and text cut off by an error is thrown away.

**Discussion.** Each report has a thread between colleagues, stored encrypted and delivered live to whoever has it open.

## Score progress

`GET /api/sessions/progress?patientId=` returns the patient's number and score answers across sessions, cancelled ones aside. Fields are matched by their French label (accents and case ignored), so a re-assessment on a newer version or a copy of the template still lines up. Each point carries the age that day and, with norms, the SD, percentile and zone.

The patient page shows "Évolution des scores": before → after, the zone, better/stable/worse, and a small chart in SD over the fragile and deficit zones, flipped for errors and times so up is always better. Half an SD counts as a change; without norms the raw score decides when the direction is known.

## Therapy follow-up

The weekly sessions between assessments ("Suivi et objectifs" on the patient page, then `/app/patients/:id/therapy`). Clinicians only, audited without the text, and writing needs an open file and the data consent.

- **Goals.** Encrypted title and success criterion, a scale (success rate 0–100 %, or level 0 Non acquis to 4 Acquis) and a status (active, achieved, stopped).
- **Sessions.** Date, duration, attendance (present, excused, absent), encrypted notes. A present session scores the goals worked on that day; a missed one has no scores. Editing a session replaces its scores.
- **Home exercises.** Title and instructions in plain words, 1 to 7 times a week, optionally tied to a goal. "Envoyer à la famille" makes a link (7 to 90 days). The family opens it with the birth date, sees only the child's first name, ticks the days of the last week and can leave a note. The birth date is checked on every tick. The practitioner sees five weeks of ticks and the latest notes. Archived exercises disappear from the family's page.
- **Prescriptions.** Prescriber, specialty, date, number of sessions (if written) and indication (encrypted). Each attended session counts against the latest prescription dated on or before it that was still open that day. The card shows used/remaining, warns at 2 left, and counts attended sessions that no prescription covers. Closing a prescription sends later sessions elsewhere.
- **Session calendar.** An A4 page in French per prescription: clinic, practitioner with INPE, patient, cover, prescription and the dated list of sessions, to attach to the care sheet. The care certificate with amounts stays on the invoice side.

How many sessions each scheme covers, prior approval and filing deadlines couldn't be confirmed from official sources (third-party sites say 60 days or 6 months), so none of it is enforced. Check with cnss.ma and cnops.org.ma before relying on anything.

## Calendar and reminders

"Agenda" in the sidebar: Monday to Saturday, 8h to 20h (Sunday shows up when something's booked on it), one practitioner or the whole clinic. Click a free slot to book, an appointment to move, cancel or mark attended/absent. From an attended appointment you can start the assessment or note the therapy session.

Appointments are logistics only, so every member uses them, assistants included (they have to pick the practitioner, and can't be booked themselves). The note is encrypted. Booking over another appointment of the same practitioner gives `409 overlap` and the screen offers "Réserver quand même".

**Reminders.** One per appointment, between 24 h and 2 h before, only between 8h and 21h Moroccan time, from a sweep every 10 minutes. It goes to the patient's mobile, or the first parent's who has one, and the screen shows the masked number or that there's none. The text has the first name, clinic, day, time and the clinic's phone, never the reason for the visit, in Arabic if the file's language is Arabic or Darija. Moving an appointment resets its reminder, cancelled ones get none, and each reminder is claimed in the database before sending so two instances never send it twice.

The channel is SMS for now. With `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`, the WhatsApp Cloud API is used instead (falling back to SMS when WhatsApp refuses), with the template `rappel_rendez_vous` in `fr` and `ar`, body {{1}} first name, {{2}} clinic, {{3}} day, {{4}} time. It has to be approved in Meta's WhatsApp Manager first. This path hasn't been tried against Meta yet.

## Invoices and receipts

Patient billing in dirhams, separate from Taqrir's own subscription (`src/billing`). Patients never pay through Taqrir: the practitioner records what was charged and what was paid.

- **Settings → Facturation** (owners, admins): ICE (15 digits, checked), identifiant fiscal, taxe professionnelle, a free footer note, and the price list (label, optional nomenclature code, price, the appointment kind it's proposed for). Each clinician adds their INPE in their profile.
- **New invoice.** Starts with the attended appointments of the last year that aren't billed yet, at the price-list rate. Lines can be added from the price list or typed freely. A draft can change or be deleted.
- **Issuing** gives `F-<year>-0001` from a per-clinic counter (row-locked, gapless, a failed issue gives its number back), and copies and freezes the patient's name. An issued invoice is never deleted: it's cancelled with a reason, after its payments are, and keeps its number. An appointment is only billed once unless its invoice is cancelled.
- **Payments.** Never more than what's left. The same payment twice within 10 minutes needs a confirmation. Cash, cheque, transfer or card, with a reference. Each gets `R-<year>-0001`; cancelling one (a refund) keeps the receipt numbered.
- **Printing** (A4): the invoice with the amount in words (« Arrêtée la présente facture à la somme de … »), each receipt, and an attestation de soins with acts, dates, codes, cover, membership number and INPE, for the family's insurance claim.
- **Par patient.** Charged, paid, still owed and last payment for each patient, most owed first. Drafts and cancelled invoices don't count; invoices of erased files are grouped on one line.
- **Export** (owners, admins): CSV for the accountant, `;` and a BOM so French Excel opens it.
- Assistants can bill, issue and collect for the patients they see, but not cancel, export or change prices.
- Line labels, payer and insured names, membership numbers are encrypted. Erasing a file deletes its drafts but keeps issued invoices (accounting records, 10 years) with the name copied at issue.

## Sharing with families

Instead of sending reports as WhatsApp attachments: a link that expires, for a parent (or an adult patient), opened with the patient's birth date. The page is `/p/:token`, in French or Arabic, not indexed, sent with `no-referrer`.

- **Report.** From a finalized report's document page. The family sees the same document as the clinic and can download it as Word or print it. Sharing marks the report `sent`. Reopening it cancels its links, so the family needs a new one once it's finalized again.
- **Consents to sign.** The family reads each consent in plain French or Arabic, types their name, signs with a finger or mouse. They're recorded as `in_app_signature` from that parent, with the name and signature kept encrypted.
- **Exercises.** See Therapy follow-up.

Only the SHA-256 of the token is stored, so a link is shown once: copy it, open WhatsApp with it, or send it by SMS (no name, no health detail in the text). Report and consent links last 1 to 30 days, exercise links 7 to 90. Links can be revoked, and 5 wrong birth dates lock one. A minor's link has to go to a parent. Before the birth date the page only shows the clinic's name. Public routes are limited to 20 requests a minute. Opening and signing show up in the file's access log.

## Data protection (law 09-08)

The clinic is the data controller, Taqrir processes on its behalf. These tools help; they don't replace a lawyer.

- **Copy of the file** (right of access): one readable JSON with identity, parents, consents, assessments with answers in words, reports, transcripts, therapy, exercises, prescriptions, appointments, invoices and cover. Audio isn't inside but stays listenable in the session.
- **Access log**: the last 500 audit entries about the file and everything attached to it. Actions by the Taqrir team during support access are marked « par l'équipe Taqrir ».
- **Permanent deletion** (erasure, or end of retention): owners and admins, archived files only, confirmed by typing the last name. Every row about the patient goes in one transaction, then the audio files. AI usage rows stay for billing without the link, issued invoices stay as accounting records, and the audit log keeps its entries plus a `patient.erase` with counts.
- **Retention**: the clinic picks a period (the law gives no figure for these files). Files with no activity for longer are listed for review. Nothing is deleted automatically.
- **CNDP declaration draft**, filled from the clinic's details and what Taqrir does. Placeholders are left for the host, backups, SMS provider, legal identifiers, and the authorization for transfers abroad (the AI provider is in the United States).
- **Whole-clinic export.** Settings → Données et confidentialité. Owner only, password asked again, never during support access, 5 an hour. Streamed as a ZIP, never held in memory: `LISEZ-MOI.txt`, `patients.csv`, one folder per patient with the same `dossier.json` as above, reports as printable HTML, `rendez-vous.csv`, `factures.csv`, `encaissements.csv`, `equipe.csv`, the clinic's templates, and the audio if asked for. Logged per patient and for the clinic, every owner gets an e-mail, a wrong password is logged too.

## Admin area

For the Taqrir team (`users.is_platform_admin`). Everyone else gets a 404, the area isn't advertised.

- **Statistiques.** Counts only, never patient data, demo clinics and staff left out: accounts by status, sign-ups per week, active users, payments per month and trial conversion, trials and paid periods about to end, clinics by kind, activity per month, the library, and AI usage per clinic with an estimated cost (no cache discounts, so it errs high).
- **Comptes.** Every account with its status and clinics, payment history, activation, trial extension, suspension, account creation.
- **Erreurs.** API errors (5xx) and browser errors, grouped by fingerprint with a count and first/last seen. Before storing, messages and stacks lose e-mails, phone numbers, ids, long numbers, local paths and URL queries, and routes are stored as patterns. One e-mail to the admins when a new error appears or a resolved one comes back, never one per occurrence. The page also shows server health (database latency, audio storage, uptime). No outside service is involved.
- **Support access.** An admin can open an account as its owner sees it, with a reason. 30 minutes, in that tab only; the admin's own session is untouched. The token points at an `impersonations` row checked on every request, so ending it works immediately. The owner gets an e-mail with the reason, and everything done meanwhile carries the admin's id. Password, 2FA, phone, profile, erasing a file, the clinic export and the admin area are out of reach during it, and reports open read-only. Other admins' accounts can't be opened.

`GET /api/health` is public: `{status, database, storage, uptimeSeconds, version}`, 503 when something's down. Point an uptime monitor at it.

## Landing page and demo

`/` is the public page: what Taqrir does, for whom, why it fits Moroccan practices, how patient data is protected. French and Arabic, phone-friendly. Signed-in users see "Ouvrir mon espace".

"Essayer la démo" opens a clinic of the visitor's own, without signing up:

- A fictional speech therapist and three fictional patients. Adam has a finished assessment and report, six weeks of therapy with scored goals, home exercises, a prescription and a partly paid invoice. Lina has an assessment in progress. Omar has a first appointment. Dates are counted from when the demo opens, so the calendar is never empty.
- Nothing leaves it: no AI call, no text message, no invitation. A banner says it's a demo, when it'll be erased, not to type real data, and links to sign-up.
- Erased after 24 hours, swept every 30 minutes with everything in it, audio included. The purge refuses any clinic that isn't a demo.
- 5 demos per address per hour.

## Arabic interface

The « العربية / Français » switch is in the app header and on the sign-in pages.

- The choice is kept per device (`localStorage`, `taqrir.lang`) and on the account. On a new device, a user whose preferred language is Arabic or Darija gets Arabic.
- French is the source. Every visible text goes through `t()` from `lib/i18n.ts`, and `lib/i18n-ar.ts` holds the Arabic keyed by the French. A missing entry shows in French. Variables look like `t("Signé par {0} le {1}", { 0: name, 1: date })`, and plurals use `tn()`.
- `<html dir="rtl" lang="ar">` is set before the first paint. The layout uses logical Tailwind classes (`ms-`, `pe-`, `text-start`, `border-s`…) so it mirrors by itself, and arrows go through `backArrow()` / `forwardArrow()`. IBM Plex Sans Arabic, Arabic month names with Western digits.
- Documents keep their own language: reports follow the report language; invoices, receipts, certificates, letters, the session calendar and the CNDP draft stay in French.
- To add a text: write it in French inside `t()`, then add the Arabic to `i18n-ar.ts`.

## E-mail and SMS

The API sends e-mail over SMTP. With Docker Compose everything goes to Mailpit, readable at http://localhost:8025, and nothing leaves the machine. Without `SMTP_HOST` nothing is sent and a line is logged; invitations then show the link to pass on by hand. Sending never throws, callers decide what to tell the user.

There's no SMS provider yet. `SMS_TRANSPORT=mail` delivers each text as an e-mail to `sms-212…@sms.taqrir.test` (so it shows up in Mailpit), `log` writes a line without the content (codes must never reach the logs), and tests use `memory`.
