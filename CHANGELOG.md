# Changelog

All notable changes are listed here. The project follows
[semantic versioning](https://semver.org/): until 1.0, minor versions (0.x) may contain
breaking changes, which are always described under **Upgrading**.

## [Unreleased]

## [0.5.2] – 2026-12-29

The platform admin can set their own email. No database changes: upgrade by pulling the
new image.

### Added
- **The platform admin can set and change their own email** on the **Security** page,
  confirmed with the password. Before this, an admin created without `--email` had no way
  to add one, and so couldn't reset a forgotten password by email. New API endpoint
  `PUT /api/me/email`. The password is asked again to confirm, and wrong passwords are
  limited to 5 in 15 minutes per account.

### Changed
- The Security page shows its sections as cards, with clearer labels and spacing.

### Fixed
- An admin who hadn't set up two-factor login yet was asked for a code after the password
  instead of being shown the setup, until the page was reloaded.

### Upgrading
- Nothing to do. An admin who already has an email can change it on the Security page; one
  without can add it there instead of running `create-admin` again.

## [0.5.1] – 2026-12-27

The two-factor setup shows a QR code. No database changes: upgrade by pulling the new
image.

### Added
- **QR code in the two-factor setup.** Scan it with the authenticator app instead of
  typing the key. The key stays below it for apps or phones that can't scan, and the
  link that opens the app on the same device is still there. The code is drawn in the
  browser; nothing about it is sent anywhere.

### Changed
- The frontend uses the new `qrcode` package (MIT licence), loaded only when the setup
  page is opened.

### Upgrading
- If the admin sees "two-factor login must be set up first" instead of the setup page,
  the browser is still running the old cached app. Reload the page with the cache
  cleared (Cmd/Ctrl+Shift+R), or unregister the service worker in the browser's
  developer tools, and close and reopen an installed copy of the app.
- No longer listed as missing in 0.5.0: the QR code. Still missing: making new recovery
  codes without turning two-factor login off, and two-factor login for employees.

## [0.5.0] – 2026-12-27

Two-factor login, required for the platform admin, and stronger protection of logins.
One database migration (new columns for two-factor login): upgrade by pulling the new
image. **The platform admin must set up two-factor login at the next login**, see
Upgrading.

### Added
- **Two-factor login** with an authenticator app (Google Authenticator, Microsoft
  Authenticator, Aegis, 1Password and others; standard TOTP, 6 digits, 30 seconds). After
  the password, the login asks for the code. It is **required for the platform admin**,
  who can't turn it off, and optional for owners and managers, who manage it on the new
  **Security** page. A code can be used only once.
- **Recovery codes:** setting it up shows eight single-use codes, once. Each works in place
  of the app code if the phone is lost.
- **`npm run reset-2fa -- --username <name>`** turns two-factor login off for an account
  that lost both its phone and its recovery codes, and ends the account's sessions. In
  Docker: `docker compose exec app npm run reset-2fa -- --username <name>`.
- New API endpoints `POST /api/login/2fa`, `GET /api/2fa`, `POST /api/2fa/setup`,
  `POST /api/2fa/enable` and `POST /api/2fa/disable`. The user object has the new fields
  `twoFactorEnabled` and `twoFactorRequired`; `POST /api/login` answers
  `{ twoFactorRequired: true }` for an account that must send a code. See the
  [API reference](docs/API-definitions.md).
- **Login limits per account:** 10 failed logins an hour for one account, from any
  address, and at most 60 login attempts, successful or not, per address in 15 minutes.
  Wrong two-factor codes are limited to 5 in 15 minutes per account.
- The admin's Service page shows wrong two-factor codes (`auth.2fa_failed`) among the
  login events; they are deleted after 90 days like the others.

### Changed
- **New passwords need 10 characters** (was 8) and are refused if they are on a built-in
  list of common passwords (also with digits or symbols added, so `Password1234` is out)
  or have fewer than 5 different characters. There are no rules about character types.
  Existing passwords keep working until they are changed.
- **Logging out ends the account's sessions on all devices.** Before, it only removed the
  cookie, and a copied cookie worked for up to 7 days.
- The new Security page shows in the menu for managers and admins.

### Security
- Closes three gaps found in the [security review](docs/security-review.md):
  - Guessing one account's password from many addresses was never stopped, and someone
    with their own account could log in between guesses to reset the failure count. Logins
    are now also limited per account and per address.
  - A copied session cookie survived logging out.
  - The platform admin, who can open any bar in support mode, was protected by a password
    only.
- The two-factor secret is stored encrypted (AES-256-GCM, key derived from
  `SESSION_SECRET`), so a copy of the database can't generate codes. Recovery codes are
  stored as hashes.

### Documentation
- The [install guide](https://harautia.github.io/myWorkSchedule/self-hosting/install/)
  explains the admin's first login and how to recover from a lost phone.
- The API reference lists the new endpoints, limits and fields.

### Upgrading
- Run the migrations as usual (they run at start unless `MIGRATE_ON_START` is off). The
  `users` table gets four columns: `totp_secret`, `totp_enabled_at`, `totp_last_step` and
  `totp_recovery_hashes`.
- **The next time the platform admin logs in, the app asks to set up two-factor login and
  nothing else works until it is done.** Do it in a browser you trust, with an
  authenticator app at hand, and save the recovery codes. The requirement can't be turned
  off with a setting.
- Changing `SESSION_SECRET` now also makes the stored two-factor secrets unreadable. After
  changing it, run `npm run reset-2fa` for each account that used it and set it up again.
- Not included yet: a QR code (the setup shows the key to type into the app), making new
  recovery codes without turning two-factor login off, and two-factor login for employees.

## [0.4.1] – 2026-12-26

Better server logs. No database changes: upgrade by pulling the new image.

### Changed
- Log lines keep their details (job name, error, ids) as JSON fields instead of text, and
  errors include their stack. Passwords, tokens, secrets and cookies are hidden in nested
  fields too.
- The request line also has the user's bar (`barId`). A successful request that takes
  longer than a second is logged as a warning.
- The line for an unexpected server error has the request id, so it can be matched to
  the `X-Request-Id` a user saw.
- When more than 60 events of one kind happen in a minute, the server log tells that the
  rest were dropped from the admin's event list, and how many.

### Fixed
- A crash outside a request (an uncaught exception or unhandled rejection) is logged as
  JSON with level `fatal` and shown to the admin as a server error, then the server
  exits and Docker restarts it. Before, it left only a plain-text stack trace.

### Upgrading
- The text of some log lines changed (for example `billing job failed: ...` is now
  `job failed` with `job: "billing"` as a field). If a script searches the log for the old
  text, search the fields instead.

## [0.4.0] – 2026-12-26

The admin gets a Service page, and the server log is JSON. One small database migration
(an index): upgrade by pulling the new image.

### Added
- **Service page for the platform admin** (Admin → Service): whether the database, email
  and Stripe work, when the hourly jobs last ran and how they ended, the server errors
  and failed logins of the last 24 hours, and a list of events from all bars with a
  filter. The events are failed logins, login limit hits, server errors, failed jobs, and
  email and Stripe failures; they are deleted after 90 days. New API:
  `GET /api/admin/status` and `GET /api/admin/events`.
- `LOG_LEVEL` setting (default `info`).

### Changed
- **The server log is now JSON**, one line per request with a request id, status and
  duration (also sent as the `X-Request-Id` header), instead of plain text. Bodies,
  cookies and query strings are never logged. Docker keeps at most 50 MB of the log.
  A failed login is logged without what was typed.
- Dependency updates: i18next 27 with react-i18next 18, and ESLint 10 in the frontend.
  `cross-env` is now a development dependency, so it is no longer in the Docker image.

### Fixed
- The API answers all errors as JSON. A request without a body gets `400` instead of
  `500`, and malformed JSON or an unexpected error no longer returns an HTML page.

### Documentation
- New [API reference](docs/API-definitions.md) with every endpoint, replacing the table in
  the README.

### Security
- `cross-spawn` updated to 7.1.2 (critical advisories, Windows only).

### Upgrading
- Run the migrations as usual (`audit_log` gets an index). If you read the server log with
  a script, it is JSON now: `docker compose logs app` shows one object per line.

## [0.3.0] – 2026-12-11

Shifts can start an hour before opening and end an hour after closing, and time fields
are 15-minute lists that work in every browser. No database changes: upgrade by pulling
the new image.

### Changed
- **Shifts can start an hour before opening and end an hour after closing**, for
  setting up and closing down. The week view shows these hours, lightly shaded. A
  shift still starts before closing time.
- Time fields are lists in 15-minute steps instead of the browser's time picker, which
  didn't work in Opera. In the shift forms the lists only offer the allowed times, in
  bar-day order (evening first, then after midnight).
- A shift outside the allowed hours gets its own error message instead of "The shift
  must end after it starts".

### Fixed
- Select fields are the same size in every browser (Opera drew them smaller).
- Bar settings no longer show "Time there now" under the timezone.
- The calendar shows times with minutes, such as 09:00–17:00, instead of 09–17.

## [0.2.0] – 2026-11-13

Organizations, sign-up, billing for the hosted service, data export and scheduled
deletion. Times are now always shown on the 24-hour clock: the 12-hour clock option is
removed. **Back up your database before upgrading**: see Upgrading below.

### Added
- **Organizations and memberships**, the groundwork for sign-up and for chains of bars.
  Every bar belongs to an organization, and a user's bars and roles are kept as
  memberships. Each bar has an **owner** (shown with an Owner badge); when the owner is
  removed, the oldest remaining manager becomes the owner.
- **Self-service sign-up** (when `ALLOW_SIGNUP=true`): "Create an account" on the
  login page, or `/?signup`, creates a bar with its owner, who is also on the
  schedule as a manager. Optional Cloudflare Turnstile bot check
  (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`), and at most five sign-ups an hour
  from one address.
- **Email verification** for new owners: a link in the welcome email. Inviting staff
  waits until the email is confirmed; the link can be sent again.
- **Onboarding checklist** for new bars: invite staff, plan the first week, lock it.
  Steps are ticked from the bar's data, and the list can be hidden.
- **Billing for the hosted service** (`DEPLOYMENT_MODE=hosted` only; self-hosted copies
  never bill). New bars give a card in Stripe Checkout and get a 30-day trial, then
  €10 a month or €100 a year per bar, with VAT through Stripe Tax. The owner's Billing
  page opens Stripe's customer portal. Stripe webhooks keep the subscription up to date.
  When a subscription ends, the bar is read-only for 14 days, then locked; its deletion
  is scheduled 90 days after the end. Emails for the trial ending, failed payments, the
  bar becoming read-only or locked, and upcoming deletion. See
  `docs/hosted-service.md`.
- **Admin: organizations list** with subscription status, trial end, active users and
  last activity, with search and a status filter.
- **Admin: support mode** opens a bar read-only, as its managers see it, after giving a
  reason. Each bar has an audit log of support access, subscription changes and
  deletion.
- **Data export:** the owner downloads all the bar's data as JSON, or the shifts as CSV,
  in Bar settings (also when the bar is locked).
- **Scheduled deletion:** deleting a bar happens 30 days later and can be undone until
  then; a banner shows the date. The admin can still delete at once. Organizations are
  deleted 90 days after their subscription ended.
- **Personal data requests (GDPR):** managers can anonymise an employee (account and name
  erased, shifts kept); the admin can find anyone by email, download their data, or
  erase them.
- **Project website:** pricing, contact and legal pages (drafts), and Finnish versions of
  the home, pricing, contact and legal pages.

### Security
- Content Security Policy turned on.
- nodemailer upgraded to 10 (several advisories); Vitest upgraded to 5.
- Names refuse line breaks and other control characters.
- Request bodies are no longer logged in production; tokens are never logged.
- Rate limit on sending invitations (50 an hour).
- CI checks runtime dependencies for known vulnerabilities; Dependabot proposes updates.
- Dependencies with known vulnerabilities updated: body-parser 2.4.0 (denial of
  service via compressed request bodies), follow-redirects 1.16.3 (credential headers
  on redirects), nodemailer 10.5.0, qs 6.17.1 and ip-address 10.7.6.
- See `docs/security-review.md`.

### Changed
- **Deleting a bar from the admin page now schedules the deletion** (30 days) instead of
  deleting at once; `DELETE /api/admin/bars/:barId?now=true` deletes at once.
- `GET /api/me` and the account lists also return `role` (`owner`, `manager` or
  `employee`); `/api/me` also returns `organizationId`.
- Deleting a bar keeps the accounts of people who also belong to another bar.
- **The 12-hour clock option is removed: times are always shown on the 24-hour clock**
  (18:30). The 12/24-hour clock setting is removed from the bar settings, and `clock24h`
  from `GET`/`PUT /api/bar`, the admin bar API and the data export; a `clock24h` sent to
  the API is ignored.
- The Docker image runs on Node.js 26 (LTS) instead of 22.
- Dependencies updated, among them Express 5.3, Vite 8, React 19.3.1 and Stripe 23.1.

### Upgrading
- **Back up the database first** (see the upgrade guide). A database migration moves
  every account's bar and group into memberships, gives each bar an organization of its
  own, and makes each bar's oldest manager its owner. It runs automatically on start.
  The `user_groups` table is removed.
- A second migration adds email verification and the onboarding checklist. Existing
  accounts count as verified, and existing bars don't get the checklist.
- To open sign-up on your installation, see "Sign-up" in the configuration reference.
- A third migration adds the billing columns, the audit log and users' last activity.
  Nothing changes for self-hosted installations.
- A fourth migration adds scheduled bar deletion and anonymised employees. The app now
  runs an hourly job on every installation, which deletes bars whose deletion date has
  passed.
- A fifth migration removes the bars' `clock_24h` column. Bars that used the 12-hour
  clock switch to the 24-hour clock.

## [0.1.0] – 2026-10-10

First public release.

### Added
- Weekly and monthly work schedule for bars, with drag and drop on desktop and
  tap-to-edit on touch screens.
- Planning and locked weeks: employees see only published (locked) weeks.
- Adding the same shift on several days at once.
- Several bars in one installation, with admin, manager and employee roles.
- Managers add, rename and remove employees and reset their passwords.
- Bar settings page for managers: name, timezone, opening hours, language, 12/24-hour
  clock and accent colour. Admins set the same when creating or editing a bar. The
  schedule uses the bar's own timezone and opening hours everywhere: times are the
  bar's local time for everyone, wherever they are.
- The app is available in **English and Finnish**. A bar's language is part of its
  settings; admins and the login page follow the browser's language.
- **Email login, invitations and password reset.** Log in with an email address or a
  username. Managers add employees by name and email; the employee gets an invitation
  and chooses their own password. "Forgot password?" emails a single-use link (valid one
  hour). Email goes through any SMTP server (`SMTP_URL`, `EMAIL_FROM`, `APP_URL`);
  without one, managers get the invitation link to pass on themselves.
- "My shifts" list and one-day view for phones; installable as a PWA, and the last loaded
  schedule is shown offline.
- Docker image and `docker-compose.yml` for self-hosting; database migrations run on start.
- `npm run create-admin` to create the first admin of a new installation.
- `GET /api/health` for Docker and monitoring, and `GET /api/app-info` for the app footer.
- Operator details (name, contact email, privacy policy link, source code link) from
  environment variables.

### Upgrading
- New installation: see the self-hosting guide.
