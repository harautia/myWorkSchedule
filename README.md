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
docker compose exec app npm run create-admin -- --username admin --name "Your Name" --email you@example.com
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

### API

See the [API reference](docs/API-definitions.md) for every endpoint, its access rules and its
request and response formats.
