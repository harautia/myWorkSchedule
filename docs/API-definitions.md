# myWorkSchedule API reference

The myWorkSchedule backend provides a JSON API over HTTP. The web app uses it for everything
it does: logging in, planning shifts, managing staff, billing and administration.

This document describes every endpoint as of this version of the code. The API has no version of its
own and may change between 0.x releases; changes are listed in the [changelog](../CHANGELOG.md).

## Contents

1. [Conventions](#1-conventions)
2. [Authentication and roles](#2-authentication-and-roles)
3. [Errors](#3-errors)
4. [Rate limits](#4-rate-limits)
5. [Data types](#5-data-types)
6. [System](#6-system)
7. [Sessions and accounts](#7-sessions-and-accounts)
8. [Bar](#8-bar)
9. [Employees](#9-employees)
10. [Shifts](#10-shifts)
11. [Day orders](#11-day-orders)
12. [Schedule weeks](#12-schedule-weeks)
13. [Billing](#13-billing)
14. [Administration](#14-administration)
15. [Example](#15-example)

## 1. Conventions

| Topic | Rule |
| --- | --- |
| Base URL | The app's own address, with all paths under `/api`. In development: `http://localhost:3003/api` |
| Request body | JSON with `Content-Type: application/json`. Maximum size 100 kB. |
| Response body | JSON, except file downloads and `204 No Content` |
| Timestamps | ISO 8601. Responses are always in UTC, e.g. `2026-12-14T15:00:00.000Z` |
| Dates | `yyyy-MM-dd`, e.g. `2026-12-14` |
| Times of day | `HH:mm` on the 24-hour clock, in the bar's timezone |
| Ranges | `from` is included and `to` is not |
| Ids | Positive integers |
| Cross-origin requests | Not supported: the API sends no CORS headers |

In this document, `?` after a field name means that the field is optional.

## 2. Authentication and roles

### Session

Logging in sets a signed session token in an `httpOnly` cookie called `session`. Send the
cookie with every request that needs a login. There are no API keys or bearer tokens.

- A session lasts 7 days from login.
- Changing the account's password, or logging out, ends all its earlier sessions (on every device).
- In production the cookie is sent over HTTPS only, unless `COOKIE_SECURE` is turned off.

### Roles

| Role | `groups` value | Access |
| --- | --- | --- |
| Public | – | No login needed |
| Employee | `employeeGroup` | Reads their own bar's published schedule |
| Manager | `managerGroup` | Reads and changes their own bar |
| Owner | `managerGroup`, with `role: "owner"` | As a manager, plus billing, data export and deleting the bar |
| Admin | `adminGroup` | Manages all bars through `/api/admin` |

For bar users, the bar always comes from the session and never from the request, so one bar
can't reach another bar's data. A user who belongs to several bars uses the one they joined
first.

### Support mode

An admin can open a bar in support mode for one hour. They then see the bar as its managers
do, but every attempt to change its data answers `403`. Opening and leaving support mode is
recorded in the bar's audit log.

### Subscription access (hosted service only)

When `DEPLOYMENT_MODE=hosted`, the bar's subscription decides what its users can do. Blocked
requests answer `402` with the status in the body:

```json
{
  "error": "this bar is read-only because its subscription has ended",
  "subscriptionStatus": "read_only"
}
```

| `subscriptionStatus` | Access |
| --- | --- |
| `null`, `trialing`, `active`, `past_due` | Full |
| `read_only` | `GET` requests only |
| `incomplete`, `locked` | Only `GET /api/bar` and `GET /api/bar/export` |

The `/api/billing` endpoints work with every status. Self-hosted copies always have full
access. See [Running the hosted service](hosted-service.md).

## 3. Errors

Errors have a message in English that describes the problem:

```json
{ "error": "end must be after start" }
```

| Status | Meaning |
| --- | --- |
| `400` | The request is missing something, a value is invalid, or the body isn't valid JSON |
| `401` | Not logged in, the session has ended, or the login details are wrong |
| `402` | The bar's subscription doesn't allow the request (hosted service only) |
| `403` | The user's role doesn't allow the request |
| `404` | Not found, or the feature is turned off on this server |
| `409` | The request conflicts with the current state, e.g. a locked week or an email already in use |
| `413` | The request body is too large |
| `429` | Too many requests |
| `500` | Unexpected server error |
| `503` | The database or email isn't available |

Use the status code, not the message text, to decide what to do: messages may change.

## 4. Rate limits

Limits are counted per IP address, unless the row says otherwise. Endpoints on the same row share one limit.

| Endpoints | Limit |
| --- | --- |
| `POST /api/login`, `POST /api/login/2fa` | 10 failed attempts in 15 minutes, and 60 attempts of any kind in 15 minutes |
| `POST /api/login` | 10 failed attempts an hour for one account (the login in the body), from any address |
| `POST /api/login/2fa`, `POST /api/2fa/enable`, `POST /api/2fa/disable` | 5 wrong codes in 15 minutes for one account, from any address |
| `PUT /api/me/email` | 5 wrong passwords in 15 minutes for one account, from any address |
| `/api/invites/*`, `/api/password-reset*`, `/api/verify-email*` | 20 requests in 15 minutes |
| `POST /api/signup` | 5 requests an hour |
| `POST /api/employees`, `POST /api/employees/:employeeId/invite` | 50 requests an hour |

Over the limit, the API answers `429`. The `RateLimit-*` response headers show the limit, how
much of it is left and when it resets.

## 5. Data types

### User

The logged-in user.

| Field | Type | Description |
| --- | --- | --- |
| `id` | integer | |
| `username` | string or null | An account has a username, an email, or both |
| `email` | string or null | |
| `name` | string | |
| `groups` | string[] | See [Roles](#roles) |
| `role` | string or null | `owner`, `manager` or `employee`; null for admins |
| `barId`, `barName` | integer, string; or null | The user's current bar |
| `organizationId` | integer or null | The organization the bar belongs to |
| `employeeId` | integer or null | The user's entry on the schedule |
| `emailVerified` | boolean | Also true when the account has no email |
| `twoFactorEnabled` | boolean | The account uses two-factor login |
| `twoFactorRequired` | boolean | True for platform admins: they must turn it on |
| `subscriptionStatus` | string or null | See [Subscription access](#subscription-access-hosted-service-only) |
| `supportMode` | boolean | Only present, and true, in support mode |

### Bar

| Field | Type | Description |
| --- | --- | --- |
| `id` | integer | |
| `name` | string | At most 100 characters |
| `timezone` | string | IANA timezone, e.g. `Europe/Helsinki` |
| `opensAt`, `closesAt` | time | Must differ. A closing time earlier than the opening time is on the next day |
| `locale` | string | `en` or `fi` |
| `accentColor` | string | Hex colour, e.g. `#863bff` |
| `scheduledDeletionAt` | timestamp or null | When the bar will be deleted, if that is scheduled |

### Employee

| Field | Type | Description |
| --- | --- | --- |
| `id` | integer | |
| `name` | string | At most 100 characters |
| `role` | string | Role on the schedule, e.g. `waiter` or `manager` |
| `color` | string | Colour on the schedule |
| `anonymised` | boolean | True when the person's data has been erased on request |

### EmployeeDetails

An [Employee](#employee) with these additional fields, for managers:

| Field | Type | Description |
| --- | --- | --- |
| `account` | object or null | The login account: `{ username, email, groups, role }` |
| `invite` | object or null | The open invitation: `{ email, expiresAt }` |
| `shiftCount` | integer | Number of shifts, past and planned |

### Shift

| Field | Type | Description |
| --- | --- | --- |
| `id` | integer | |
| `employeeId` | integer | |
| `start`, `end` | timestamp | |

### ScheduleWeek

| Field | Type | Description |
| --- | --- | --- |
| `status` | string | `planning` or `locked` |
| `lockedAt` | timestamp or null | When the week was last locked |
| `lockedBy` | string or null | Name of the user who last locked it |
| `published` | boolean | True once the week has been locked, also after it is unlocked again |

### BarAccount

A login account in a bar, for admins.

| Field | Type | Description |
| --- | --- | --- |
| `id` | integer | User id |
| `username`, `email` | string or null | |
| `name` | string | |
| `groups` | string[] | |
| `role` | string | `owner`, `manager` or `employee` |
| `employee` | object or null | The linked schedule entry: `{ id, name, role }` |
| `createdAt` | timestamp | |

### Account rules

| Field | Rule |
| --- | --- |
| `username` | 3–32 characters: letters, numbers, dot, dash or underscore. Saved in lower case |
| `password` | 8–200 characters |
| `email` | A valid address of at most 254 characters. Saved in lower case |

Usernames and emails are unique across all bars on the server.

## 6. System

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/api/health` | Public | Checks the app and its database |
| GET | `/api/app-info` | Public | Describes this installation |

**`GET /api/health`** returns `{ status: "ok", version }`, or `503` with `status: "error"` when
the database can't be reached. Use it for uptime monitoring.

**`GET /api/app-info`** returns:

| Field | Description |
| --- | --- |
| `version` | App version |
| `deploymentMode` | `self-hosted` or `hosted` |
| `emailEnabled` | Whether the server can send email |
| `signupEnabled` | Whether anyone can sign up |
| `turnstileSiteKey` | Cloudflare Turnstile key for the sign-up form, or null |
| `operatorName`, `contactEmail`, `privacyUrl`, `sourceUrl` | Who runs this copy, from the `APP_*` settings. Empty when not set, except `sourceUrl` |

## 7. Sessions and accounts

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| POST | `/api/login` | Public | Logs in |
| POST | `/api/login/2fa` | Public | Second step of a login with two-factor login |
| POST | `/api/logout` | Public | Logs out, on every device |
| GET | `/api/me` | Logged in | Returns the logged-in [User](#user) |
| PUT | `/api/me/email` | Admin | Sets or changes the admin's own email |
| GET | `/api/2fa` | Logged in | Two-factor status: `{ enabled, required, recoveryCodesLeft }` |
| POST | `/api/2fa/setup` | Logged in | Starts the setup; returns `{ secret, otpauthUrl }` |
| POST | `/api/2fa/enable` | Logged in | Confirms the setup with `{ code }`; returns `{ recoveryCodes }` |
| POST | `/api/2fa/disable` | Logged in | Turns it off with `{ password, code }`; not for admins |
| POST | `/api/signup` | Public | Creates an organization, a bar and its owner |
| POST | `/api/verify-email` | Public | Confirms an email address |
| POST | `/api/verify-email/resend` | Logged in | Sends a new confirmation link |
| GET | `/api/invites/:token` | Public | Returns an invitation |
| POST | `/api/invites/:token/accept` | Public | Accepts an invitation |
| POST | `/api/password-reset` | Public | Asks for a password reset link |
| POST | `/api/password-reset/confirm` | Public | Sets a new password |

### `POST /api/login`

Body: `{ login, password }`, where `login` is an email address or a username. The older field
name `username` also works.

Returns the [User](#user) and sets the session cookie. Wrong details answer `401`, without
saying which one was wrong.

If the account uses two-factor login, the password alone is not enough: the answer is
`{ twoFactorRequired: true }`, no session is started, and a short-lived (5 minutes) cookie
`login_challenge` is set. Send the code to `POST /api/login/2fa`.

### `POST /api/login/2fa`

Body: `{ code }`: the 6-digit code from the authenticator app, or a recovery code
(`xxxxx-xxxxx`). Needs the `login_challenge` cookie from `POST /api/login`. Returns the
[User](#user) and sets the session cookie. A wrong code answers `401`; an expired or missing
challenge answers `401` with "the login has expired". A code works once, and so does a recovery
code.

### `POST /api/logout`

Clears the session cookie, ends all the account's sessions (a copied cookie stops working
too) and returns `{ ok: true }`.

### `PUT /api/me/email`

Body: `{ email, password }`, where `password` is the admin's current password. Sets or changes
the logged-in platform admin's email and returns `{ email }`. `400` for an invalid email, `403`
for a wrong password or an account that isn't an admin, `409` if the email is in use.

### Two-factor login (`/api/2fa`)

Works for any logged-in account; it is **required for platform admins**. Until an admin has
turned it on, every other endpoint (except `/api/me` and `/api/logout`) answers `403` with
`{ error, twoFactorSetupRequired: true }`.

- `POST /api/2fa/setup` stores a new secret that isn't active yet and returns it as `secret`
  (base32) and as an `otpauthUrl` for authenticator apps. `409` if it is already on.
- `POST /api/2fa/enable` with `{ code }` checks a code from the app, turns it on and returns
  `{ recoveryCodes }`: eight single-use codes, shown only this once.
- `POST /api/2fa/disable` with `{ password, code }` (the code may be a recovery code) turns it
  off, ends the other sessions and keeps this one. `403` for admins, `401` for wrong details.

The [User](#user) has `twoFactorEnabled` and `twoFactorRequired`.

### `POST /api/signup`

Only available when `ALLOW_SIGNUP` is on; otherwise `404`. It is on by default for the hosted
service and off by default for self-hosted copies.

| Field | Required | Description |
| --- | --- | --- |
| `name` | Yes | The owner's name |
| `email`, `password` | Yes | See [Account rules](#account-rules) |
| `barName` | Yes | |
| `country` | Yes | Two-letter country code, e.g. `FI` |
| `timezone`, `opensAt`, `closesAt` | Yes | See [Bar](#bar) |
| `locale` | No | `en` (default) or `fi` |
| `captchaToken` | When Turnstile is on | Token from the Turnstile widget |

Returns `201` with the [User](#user) and logs them in. The owner is also added to the schedule
as a manager. If the server can send email, the owner gets a confirmation link and must use it
before they can invite staff. An email already in use answers `409`.

### `POST /api/verify-email`

Body: `{ token }` from the confirmation link. Returns `204`. A link works once, for 7 days;
after that the answer is `404`.

### `POST /api/verify-email/resend`

Sends a new link and returns `202`. Earlier links stop working. Answers `409` if the email is
already confirmed, and `503` if the email can't be sent.

### `GET /api/invites/:token`

Returns `{ name, email, barName, locale }`. An invitation works once, for 7 days; after that
the answer is `404`.

### `POST /api/invites/:token/accept`

Body: `{ password }`. Creates the account, logs the person in and returns `201` with the
[User](#user). Answers `409` if the email or the employee already has an account.

### `POST /api/password-reset`

Body: `{ email }`. Always returns `202`, so the answer doesn't reveal who has an account. A
link is sent only if the account exists and the server can send email.

### `POST /api/password-reset/confirm`

Body: `{ token, password }`. Sets the password, ends all the account's sessions and returns
`204`. It doesn't log the user in. A used or expired link answers `404`.

## 8. Bar

The logged-in user's own bar.

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/api/bar` | Manager, employee | Returns the [Bar](#bar) |
| PUT | `/api/bar` | Manager | Changes the bar's settings |
| GET | `/api/bar/onboarding` | Manager | Returns the new bar's checklist |
| POST | `/api/bar/onboarding/dismiss` | Manager | Hides the checklist for good |
| GET | `/api/bar/export` | Owner | Downloads the bar's data |
| POST | `/api/bar/deletion` | Owner | Schedules the bar's deletion |
| DELETE | `/api/bar/deletion` | Owner | Cancels a scheduled deletion |

### `PUT /api/bar`

Body: `{ name, timezone, opensAt, closesAt, locale?, accentColor? }`. Optional fields keep
their current value when left out. Returns the updated [Bar](#bar).

### `GET /api/bar/onboarding`

Returns four booleans. `POST /api/bar/onboarding/dismiss` returns the same object.

| Field | True when |
| --- | --- |
| `invite` | Staff have been invited or added |
| `plan` | A shift has been planned |
| `lock` | A week has been locked |
| `dismissed` | A manager has hidden the checklist |

### `GET /api/bar/export`

| Query | Download |
| --- | --- |
| `format=json` (default) | All the bar's data, without passwords or link tokens |
| `format=csv` | The shifts, in the bar's local time, for spreadsheets |

### `POST /api/bar/deletion`

Body: `{ confirmName }`, which must match the bar's name. The bar is deleted 30 days later and
works normally until then. Returns the [Bar](#bar) with `scheduledDeletionAt` set, or `409` if
deletion is already scheduled.

`DELETE /api/bar/deletion` cancels it and returns the [Bar](#bar).

## 9. Employees

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/api/employees` | Manager, employee | Lists everyone on the schedule as [Employee](#employee)[] |
| GET | `/api/employees/details` | Manager | Lists them as [EmployeeDetails](#employeedetails)[] |
| POST | `/api/employees` | Manager | Adds an employee |
| POST | `/api/employees/:employeeId/invite` | Manager | Sends an invitation, or sends it again |
| PUT | `/api/employees/:employeeId` | Manager | Changes an employee |
| POST | `/api/employees/:employeeId/anonymise` | Manager | Erases personal data and keeps the shifts |
| DELETE | `/api/employees/:employeeId` | Manager | Removes an employee and their shifts |

Managers' login accounts are handled by the admin. The `:employeeId` endpoints answer `403`
for an employee who has a manager account.

### `POST /api/employees`

Adds the person to the schedule as a waiter. There are two ways to do it:

| Way | Body | Result |
| --- | --- | --- |
| Invitation | `{ name, email }` | The person gets a link and chooses their own password |
| Direct | `{ name, username, password, email? }` | The login account is created at once |

The request counts as direct when it has a `password`. Returns `201` with the
[EmployeeDetails](#employeedetails). For an invitation, the answer also has `inviteSent`:

| Field | Description |
| --- | --- |
| `email` | The address invited |
| `sent` | Whether the email was sent |
| `url` | The invitation link, only when `sent` is false, for the manager to pass on |

Inviting answers `403` until the manager has confirmed their own email. A username or email
already in use answers `409`.

### `POST /api/employees/:employeeId/invite`

Body: `{ email? }`, by default the open invitation's address. Returns `{ email, sent, url? }`
as above. The earlier invitation stops working. Answers `409` if the employee already has an
account or has been anonymised.

### `PUT /api/employees/:employeeId`

Body: at least one of `{ name?, email?, password? }`. Returns the updated
[EmployeeDetails](#employeedetails).

- A new name changes both the schedule and the login account.
- A new password ends the employee's sessions.
- An empty `email` removes the address, if the account has a username to log in with.

### `POST /api/employees/:employeeId/anonymise`

For data erasure requests (GDPR). Removes the employee from the bar's accounts, deletes their
open invitations and replaces their name with "Former employee" and their id. The shifts stay.
This can't be undone. Returns the updated [EmployeeDetails](#employeedetails).

### `DELETE /api/employees/:employeeId`

Deletes the employee and all their shifts, also from locked weeks. The login account is deleted
too, unless it belongs to another bar. This can't be undone. Returns `204`.

## 10. Shifts

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/api/shifts` | Manager, employee | Lists the bar's shifts |
| GET | `/api/shifts/mine` | Manager, employee | Lists the logged-in user's own shifts |
| POST | `/api/shifts` | Manager | Adds a shift |
| POST | `/api/shifts/batch` | Manager | Adds several shifts |
| PUT | `/api/shifts/:id` | Manager | Changes a shift |
| DELETE | `/api/shifts/:id` | Manager | Deletes a shift |

### Rules

- A shift must end after it starts and can last at most 24 hours.
- The employee must belong to the bar.
- Changes in a locked week answer `409`. This includes moving a shift into or out of one.
- The API doesn't check opening hours or overlapping shifts. The web app's forms limit shifts
  to the opening hours, plus an hour before and after.

### Reading shifts

`GET /api/shifts` and `GET /api/shifts/mine` require `from` and `to` as timestamps. They
return the [Shift](#shift)s that start in that range, ordered by start time.

Managers get the live schedule. Employees get the version published when the week was last
locked, so they get nothing for a week that has never been locked.

### Changing shifts

| Request | Body | Returns |
| --- | --- | --- |
| `POST /api/shifts` | `{ employeeId, start, end }` | `201` with the [Shift](#shift) |
| `POST /api/shifts/batch` | `{ shifts: [{ employeeId, start, end }, …] }`, 1–62 shifts | `201` with the [Shift](#shift)s |
| `PUT /api/shifts/:id` | Any of `employeeId`, `start`, `end` | The updated [Shift](#shift) |
| `DELETE /api/shifts/:id` | – | `204` |

A batch is all or nothing: if one shift is invalid or in a locked week, none are added.

## 11. Day orders

A day order is the order in which employees are shown on one day of the schedule.

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/api/day-orders` | Manager, employee | Returns the saved orders by date |
| PUT | `/api/day-orders/:day` | Manager | Saves one day's order |

**`GET /api/day-orders`** accepts optional `from` and `to` dates. As with shifts, managers get
the live orders and employees the published ones. Days without a saved order are left out:

```json
{ "2026-12-14": [3, 1, 2] }
```

**`PUT /api/day-orders/:day`** takes `{ order: [employeeId, …] }`, where each employee appears
once, and returns the saved list. A day in a locked week answers `409`.

## 12. Schedule weeks

A week is either being planned or locked. Locking a week publishes it to employees and stops
changes.

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/api/schedule-weeks` | Manager, employee | Returns the status of each week in a range |
| POST | `/api/schedule-weeks/:week/lock` | Manager | Locks and publishes a week |
| POST | `/api/schedule-weeks/:week/unlock` | Manager | Opens a week for changes |

A week runs from Monday to Sunday, and `:week` is the date of its Monday; any other date
answers `400`. A shift belongs to the bar day on which it starts, in the bar's timezone. When a
bar closes after midnight, the hours before closing belong to the previous day. For a bar that
closes at 04:00, a shift that starts at 01:00 on Monday is therefore part of the previous week.

**`GET /api/schedule-weeks`** requires `from` and `to` as dates, and returns a
[ScheduleWeek](#scheduleweek) for every week that overlaps the range:

```json
{
  "2026-12-14": {
    "status": "locked",
    "lockedAt": "2026-12-11T12:30:00.000Z",
    "lockedBy": "Anna",
    "published": true
  }
}
```

**`POST /api/schedule-weeks/:week/lock`** and **`/unlock`** take no body and return the
[ScheduleWeek](#scheduleweek). After unlocking, employees keep seeing the last locked version
until the week is locked again.

## 13. Billing

Only for the hosted service; self-hosted copies answer `404`.

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/api/billing` | Owner | Returns the subscription |
| POST | `/api/billing/checkout` | Owner | Starts a subscription in Stripe Checkout |
| POST | `/api/billing/portal` | Owner | Opens Stripe's customer portal |
| POST | `/api/stripe/webhook` | Stripe | Receives subscription and invoice events |

### `GET /api/billing`

| Field | Type | Description |
| --- | --- | --- |
| `status` | string or null | See [Subscription access](#subscription-access-hosted-service-only) |
| `trialEndsAt` | timestamp or null | |
| `billingInterval` | string or null | `month` or `year` |
| `currentPeriodEndsAt` | timestamp or null | |
| `cancelAtPeriodEnd` | boolean | Whether the subscription ends after the current period |
| `endedAt` | timestamp or null | When the subscription ended and the bar became read-only |
| `lockedAt` | timestamp or null | When the read-only period ends: 14 days after `endedAt` |
| `scheduledDeletionAt` | timestamp or null | When the data will be deleted |
| `barCount` | integer | Number of bars in the organization |
| `hasCustomer` | boolean | Whether the customer portal can be opened |
| `canSubscribe` | boolean | Whether a new subscription can be started |

### `POST /api/billing/checkout`

Body: `{ interval? }`, which is `month` (default) or `year`. Returns `{ url }`; send the owner
there. Answers `409` if the bar already has full access.

### `POST /api/billing/portal`

Returns `{ url }` of the page where the owner changes their card or plan, sees invoices or
cancels. Answers `409` if there is no Stripe customer yet.

### `POST /api/stripe/webhook`

Called by Stripe only. The `stripe-signature` header is checked against the raw request body,
and an invalid signature answers `400`. Each event is handled once, even if Stripe sends it
again.

## 14. Administration

All endpoints here require the admin role. An unknown `:barId`, `:userId` or `:personId`
answers `404`.

### Bars

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/admin/bars` | Lists all bars, each with `createdAt`, `employeeCount` and `userCount` |
| POST | `/api/admin/bars` | Creates a bar and its owner |
| GET | `/api/admin/bars/:barId` | Returns `{ bar, users }`: the [Bar](#bar) and its [BarAccount](#baraccount)[] |
| PUT | `/api/admin/bars/:barId` | Changes the settings, as in [`PUT /api/bar`](#put-apibar) |
| DELETE | `/api/admin/bars/:barId` | Deletes a bar, in 30 days or at once |
| DELETE | `/api/admin/bars/:barId/deletion` | Cancels a scheduled deletion and returns the [Bar](#bar) |
| GET | `/api/admin/bars/:barId/audit` | Returns the bar's 50 newest audit log events |
| GET | `/api/admin/status` | How the service is doing: database, email, Stripe, background jobs, error counts |
| GET | `/api/admin/events` | Events of all bars, newest first, filtered and paged |

**`POST /api/admin/bars`** takes the bar's settings and its first manager, who becomes the
owner. Returns `201` with `{ bar, users }`.

```json
{
  "bar": {
    "name": "Example Bar",
    "timezone": "Europe/Helsinki",
    "opensAt": "10:00",
    "closesAt": "04:00"
  },
  "manager": {
    "username": "anna",
    "name": "Anna",
    "password": "a-long-password"
  }
}
```

`locale` and `accentColor` are optional for the bar, and `email` for the manager.

**`DELETE /api/admin/bars/:barId`** schedules the deletion in 30 days and returns the
[Bar](#bar).

> **Warning:** With `?now=true` the bar is deleted at once, with its employees, shifts and all
> accounts that belong to no other bar. This can't be undone. Returns `204`.

**`GET /api/admin/bars/:barId/audit`** returns events as
`{ id, action, actorName, details, createdAt }`, newest first. Actions include `support.open`,
`support.close`, `bar.export`, `bar.deletion_scheduled`, `bar.deletion_cancelled`,
`employee.anonymise` and `person.erase`.

**`GET /api/admin/status`** returns the state of the running server (jobs start over when it
restarts):

```json
{
  "version": "0.3.0",
  "deploymentMode": "self-hosted",
  "node": "v22.16.0",
  "startedAt": "2026-12-25T08:00:00.000Z",
  "uptimeSeconds": 11040,
  "database": { "ok": true, "latencyMs": 4 },
  "email": { "configured": false },
  "stripe": { "enabled": false, "lastWebhookAt": null },
  "jobs": { "billing": { "lastRunAt": "2026-12-25T10:00:00.000Z", "durationMs": 12, "ok": true, "result": {}, "error": null } },
  "errorsLast24h": 0,
  "failedLoginsLast24h": 3
}
```

With the database down `database.ok` is `false` and the two counts are `null`.

**`GET /api/admin/events`** returns `{ events, nextBefore }`; each event is
`{ id, action, actorName, barId, barName, details, createdAt }`. `?action=` filters by one action
or, with a trailing dot (`auth.`), a family; `?limit=` is 1–100 (default 50); `?before=` is the
`nextBefore` of the previous page (`null` on the last page). Besides the audit actions above:
`auth.login_failed`, `auth.rate_limited`, `auth.2fa_failed`, `error.unhandled`, `job.failed`, `email.failed` and
`stripe.webhook_failed`. These are deleted after 90 days.

### Managers

| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/admin/bars/:barId/managers` | Adds a manager |
| PUT | `/api/admin/bars/:barId/managers/:userId` | Changes a manager |
| DELETE | `/api/admin/bars/:barId/managers/:userId` | Removes a manager |

**`POST`** takes `{ username, name, password, email? }`. The manager is also added to the
schedule. Returns `201` with the [BarAccount](#baraccount).

**`PUT`** takes at least one of `{ name?, email?, password? }` and returns the
[BarAccount](#baraccount). A new name also changes the schedule, and a new password ends the
manager's sessions.

**`DELETE`** removes the manager from the bar and returns `204`. The account is deleted unless
it belongs to another bar; the schedule entry and shifts stay. When the owner is removed, the
oldest remaining manager becomes the owner. A bar's last manager can't be removed (`409`).

### Organizations

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/admin/organizations` | Lists organizations with their bars, subscription and activity |

| Query | Description |
| --- | --- |
| `search` | Optional. Matches the names of organizations and bars |
| `status` | Optional. A subscription status, or `none` for organizations without one |

Each organization has `id`, `name`, `country`, the subscription's details, `bars`
(`{ id, name }[]`), `activeUsers` (users active in the last 30 days) and `lastActiveAt`.

### Support mode

| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/admin/bars/:barId/support` | Opens the bar in [support mode](#support-mode) |
| DELETE | `/api/admin/support` | Leaves support mode |

Opening takes `{ reason }` of 3–500 characters, which is saved in the audit log. Both return
`204`.

### People (GDPR requests)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/admin/people?email=` | Finds a person by their exact email address |
| GET | `/api/admin/people/:personId/export` | Downloads everything stored about the person, as JSON |
| POST | `/api/admin/people/:personId/erase` | Erases the person |

**`GET /api/admin/people`** returns `{ id, name, email, username, isAdmin, bars }`, where `bars`
is a list of `{ id, name, role }`. Answers `404` if nobody has the address.

**`POST /api/admin/people/:personId/erase`** deletes the account and anonymises the person's
name in every bar. Their shifts stay. This can't be undone. Returns `204`, or `409` if the
person is an admin or the last manager of a bar.

## 15. Example

Log in, add a shift and publish its week with `curl`. The session cookie is kept in
`cookies.txt`.

```sh
API=http://localhost:3003/api

# Log in
curl -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"login": "anna", "password": "a-long-password"}' \
  $API/login

# Add a shift on Monday 14 December, 17:00-23:00 in Helsinki
curl -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"employeeId": 1, "start": "2026-12-14T17:00:00+02:00", "end": "2026-12-14T23:00:00+02:00"}' \
  $API/shifts

# Lock the week, which publishes it to employees
curl -b cookies.txt -X POST $API/schedule-weeks/2026-12-14/lock
```

The second request returns the new shift:

```json
{
  "id": 101,
  "employeeId": 1,
  "start": "2026-12-14T15:00:00.000Z",
  "end": "2026-12-14T21:00:00.000Z"
}
```
