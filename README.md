# Internship CRM

Run an internship and mentoring programme in one place: applications, matching, a shared
pipeline from the first contact to the job, meetings, weekly reports and certificates.
For universities, training providers, NGOs and companies that host interns. The interface
is in English, Turkish and German.

**[Website](https://interncrm.com)** ·
**[Try the live demo](https://interncrm.com/demo)** (no account needed) ·
[Features](https://interncrm.com/features) ·
[Pricing](https://interncrm.com/pricing) ·
[Ask for a walkthrough](https://interncrm.com/for-companies) ·
[Türkçe](https://interncrm.com/tr) ·
[Deutsch](https://interncrm.com/de)

[![A mentor's board: each mentee is a card in the column of their stage](public/screenshots/mentor-desktop-light.webp)](https://interncrm.com/demo)

## Features

- **One pipeline per mentee**, from first contact through the internship to the job, with deadlines.
- **Matching**: search candidates, assign mentors and companies, one active mentor per mentee.
- **Everything that happened**: meetings, calls, e-mails and notes on the same record.
- **Weekly reports, goals and certificates** for the person doing the internship.
- **An employer area**: roles, applications, interviews and offers.
- **A dashboard per role**: admin, mentor, mentee and company.
- **Moves in from Excel or CSV**, with a preview before anything is written.
- **Calendar, single sign-on, API and webhooks**: see [Integrations](https://interncrm.com/integrations).

The full list is the [feature catalogue](https://interncrm.com/features); what changed
lately is in the [release notes](https://interncrm.com/release-notes).

## Use it

| | |
|---|---|
| **Hosted** | [Start on interncrm.com](https://interncrm.com/signup). Updates and backups are ours. |
| **Self-hosted** | Free under the AGPL-3.0: see [Local setup](#local-setup) and [License](#license). |
| **Commercial license** | For closed-source use: see [Commercial licensing & hosting](#commercial-licensing--hosting). |

## Tech stack

Next.js 15 (App Router) · React 19 · TypeScript · Prisma 5 · MySQL · NextAuth 4 ·
Tailwind CSS · Nodemailer · Docker.

## Architecture

```mermaid
flowchart LR
  U[Browser] --> P[Next.js App Router]
  P --> API[/api routes/]
  API --> PR[Prisma]
  PR --> DB[(MySQL)]
  AUTH[NextAuth JWT] --- API
  CRON[Job queue] --> MAIL[SMTP / Nodemailer]
  CRON --> PR
```

## Pipeline stages

```mermaid
stateDiagram-v2
  [*] --> APPLICATION_100
  APPLICATION_100 --> APPROVAL_PENDING_220
  APPROVAL_PENDING_220 --> INTERVIEW_PENDING_250
  INTERVIEW_PENDING_250 --> INTRODUCTION_PENDING_270
  INTRODUCTION_PENDING_270 --> INTERNSHIP_STARTING_300
  INTERNSHIP_STARTING_300 --> INTERNSHIP_IN_PROGRESS_450
  INTERNSHIP_IN_PROGRESS_450 --> INTERNSHIP_COMPLETED_490
  INTERNSHIP_IN_PROGRESS_450 --> INTERNSHIP_DROPPED_460
  INTERNSHIP_IN_PROGRESS_450 --> INTERNSHIP_FOUND_ELSEWHERE_800
  INTERNSHIP_COMPLETED_490 --> JOB_SEEKING_500
  JOB_SEEKING_500 --> HIREABLE_600
  HIREABLE_600 --> HIRED_660
  INTERNSHIP_COMPLETED_490 --> EMPLOYED_700
  HIRED_660 --> [*]
  EMPLOYED_700 --> [*]
```

## Local setup

Prerequisites: Node.js/npm and a running Docker engine with Docker Compose
(for the local MySQL 8 database below). If you already have a local MySQL 8
instance, use its connection details and skip the Docker step.

```bash
# 1. Install
npm install

# 2. Configure env
cp .env.example .env        # for a fresh checkout; keep any existing .env
# Set DATABASE_URL="mysql://crm:crm@127.0.0.1:3306/internship_crm"
# Set NEXTAUTH_URL="http://localhost:3000" and your own NEXTAUTH_SECRET.
# Configure SMTP_* if you need email delivery.

# 3. Start local MySQL; wait until the db service is healthy
npm run db:dev:up
docker compose -f docker-compose.dev.yml ps

# 4. Sync DB schema (this project uses db push, not migrations)
npx prisma db push

# 5. Create the first admin
npx prisma db seed          # uses SEED_ADMIN_* env (default admin@example.com / ChangeMe123!)

# 6. Run
npm run dev                 # http://localhost:3000
```

Use a local development database for schema changes. If you keep your app's
configuration in `.env.local`, pass `DATABASE_URL` explicitly to the Prisma CLI;
it reads `.env`, not `.env.local`. See [local development](docs/local-dev.md)
for that setup. `npm run db:dev:down` stops the local database and preserves its
data volume.

### Required environment variables

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | MySQL connection string |
| `NEXTAUTH_URL` | App base URL |
| `NEXTAUTH_SECRET` | NextAuth signing secret |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | Email (invites, reminders) |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` / `SEED_ADMIN_NAME` | First admin (seed, optional) |

See [`.env.example`](.env.example) for the full list.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Dev server (http://localhost:3000) |
| `npm run build` | Production build |
| `npm run start` | Serve production build |
| `npm run lint` | Lint (`next lint`) |
| `npm run check:i18n` | Verify EN/TR/DE dictionary key parity (`scripts/check-i18n.ts`); CI gate |
| `npm run test:e2e` | Playwright smoke tests |
| `npm run test:e2e:headed` | Run the Playwright smoke tests with a visible browser |
| `npm run test:stress` | Load/stress test against the app (`scripts/stress-test.mjs`; see `docs/testing.md`) |
| `npm run import:csv` | Import legacy mentoring CSV data from a file or URL (`scripts/import-csv.mjs`); dry-run by default, use `--owner=<email> --apply` to write |
| `npm run seed:templates` | Seed the built-in document templates (`prisma/seed-templates.mjs`) |
| `npm run db:dev:up` | Start the local dev MySQL via Docker Compose (`docker-compose.dev.yml`) |
| `npm run db:dev:down` | Stop and remove the local dev MySQL container |
| `npm run postinstall` | Regenerate the Prisma client (runs automatically after `npm install`) |
| `npx prisma db push` | Sync schema to DB (local only — schema changes: [docs/migrations.md](docs/migrations.md)) |
| `npx prisma db seed` | Seed first admin |

## Testing

Several kinds of test guard the app — functional E2E, accessibility, security,
XSS/injection, and a nightly **stress/load** test. See [`docs/testing.md`](docs/testing.md)
for the full map and configuration.

End-to-end tests live in [`e2e/`](e2e/) (Playwright). They cover the home page,
sign-in, admin login, and that the admin pages render without server errors.

```bash
npm run test:e2e            # starts the app and runs headless
npm run test:e2e:headed     # visible browser
BASE_URL=https://preview.interncrm.com npm run test:e2e   # against a deployed env

npm run test:stress         # load test (see docs/testing.md for thresholds/env)
```

CI runs the E2E suite on every PR ([`.github/workflows/e2e.yml`](.github/workflows/e2e.yml))
against an isolated MySQL service, so a regression fails the check before merge. A
scheduled workflow ([`.github/workflows/stress.yml`](.github/workflows/stress.yml)) runs
the stress test nightly and **emails the team on failure**.

## Deployment

CI/CD via GitHub Actions: the image is built on a GitHub-hosted runner, and the server's
self-hosted runner pulls it and swaps the container. Every merge to `main` goes to **both** the
shared preview and production; every PR that changes the app gets its own throwaway environment.

| Environment | URL | Trigger | Workflow |
|-------------|-----|---------|----------|
| Production | https://interncrm.com | push to `main` | [`deploy-prod.yml`](.github/workflows/deploy-prod.yml) |
| Preview | https://preview.interncrm.com | push to `main` | [`deploy-preview.yml`](.github/workflows/deploy-preview.yml) |
| Topic (per PR) | `https://pr<N>.interncrm.com` | every push to the PR | [`topic-preview.yml`](.github/workflows/topic-preview.yml) |

Each deploy pulls the image, applies the schema with `prisma db push`, swaps the container
and health-checks it. Prod and preview also run
every 6 hours as a safety net: they compare the live container's `/api/health` `sha`
against `origin/main` and only rebuild if the environment has actually drifted (e.g. a push
arrived while the runner was offline). Both can be dispatched manually against any
branch/tag/SHA.

> Production is moving to a **weekly release train** while preview keeps tracking `main`;
> see the header of `deploy-prod.yml` for the one-line switch.

## Project structure

```
src/app/        # App Router pages + /api routes (admin, mentor, portal, auth, onboarding)
src/components/ # UI primitives + forms
src/lib/        # auth + prisma client
src/services/   # email + cron
prisma/         # schema.prisma + seed
```

## License

Copyright © 2026 **Mehmet Erşahin**, the project's sole rights holder.

Licensed under the **GNU Affero General Public License v3.0 or later** (AGPL-3.0-or-later) —
see [LICENSE](LICENSE). You are free to use, study, modify, and self-host this software. If
you run a modified version as a network service, the AGPL requires you to make your modified
source available to its users.

### Trademarks

The AGPL covers the **code only**. The name "Internship CRM" / "InternCRM", the project's logo
and the `interncrm.com` domain are **not** licensed with it — forks and derivative services must use
their own name and branding, and may not imply endorsement by or affiliation with the rights
holder.

## Commercial licensing & hosting

The AGPL keeps the project open while ensuring improvements flow back to the community. Two
paths exist for organizations:

- **Hosted service** — use the maintained deployment at https://interncrm.com (support,
  updates, backups included) instead of running it yourself.
- **Commercial license** — if AGPL's source-sharing obligations don't fit your product (e.g.
  embedding in a closed-source offering), a separate commercial license is available. Because
  all rights are held by a single person, such a license can be granted directly.

For hosting, a commercial license, custom deployment, or support, contact
**21072026@ersah.in**. Strategy and rationale:
[docs/legal/licensing-strategy.md](docs/legal/licensing-strategy.md).

## Contributing

Work is planned on a GitHub Project board as Epics (#5–#11) and Stories (#12+). Branch per
issue (`feat/<issue>-slug`), open a PR, reference `Closes #N`. For AI-agent guidance see
[CLAUDE.md](CLAUDE.md).

Everyone taking part — contributors, mentors, mentees, admins — is expected to follow the
[Code of Conduct](CODE_OF_CONDUCT.md)
([Türkçe](docs/code-of-conduct.tr.md), [Deutsch](docs/code-of-conduct.de.md)).

**Contributor terms.** By opening a pull request you agree that your contribution is
licensed under AGPL-3.0-or-later; that the exclusive right to use it passes to the rights
holder (Mehmet Erşahin), who may also offer it under a separate commercial license (dual
licensing); and that you make no copyright, license, fee, or equity claim over the
application. You keep the right to show your own contributions in a personal portfolio. Full
wording: [CONTRIBUTING.md → Contributor terms (IP)](CONTRIBUTING.md#contributor-terms-ip).
