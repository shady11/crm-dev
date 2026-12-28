# CRM Dev

Web CRM for real estate construction developers.

Stack:
- React
- Vite
- shadcn/ui
- Node.js
- NestJS
- PostgreSQL
- Prisma

## Development with Docker

Requires Docker with Compose v2. Runs PostgreSQL, the API (NestJS watch mode)
and the web app (Vite) with source bind-mounted, so edits hot-reload.

```bash
docker compose up --build                     # first run (later: docker compose up)
docker compose exec api npx prisma db seed    # demo data: admin@crm.dev / password123
```

| Service | URL |
| --- | --- |
| Web | http://localhost:5173 |
| API | http://localhost:3000/api |
| API docs | http://localhost:3000/api/docs |
| PostgreSQL | `postgresql://postgres:password@localhost:5432/crm_dev` |

Pending migrations are applied automatically when the API container starts.
Common tasks:

```bash
docker compose exec api npx prisma migrate dev --name <change>   # new migration
docker compose exec api npm test                                 # API unit tests
docker compose logs -f api                                       # follow API logs
docker compose down -v                                           # stop and wipe the database
```

Dependencies are installed inside the containers (named volumes), and are
reinstalled automatically when a `package-lock.json` changes. Host ports can be
changed with `DB_PORT`, `API_PORT` and `WEB_PORT` (e.g. in a root `.env` file);
if you change `API_PORT` or `WEB_PORT`, also set `VITE_API_URL` / `FRONTEND_URL` to match.

## Production with Docker

`docker-compose.prod.yml` builds production images (`apps/api/Dockerfile`,
`apps/web/Dockerfile`) and runs PostgreSQL, the API and the web app. Only the
web container is published: nginx serves the built app and proxies `/api` and
the notifications WebSocket to the API, so the browser sees a single origin and
the same image works under any domain or office IP.

```bash
cp .env.prod.example .env.prod      # fill in passwords, JWT_SECRET, FRONTEND_URL
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod exec api npm run provision:super-admin
```

WhatsApp payment reminders need Meta credentials and approved templates; see
[docs/whatsapp-setup.md](docs/whatsapp-setup.md).

Migrations run on every API start. Uploaded documents live in the `uploads`
volume, the database in `db-data`. For HTTPS, put a TLS-terminating proxy in
front of the web container and list the HTTPS address in `FRONTEND_URL`.

On a server with a public address, `sudo ./deploy/setup.sh [domain]` does all of
this, including HTTPS and daily backups. For a free server, see
[docs/oracle-cloud-setup.md](docs/oracle-cloud-setup.md).

### Installing it on a phone

Over HTTPS the CRM can be installed like an app (Profile > App explains how on
each device) and sends the bell's notifications while it is closed. There is
nothing to configure: the server makes its own Web Push keys on first use and
keeps them in the database. It has to reach Apple's and Google's push servers
(`*.push.apple.com`, `fcm.googleapis.com`). The dev server has no service
worker, so notifications can only be tried on a production build.

To turn Instagram Direct messages into leads, see
[docs/instagram-setup.md](docs/instagram-setup.md).

