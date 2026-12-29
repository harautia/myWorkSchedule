# Developer notes

How the code is organized, and the rules behind it. To set up the project locally, follow
[CONTRIBUTING.md](../CONTRIBUTING.md).

Related documents:

- [API reference](API-definitions.md): every endpoint, its access rules and its formats
- [Specification](SPECIFICATION.md): what is planned, and why
- [Running the hosted service](hosted-service.md): billing and operations
- [Changelog](../CHANGELOG.md): what has changed in each version

## Where things are

| Folder | Contents |
| --- | --- |
| `backend/controllers/` | The API routes, one file per topic |
| `backend/models/` | Database queries |
| `backend/utils/` | Shared rules: settings, sessions, validation, weeks, billing, deletion, email |
| `backend/db/` | Migrations and development data |
| `frontend/src/components/` | Pages and their parts |
| `frontend/src/services/` | All calls to the backend |
| `frontend/src/hooks/` | Dragging shifts, screen size and online status |
| `frontend/src/utils/` | Dates, page access and other helpers |
| `frontend/src/i18n/` | The app's texts in English and Finnish |
| `website/` | The public website and the self-hosting guide |

## Development accounts

`npm run seed` in `backend/` creates two bars with employees, six weeks of shifts and the
accounts below.

> **Warning:** The seed first deletes all bars, accounts and schedules in the development
> database, including any you have added yourself.

The password is `secret` for all of them. You can log in with the username or with the email
`<username>@example.com`.

| Username | Role | Bar | Pages |
| --- | --- | --- | --- |
| `admin` | Admin | None | Bars |
| `anna` | Owner | Imaginary Bar | Schedule, Employees, Settings |
| `mikko`, `liisa` | Employee | Imaginary Bar | Schedule (read-only) |
| `laura` | Owner | Harbour Pub | Schedule, Employees, Settings |
| `ville` | Employee | Harbour Pub | Schedule (read-only) |

## Users and access

### Accounts and roles

- `users` holds the login accounts, with passwords hashed with scrypt. `is_admin` marks
  platform admins.
- `memberships` connects users to bars, with a role (`owner`, `manager` or `employee`) and
  optionally the person's entry on the schedule (`employee_id`).
- Each bar has one owner. When the owner is removed, the oldest remaining manager becomes
  the owner.
- A user can belong to several bars. Until switching between them is built (spec TEN-04),
  they work in the bar they joined first.

The app checks groups, which come from the admin flag and the role:

| Role | Group | Can |
| --- | --- | --- |
| Admin | `adminGroup` | Manage all bars, their managers and organizations, open a bar in support mode, read audit logs, see the service status and events, and handle GDPR requests |
| Owner | `managerGroup` | Everything a manager can, and also handle billing, export the bar's data and delete the bar |
| Manager | `managerGroup` | Plan and lock weeks, manage employees, and change the bar's settings |
| Employee | `employeeGroup` | View the published schedule |

Managers add employees by email invitation, or by creating the login account directly. Only
an admin can change managers' accounts.

### Sessions

- Logging in sets an `httpOnly` cookie with a signed token (JWT). It holds the user's id and
  `session_version`.
- `requireAuth` loads the user, bar and role from the database on every request, so changes
  take effect immediately.
- A new password, and logging out, raise `session_version`, which ends all earlier sessions.
- Two-factor login (`utils/totp.js`, `utils/twoFactor.js`, `controllers/twoFactor.js`): after a
  correct password, `/api/login` sets a 5-minute `login_challenge` cookie instead of a session,
  and `/api/login/2fa` checks the code. The secret is stored encrypted with a key from
  `SESSION_SECRET`. `requireAuth` refuses an admin without it (`config.REQUIRE_ADMIN_2FA`);
  `requireSessionOnly` is for the routes that must work before it is set up. Tests switch the
  requirement off in `tests/helper.js`.
- `PUT /api/me/email` (`controllers/auth.js`) lets the platform admin set their own email,
  confirmed with the current password; wrong passwords are limited per account in
  `utils/rateLimiter.js`. The form is `components/admin/AdminEmailSection.jsx`.
- `requireGroup(...)` guards the routes. In the frontend, `src/utils/access.js` only decides
  which pages to show; the backend enforces the same rules.

## Logging and service status

Three layers, so the admin sees what matters and the operator still has everything:

- **Server log** (`utils/logger.js`): pino, JSON on stdout, level from `LOG_LEVEL`
  (silent in tests). `logger.info/warn/error/fatal` take pino's arguments:
  `logger.error({ err: error, job }, 'job failed')`. Put what you might filter on in the
  fields and an Error in `err` (it gets its stack); keep the message text constant.
  Passwords, tokens, secrets and cookies are redacted up to three levels deep. Inside a
  request use `logger.forRequest(request)` so the line carries the request id.
  `utils/crashHandlers.js` logs an uncaught exception or unhandled rejection as `fatal`,
  records an `error.unhandled` event and exits. `middleware.requestLogger` (pino-http) writes one
  line per request with a request id, status, duration, user id and bar id (a warning when
  slower than a second), and sets
  `X-Request-Id`. Never log bodies, cookies, tokens or query strings.
- **Events** (`utils/events.js`): `events.record(action, { details, actorUserId })` writes to
  `audit_log` for things an admin should see: `auth.login_failed`, `auth.rate_limited`,
  `error.unhandled`, `job.failed`, `email.failed`, `stripe.webhook_failed`. It never
  throws, caps each action at 60 a minute, and the hourly `events` job deletes these
  actions after 90 days (`EVENT_ACTIONS`; other audit actions are kept). Add a new kind to
  `EVENT_ACTIONS` and to the `service.actions` texts in both languages. Don't put
  personal data or what a user typed into `details`.
- **Status** (`utils/status.js`): the start time and the last run of each hourly job, in
  memory (`trackJob`). `GET /api/admin/status` adds the database, email and Stripe state
  and the 24-hour counts; `GET /api/admin/events` lists events. The frontend shows them in
  `ServicePage`.

## Keeping bars apart

- Every bar belongs to an organization, which is the customer. A bar created by an admin gets
  an organization of its own, with the same name.
- All of a bar's data has a `bar_id`.
- For managers and employees, `utils/tenant.js` sets `request.barId` from the logged-in user.
  Never take the bar from the URL or body in these routes. Only the admin routes
  (`/api/admin`) do that, because admins work across bars.
- Model functions for a bar's data take `barId` first and filter by it.

## Schedule rules

### Bar days and weeks

- Each bar has its own timezone and opening hours. Times use the 24-hour clock.
- A shift belongs to the bar day on which it starts. If a bar closes at 04:00, a shift that
  starts at 01:00 belongs to the previous day.
- A week runs from Monday to Sunday and is identified by its Monday.

These rules are in `backend/utils/weeks.js` and `frontend/src/utils/dates.js`. Change both
together.

### Planning and locked weeks

- A week is either in planning, when managers can change it, or locked, when nobody can.
- Locking saves a snapshot of the week, which is what employees see.
- After unlocking, employees keep seeing the snapshot until the week is locked again.
- A week that has never been locked shows employees no shifts, only a note that it isn't published.

### Allowed times

A shift can start up to an hour before opening and end up to an hour after closing, but it
must start before closing time. For a bar open 10:00–04:00, the week view therefore shows
09:00–05:00. The frontend enforces these limits; the API only checks that a shift ends after
it starts and lasts at most 24 hours.

## Frontend

### Schedule page

- Shifts are shown side by side in the order of the employee legend, not by start time.
  Managers can change the order for one day.
- With a mouse, managers drag a shift to change its time, day or place in the order, and drag
  its bottom edge to change when it ends. Times snap to 15 minutes.
- Clicking an empty spot, or **Add shift**, opens the new-shift form. It can add the same
  shift on several days in one request.
- Clicking an employee in the legend hides or shows their shifts. Clicking a date in the month
  view opens its week.

### Phones and touch screens

- On screens up to 640 px wide, the week view shows one day at a time, and forms open from the
  bottom of the screen.
- **My shifts** lists the user's own shifts for four weeks. It is available on all screens, and
  employees on phones see it first.
- On touch screens, managers tap a shift to change or delete it. Shifts can't be dragged
  there, so that the page scrolls normally.

### Offline use (PWA)

- `vite-plugin-pwa` builds the manifest and the service worker.
- The service worker keeps the app and the last loaded bar data, so the schedule also opens
  offline. It tries the network first. Logging in or out clears the saved bar data.
- It only works in a production build (`npm run build`), over HTTPS or on `localhost`; not with
  `npm run dev`.

## Background jobs

The server runs these jobs when it starts and then every hour (`backend/index.js`):

| Job | Runs on | Does |
| --- | --- | --- |
| Billing | The hosted service | Locks bars after their read-only period, and emails reminders about trials and deletion |
| Deletion | Every copy | Deletes bars whose deletion date has passed |

## Deleting data

- **Deleting a bar** (by its owner or an admin) happens 30 days later and can be undone until
  then. An admin can also delete it at once. The owner can export the bar's data first, as JSON
  or CSV.
- The deletion is permanent and covers all the bar's data, and every login account that
  belongs to no other bar. The organization is deleted with its last bar.
- **Removing an employee** also deletes all their shifts, including those in locked weeks.
- **Anonymising an employee** removes their account from the bar and replaces their name, but
  keeps their shifts. Use it for GDPR erasure requests.
