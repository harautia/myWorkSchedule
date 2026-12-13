# myWorkSchedule

Open-source work schedules for bars. Managers plan the week and publish it; every employee
sees their own shifts on their phone.

- **Website and documentation:** <https://harautia.github.io/myWorkSchedule/>
- **Self-hosting:** [install with Docker](https://harautia.github.io/myWorkSchedule/self-hosting/install/)
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md)
- **Where it's heading:** [docs/SPECIFICATION.md](docs/SPECIFICATION.md) · [Changelog](CHANGELOG.md)

Anyone can run their own copy. A hosted service run by the author, with exactly the same
features, is planned for bars that would rather not maintain a server.

## Quick start (self-hosting)

```bash
curl -fsSLO https://raw.githubusercontent.com/harautia/myWorkSchedule/master/docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/harautia/myWorkSchedule/master/.env.example -o .env
# fill in POSTGRES_PASSWORD and SESSION_SECRET in .env (openssl rand -hex 32)
docker compose up -d
docker compose exec app npm run create-admin -- --username admin --name "Your Name"
```

Then put a reverse proxy with HTTPS in front of `127.0.0.1:3003`; see the
[installation guide](https://harautia.github.io/myWorkSchedule/self-hosting/install/).

## Licence

Copyright © 2026 Hannu Rautiainen and contributors.

myWorkSchedule is free software: you can redistribute it and/or modify it under the terms
of the [GNU Affero General Public License](LICENSE) as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later version. If
you run a changed version for others over a network, you must offer them its source code.
The name and logo are covered by the [trademark policy](TRADEMARK.md).

---

# Developer notes

The rest of this file explains the code. Local setup is in [CONTRIBUTING.md](CONTRIBUTING.md).

## Status

- **Step 1 (done):** frontend calendar with week and month views, using mock data.
- **Step 2 (done):** Express + Knex + PostgreSQL backend; the frontend reads and saves through the API.
- **Step 3 (done):** login and user groups (`adminGroup`, `managerGroup`, `employeeGroup`) with a page per group.
- **Step 4 (done):** admin operations: create a bar with its first manager, edit bar settings,
  add/remove managers, set a manager's name or new password (password recovery), delete a bar.
  A manager created by the admin is also put on the schedule (employee with role `manager`, linked to the account).
- **Step 5 (done):** manager operations on the Employees page: add an employee (on the schedule as a
  waiter, with an `employeeGroup` login in the manager's own bar), rename, set a new password, remove
  (deletes the login, the employee and all their shifts). Managers' accounts stay admin-only.
  On the schedule, managers add shifts (click an empty spot in the week view, or "Add shift") and delete them (×).
- **Step 6 (done):** planning and locked weeks. Each bar week (Mon–Sun bar days) is either in
  *planning* (managers can change it) or *locked* (nobody can). Locking publishes a snapshot of the
  week to employees; after unlocking, employees keep seeing that snapshot until the week is locked again.
  Weeks never locked show employees no shifts ("not published yet"). The migration locked every week that
  already had shifts; new weeks start in planning.
- **Step 7 (done):** several bar days can be chosen when adding a shift (one request, all or nothing).
- **Step 8 (done):** mobile + PWA (phase A). On phones the app has a "My shifts" list, which is the
  default for employees. The week view shows one day at a time with a day strip, and tables become cards.
  On touch screens, managers tap a shift to edit or delete it instead of dragging. The app can be installed
  as a PWA, and the last loaded schedule is shown offline. Phase B ideas: web push when a week is locked,
  and a personal iCal feed.
- **Step 9 (done):** open-source ready (spec phase 1a):
  - AGPL-3.0 licence, community files, trademark policy, issue/PR templates
  - Docker image and Compose files, settings from environment variables, migrations on start
  - `npm run create-admin`, `/api/health` and `/api/app-info`
  - footer from settings with a source code link
  - CI (lint, tests, licences, Docker build, DCO) and a release workflow
  - the project website in `website/`
- **Next:** use the bar's opening hours from `GET /api/bar` in the frontend (still constants in `src/utils/dates.js`).

## Frontend

```bash
cd frontend
npm install
npm run dev    # http://localhost:5173
npm test
npm run lint
```

- Week starts on Monday, 24h times.
- The bar is open 10:00–04:00, so the week view spans 10:00 → 04:00 and a shift
  that crosses midnight (e.g. 18–02) is shown in the column of the day it starts.
- Shifts are shown side by side in employee (legend) order, not by start time. The order can be
  changed per day by dragging a shift left/right inside its day.
- In the week view, drag a shift to move it (up/down = time, into another column = day,
  left/right = position in the day), or drag its bottom edge to
  change the end time. Snaps to 15 min and stays within opening hours. Changes are saved to the backend.
- Managers add a shift by clicking an empty spot in a day (or with "Add shift"), and delete one with its × button.
  In the new-shift form several bar days can be chosen in a small calendar; the same shift is then added on
  every chosen day in one request (days in locked weeks can't be chosen).
- Above the week view, managers see the week's state with **Lock week** / **Unlock week**. Shifts of a
  locked week can't be added, dragged or deleted. The month view marks locked weeks with 🔒.
- Click an employee in the legend to hide/show their shifts; click a date in the month view to open that week.
- **Phones (≤ 640px):**
  - **My shifts** (toolbar) lists your own shifts for 4 weeks, and it is the default view for employees.
  - The week view shows one day, picked from a Mon–Sun strip.
  - The new and edit shift forms open as a sheet from the bottom.
- **Touch screens:** shifts aren't draggable, so the page scrolls normally. Managers tap a shift to change
  its employee or times, or to delete it.
- **PWA:**
  - `vite-plugin-pwa` builds a manifest (icons in `public/icons/`) and a service worker.
  - The service worker precaches the app and caches bar data GETs, network first, so the last loaded
    schedule works offline. The cache is cleared on login and logout.
  - It only works in a production build (`npm run build`), served over HTTPS or on `localhost`, not in `npm run dev`.
- The code talking to the backend is in `src/services/`.

### Data shape

```js
employee = { id, name, role: 'manager' | 'waiter', color }
shift    = { id, employeeId, start, end } // ISO timestamps
```

## Backend

```bash
cd backend
npm install
cp .env.example .env         # then edit the database URLs
createdb myworkschedule && createdb myworkschedule_test
npm run migrate && npm run migrate:test
npm run seed                 # two bars, employees, 6 weeks of shifts, dev accounts
npm run dev                  # http://localhost:3003 (the Vite dev server proxies /api here)
npm test
npm run lint
```

Log in with one of the seeded development accounts (password `secret` for all of them):

| Username | Group | Bar | Sees |
| --- | --- | --- | --- |
| `admin` | adminGroup | none | **Bars**: every bar using the service; open one to manage it |
| `anna` | managerGroup | Imaginary Bar | **Schedule** (can edit) and **Employees** |
| `mikko`, `liisa` | employeeGroup | Imaginary Bar | **Schedule**, read-only |
| `laura` | managerGroup | Harbour Pub | same as anna, for Harbour Pub |
| `ville` | employeeGroup | Harbour Pub | same as mikko, for Harbour Pub |

`.env` also needs `SESSION_SECRET` (a long random string), see `.env.example`.

### Users, memberships and groups

- `users` holds login accounts (password hashed with scrypt). `is_admin` marks platform admins,
  who belong to no bar.
- `memberships` says which bars a user belongs to, with a role (`owner`, `manager` or `employee`)
  and optionally the `employee_id` of their place on the schedule. Each bar has one owner (the
  account owner, later also for billing); when the owner is removed, the oldest remaining
  manager becomes the owner. A user can belong to several bars; until switching between bars
  is built (spec TEN-04), they work in the bar they joined first.
- The groups the app checks come from these: `is_admin` → `adminGroup`, owner or manager →
  `managerGroup`, employee → `employeeGroup`.
- Login sets an httpOnly cookie with a JWT that only holds the user id. `requireAuth` loads the user,
  bar and groups from the database on every request, so changes take effect immediately.
- Every session token carries the user's `session_version`. Setting a new password bumps it, so old
  sessions stop working (an admin resetting a lost password also logs out whoever has the old one).
- `requireGroup(...)` guards routes. The frontend (`src/utils/access.js`) only decides which pages to show;
  the backend enforces the same rules.

| Group | Can |
| --- | --- |
| adminGroup | list all bars and their users, create/edit/delete bars, add/edit/remove managers (`/api/admin/*`); has no bar of its own |
| managerGroup | view and change own bar's schedule; add, rename, reset the password of and remove own bar's employees (not managers) |
| employeeGroup | view own bar's schedule |

### Multiple bars

- Every bar belongs to an organization (`organizations`, the customer). Bars created by an admin
  get an organization of their own, with the same name.
- Tables `employees`, `shifts`, `day_orders` and `memberships` all have a `bar_id` referencing `bars`.
- `utils/tenant.js` sets `request.barId` from the logged-in user. Every model function takes
  `barId` first and filters by it. A bar id is never taken from the URL or body.
- Opening hours and timezone are stored per bar (`GET /api/bar`).
- Deleting a bar (by its owner or an admin) happens 30 days later and can be undone until then. An
  admin can also delete it at once. The owner can export the bar's data first, as JSON or CSV.
- The deletion is permanent and covers all the bar's data: employees, shifts, day orders, and every
  login account that doesn't belong to another bar too. The organization is deleted with its last bar.

### API

See the [API reference](docs/API-definitions.md) for every endpoint, its access rules and its
request and response formats.
