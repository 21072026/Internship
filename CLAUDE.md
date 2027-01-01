# CLAUDE.md

Guidance for AI agents (Claude Code) working in this repository. Read this first.

## What this project is

**Internship CRM** — a Next.js app for managing mentor ↔ mentee relationships through an
internship/hiring pipeline. It digitizes a workflow previously tracked in a spreadsheet:
mentors follow each mentee from first contact → internship → hired, logging interactions
along the way.

## Tech stack

- **Next.js 15** (App Router) + **React 19** + **TypeScript**
- **Prisma 5** ORM → **MySQL**
- **NextAuth 4** (Credentials provider, JWT sessions, bcrypt password hashing)
- **Tailwind CSS**, **lucide-react**, **react-hook-form**, **zod**
- **Nodemailer** (SMTP) + a DB job queue and leased scheduler (`src/lib/jobs/`, `docs/job-worker.md`) for reminders and sweeps
- Containerized (**Docker**); deployed to a **Caddy-fronted Docker host** (Oracle ARM,
  `interncrm.com`) by GitHub Actions through the box's **self-hosted runner** — the
  Plesk box was retired on 2026-09-06 (`docs/server-migration.md`)

## Commands

```bash
npm run dev          # local dev server (http://localhost:3000)
npm run build        # production build
npm run start        # serve production build
npm run lint         # next lint
npx prisma generate  # regenerate client (also runs on postinstall)
npx prisma db push   # sync schema to DB (this project uses db push, NOT migrations)
npx prisma db seed   # create first ADMIN (see seed env vars below)

npm run test:e2e         # full Playwright suite (starts the app itself)
npm run test:e2e:smoke   # critical-path subset only (tests tagged @smoke)
npm run test:e2e:headed  # full suite, with a visible browser

npm run test:stress      # weekly flat GET hammer     (BASE_URL=… ; Node, no deps)
npm run test:load        # nightly k6 ramp            (BASE_URL=… ; needs the k6 binary)
```

**E2E tests** (Playwright) live in `e2e/`. The PR quality gate
(`.github/workflows/e2e.yml`, isolated MySQL service) runs **only the `@smoke` subset**;
the full suite is the scheduled safety net (see below). `Playwright smoke` is a **required**
check, enforced by branch protection on `main` together with `Forbidden terms (PR)`, so
`gh pr merge --auto` waits for both. (Protection was unenforceable while the repo was private,
2026-10-08..14 — public again since 2026-10-14, #2949.) The workflow has **no `paths-ignore`**
(#2719): a path-filtered workflow reports nothing and left every docs-only PR `BLOCKED`
forever. Instead the first step of its `build` job reads the PR's
file list and the smoke job is *skipped* — which branch protection counts as passing — only
when every path is `docs/**`, `releases/unreleased/**`, `*.md` or a root `.HANDOFF-*`; any
other path (a rename counts by both names) runs it, and a failed detection runs it too.
Don't reintroduce a `paths:`/`paths-ignore:` filter on a workflow that carries a required check. The gate runs as **parallel jobs**: Playwright `--shard` 1/2, 2/2 over the `@smoke` set plus
the a11y baseline scan as a fifth job, each on its own runner with its own MySQL (so `workers: 1`
stays — specs were never written to share one DB concurrently). They do not build: one
`Build app for E2E` job runs `next build` once and hands `.next` over as an artifact named after
the commit, which each job checks before `next start` (#3509). The required `Playwright smoke`
check is a small aggregator job over them; never rename it or make the matrix job carry that
name. The smoke job installs Chromium **without** `--with-deps` (that only added fonts, ~4 min
of apt per run). The **smoke set** is the tests
tagged `@smoke` (`test('…', { tag: '@smoke' }, …)`) — boot, auth/SSO, landing i18n, invite,
signup, pipeline, free-core regression, health, plus the **security guards** (authz matrix,
role scoping, tenant isolation, session revocation, API-key/upload/mail enforcement) and the
browserless `*.unit.spec.ts` checks, which cost ~nothing. Feature specs do **not** get the tag:
the scheduled full suite covers them. It had drifted to 213 tests and was pruned to ~107 in
#2811 — when you add a spec for a *critical* flow or a security boundary, tag it `@smoke`;
anything else stays untagged. **On a PR the gate runs only a CORE subset of @smoke** (`E2E_SCOPE` in `e2e.yml`: smoke/auth/health/authz-matrix/role-scoping/invite/pipeline/free-core-regression/web-vitals-budget + every `*.unit.spec.ts`, 2026-11-13) — 25 browser tests instead of ~384; push to `main` and dispatches still run all of @smoke. Repo variable `E2E_SMOKE_SCOPE=full` restores the whole set on PRs without a code change. **Next to it the PR runs the specs its own diff touches** (#4312, `scripts/affected-specs.mjs`, a step of the smoke shards): the ≤ 80 files that name a changed `data-testid`, URL, module or removed copy, tagged `@smoke` or not; the required check waits for them. `node scripts/affected-specs.mjs --base origin/main` prints the list locally — run it before pushing a UI change. Locally `test:e2e`
boots the dev server; set `BASE_URL=https://preview.interncrm.com` to run against a
deployed env instead.
After switching branches, run `npx prisma generate` so the client matches the schema —
a stale client causes schema-drift 500s (the smoke test will catch these).
The **full suite** runs about every 5 hours while `main` moves: `.github/workflows/e2e-full.yml` is
offered a run by every finished CI run on `main` and by a 4×/day schedule, of which GitHub starts only
about half (#4617); `scripts/e2e-full-gate.mjs` decides
(4-way sharded, GitHub-hosted; one shared `Build app for E2E`
job like the PR gate, #3509). The gate skips a
firing when the commit already has a **green** run (#2374 — it used to accept the
last *completed* run of any conclusion, so one red run masked itself green 4× a day forever;
a red commit is now re-tested until it passes or a new commit lands), and the skip path says
in the job summary which green run it is deferring to; `workflow_dispatch` always runs.
A Turkish summary email (`scripts/e2e-report-email.mjs` → `ALERT_EMAIL_TO`) goes out
**only when the run is red** — the failing tests with error snippets. Set the repo variable
`E2E_REPORT_MODE=always` to restore the "✅ N/N test geçti" green heartbeat.

**Load tests (k6)** live in `k6/` and are the *non-functional* net: the app can be
correct and still be too slow. `k6/nightly-load.js` runs **nightly at 23:40 UTC**
(`.github/workflows/k6-load.yml`) against the deployed target (`STRESS_TARGET_URL`,
default prod) — a 6m00s VU ramp to a peak of 20, **anonymous GET only**, with
per-endpoint latency budgets declared in `options.thresholds` (each carrying its
reasoning as a comment). A Turkish breach email (`scripts/k6-report-email.mjs`) goes
out **only when a threshold fails**; green is silent. Deliberately **no drift gate** —
unlike e2e-full, a load test measures the *environment*, which degrades without any
commit changing. The older `scripts/stress-test.mjs` (weekly, flat concurrency) stays:
it is a different shape of test, not a predecessor. Full details, including **how to
add a new k6 scenario**, in [`docs/testing.md`](docs/testing.md).

## Architecture

```mermaid
flowchart LR
  subgraph Client
    UI[Next.js App Router pages]
  end
  subgraph Server[Next.js server]
    API[API routes /api/*]
    AUTH[NextAuth + JWT]
    MAIL[emailService + job queue]
  end
  DB[(MySQL via Prisma)]
  UI --> API --> DB
  AUTH --- API
  MAIL --> DB
```

### Roles & landing pages
- `ADMIN` → `/admin` (invite users, browse candidates, assign mentorships, companies)
- `MENTOR` → `/mentor` (own mentees, interaction logs)
- `MENTEE` → `/portal` (own profile, assigned mentor/company)

### Data model (Prisma) — key models
- **User** (`role`: ADMIN | MENTOR | MENTEE) — profile fields, `skills` (JSON); `email` is unique
  per *world*, not globally (one row per product a person is in — `docs/worlds.md`)
- **MentorshipRelation** (mentor ↔ mentee, optional company) — `status` (ACTIVE|COMPLETED)
  and `pipelineStatus` (granular stage, see below)
- **InteractionLog** (Meeting | Feedback | Email) per relation
- **Company** + **CompanyNeed**
- **InvitationToken** (email-based registration, 7-day expiry)

### Pipeline status (the core domain concept)
`MentorshipRelation.pipelineStatus` mirrors the original spreadsheet's status column.
Stages (enum `PipelineStatus`, `prisma/schema.prisma` is the source of truth):
`APPLICATION_100` → `APPROVAL_PENDING_220` → `INTERVIEW_PENDING_250` →
`INTRODUCTION_PENDING_270` → `INTERNSHIP_STARTING_300` → `INTERNSHIP_IN_PROGRESS_450` →
`INTERNSHIP_COMPLETED_490` → `JOB_SEEKING_500` → `HIREABLE_600` → `HIRED_660` →
`EMPLOYED_700` (plus the off-path `INTERNSHIP_DROPPED_460` and
`INTERNSHIP_FOUND_ELSEWHERE_800`). Default `APPLICATION_100`. The Turkish names are the
*labels* (`src/lib/pipeline.ts`), not the keys — this list used to give the labels as keys,
which type-checks nowhere and fails only at runtime.

## Directory map

```
src/
  app/
    api/            # route handlers (auth, register, invite, mentorship, interactions, ...)
    admin/  mentor/  portal/  auth/  onboarding/   # role-scoped pages
    layout.tsx  page.tsx        # app icons live in public/ (icon.svg + per-vertical variants)
  components/ui/    # Button, Card, Input, Select, Badge, ...
  components/forms/ # OnboardingForm, ...
  lib/              # auth.ts (NextAuth config), prisma.ts (client singleton)
  services/         # emailService.ts (the mail door) re-exporting email/*.ts (send, mails, sweeps by subject)
prisma/
  schema.prisma     # source of truth for the DB
  seed.mjs          # first-admin seeder
.github/workflows/deploy-prod.yml     # hosted build → ghcr.io → self-hosted runner swaps prod (auto on main)
.github/workflows/deploy-preview.yml  # same shape for preview.interncrm.com
.github/workflows/topic-preview.yml   # per-PR topic env at pr<N>.interncrm.com
```

## Environment variables

See `.env.example`. Required: `DATABASE_URL` (MySQL), `NEXTAUTH_URL`, `NEXTAUTH_SECRET`.
SMTP_* for email. Seeder: `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` / `SEED_ADMIN_NAME`.

## Deployment

All three environments follow the same shape: the image is **built on a GitHub-hosted
runner** (`build-image.yml`, pushed to `ghcr.io/21072026/internship`), and the
server's **self-hosted runner** only pulls it, runs `prisma db push --accept-data-loss`
+ the idempotent backfills, swaps its container and health-checks it. **Nothing
compiles on the server** — keep it that way (the repo is public, so hosted runners,
`ubuntu-latest` and the arm64 ones alike, are free and unmetered; it was private and metered
2026-10-08..14, public again since 2026-10-14, #2949). Between 2026-06 and 2026-07-29 the
builds ran on the box as a quota workaround (#636), and it compiled on every PR push.

| Env | Container | Port | URL | Image tag | Trigger |
|-----|-----------|------|-----|-----------|---------|
| Production | `internship-crm` (+ `-2` at `REPLICAS=2`) | 3200 (+3210) | https://interncrm.com | `prod-<sha>` | push to `main` (+6h drift check, manual) |
| Preview | `internship-crm-preview` (+ `-2`) | 3201 (+3211) | https://preview.interncrm.com | `preview-<sha>` | push to `main` (+6h drift check, manual) |
| Topic (per PR) | `internship-crm-pr<N>` | 3400–3499 | `https://pr<N>.interncrm.com` | `topic-pr<N>` | every push to the PR |

Production and Preview each **additionally serve the MARKETING vertical on a
second hostname from the same container** — the marketing hosts (`MARKETING_HOSTS`):
prod's on :3200, preview's on :3201 (#2540). That host is not only a landing: it is the
door of the marketing *product* — the URL a person signs in on decides which of their
accounts they get (`docs/worlds.md`, #2590). They are hand-written Caddy site files with
automatic TLS; `infra/README.md` § The marketing hosts is the runbook. The retired
marketing names redirect there, and their apex now serves **mail only**.

- **Replicas (#1701):** every environment is **one container today** —
  `REPLICAS` defaults to `1` in `infra/deploy-prod.sh` and at that value the
  deploy is byte-for-byte what it always was, with no reverse-proxy call at all.
  `REPLICAS=2` adds `${CONTAINER}-2` on `PORT+10`, puts both behind one proxy
  pool (`infra/server/replica-route.sh`) and rolls the deploy through them **one
  at a time** — drain, swap, health-assert, return to the pool, then the next;
  a failed check aborts before the second replica is touched. Replica 1 keeps
  the historical name and port on purpose (the env capture, `--rollback`,
  `FORWARD_ONLY` and the drift gate all address it that way). **No sticky
  sessions ever** — the session is a JWT and SSE reconnects itself, so `ip_hash`
  would only strand sessions on a drained replica. Two replicas need
  `RATE_LIMIT_REDIS_URL` set, and they remove the **process** SPOF only: one
  box, one MySQL. Turning it on is gated on the drill in
  `docs/disaster-recovery.md` § The multi-replica drill, which has **not been
  run** yet. Topic environments stay single-container.

- `deploy-prod.yml` / `deploy-preview.yml` — **both follow `main` automatically**. Every merge
  lands on preview and prod. Three jobs: **gate** (self-hosted; resolves the target sha and
  reads the live container's `/api/health` `sha`) → **build** (one hosted arm64 job) → **deploy**
  (self-hosted). Keep it at **one hosted job before the swap** (#4403): every further one waits in the
  20-job queue again. What the server does not need runs afterwards, in `post-deploy.yml`: the
  amd64 half of the public image and closing the deploy alert. The *drift gate* skips the build when the live sha already matches
  `origin/main`, so the 6-hourly scheduled run is a no-op unless a push was missed (the
  runner can be offline — see `runner-watchdog.yml`). A manual `workflow_dispatch` always
  deploys, and takes any branch/tag/SHA. Prod additionally runs with `FORWARD_ONLY=1` so it
  can never regress to an older commit (`FORCE=1` for a deliberate rollback).
- **Production goes first on the one self-hosted runner**: every other self-hosted job carries
  `concurrency: { group: server-runner-secondary, queue: max }`, so a prod swap waits for one job at
  most (`infra/README.md` § The self-hosted runner; `scripts/test/runner-priority.test.mjs` guards it).
- Everything after the gate is pinned to the **one sha the gate resolved**, so the image,
  its baked `GIT_SHA` and the deployed checkout can't disagree. Prod builds with
  `NEXT_PUBLIC_APP_ENV=production`; preview and topic envs use `preview` (green accent +
  "preview" badge, `src/lib/appEnv.ts`).
- **Planned:** prod moves to a weekly release train while preview keeps tracking `main`.
  The switch is documented in the header of `deploy-prod.yml` (drop `push:`, uncomment the
  weekly `schedule:`).
- `topic-preview.yml` — per-PR isolated environment, torn down when the PR closes (#583).
  **A PR that changes nothing in the image gets none** (only docs, `*.md`, `e2e/`, `scripts/test/`,
  `k6/`, `apps/`, `.claude/`, `.github/`: the `paths:` filter in the workflow; this check is not required, so
  the filter cannot block a PR), and topic images are built for arm64 only.
  **Fork PRs get none** (their `GITHUB_TOKEN` can't push to ghcr, and unreviewed fork code
  shouldn't run on the production host). A run whose PR **became conflicted while it was
  building** (another PR landed on `main`) skips the server deploy — the deploy's first step asks
  GitHub once the image is built, fails open, and the PR comment says why; the push that
  resolves the conflict deploys again.
- The Plesk-era `deploy.yml` ("Deploy to Plesk Server": hosted build + SSH into the old box)
  was **removed on 2026-09-15** — dead since 2026-07-17, superseded by the three workflows
  above, and its SSH target no longer exists. Don't reintroduce a GitHub→SSH deploy; the
  self-hosted runner is the deploy path.
- **Hosted jobs are limited to 20 at a time for the whole organization** (GitHub Free), and one PR
  push costs roughly 50 runner minutes, so CI time is a queue shared by every open PR. Push finished
  work, not intermediate steps; do not merge `main` into a branch that has no conflict; do not cancel
  and restart a waiting run. In a workflow, every extra job waits in that queue again: a step in an
  existing job is cheaper than a job of its own.
- `infra/autodeploy.sh` is a break-glass poller that **builds on the server** — don't put it
  on a cron (see `infra/README.md`).
- Each **topic env has its own database** (`internship_pr<N>`, #1185), created on first
  deploy, seeded with the synthetic demo set (`admin.demo@demo.example.com` / `DemoPass123!`)
  and dropped when the PR closes — so a `db push` on a PR affects nobody else, and no real
  preview data is reachable from a topic environment. The **shared preview env** at
  `preview.interncrm.com` still has its own single DB; `db push` there is global.

## Conventions & gotchas for agents

- **One search rule** ([`docs/search.md`](docs/search.md)): what a typed text matches is `src/lib/searchText.ts` —
  `matchesSearch()` for loaded rows, `searchWhere()` for a Prisma `where`. Never a bare
  `{ contains: q }` or `toLowerCase().includes(q)` for a search box: the column collation does not
  read ı as i or ß as ss.
- **A list keeps its state in the address** ([`docs/lists.md`](docs/lists.md)): filters, order and page
  of a list page come from `useListState()` (`src/lib/useListState.ts`), not from `useState`, so Back,
  a reload and a shared link return to the same rows. A value read from it is checked
  (`knownValue()`); a filter change goes to page 1 by itself.
- **Schema first**: change `prisma/schema.prisma`, run `prisma format && prisma validate &&
  prisma generate`. This project uses **`db push`**, there is **no `migrations/` folder** — do
  not author SQL migrations. Expand/contract, rollback, a half-applied push and the
  dangerous-change list: [`docs/migrations.md`](docs/migrations.md).
- **"Additive" is not the same as "appliable"** (#2298): `db push` outright *refuses* — not
  warns, and `--accept-data-loss` does not cover it — a new **required** column whose default
  is client-side (`@default(cuid()/uuid()/nanoid())`) or absent, and any `@id`/`@@id` change,
  on a table that already has rows; the step is perfectly legal against the empty database of
  a topic env, which is why #2249 was green everywhere and then stalled every prod and preview
  deploy for 13 commits. `npm run check:schema-push` (in CI) diffs the schema against the
  merge-base with `origin/main` and names the offending model + field; the fix is expand →
  backfill → contract (`prisma/push-company-interest-expand.mjs` is the worked example), not an
  `EXEMPT` entry in the guard. `npm run check:schema-sql` (CI, #1515) writes the SQL the change will run
  into the job summary and is red when it destroys data, until the PR carries `migration:dangerous`.
- **Do not run `db push` against the shared preview/prod DB** without explicit confirmation;
  CI handles DB sync on deploy.
- **Never commit secrets.** Real values live only in server-side env / GitHub secrets.
- **Tenant names never enter this repo.** No customer or operator names, domains, logos or
  internals (their systems, field names, code paths, prices, contract terms, decisions taken
  with them, findings about their security) in code, docs, tests, fixtures, commit messages,
  branch names, release fragments or PR/issue text. The code stays generic; what is specific
  to one tenant is **data** (org settings, branding, registered integration sources) or lives
  in the maintainer's private repository, never here. The forbidden-terms guard (#2919,
  `scripts/check-forbidden-terms.mjs`; its terms come only from the `FORBIDDEN_TERMS` secret,
  and without that secret it passes with a notice) enforces it in CI. Tests use synthetic brands such as "Acme Sales" and example hosts (`*.example`,
  `*.test`); the marketing product's real hostnames live only in `MARKETING_HOSTS` and the env
  files. Write "the MARKETING tenant", "a customer", "an upstream source system", "the
  operator", "the marketing hosts (`MARKETING_HOSTS`)" — and check your diff, commit message
  and PR text before you push.
- **Develop on synthetic data only** ([docs/DATA_ACCESS_POLICY.md](docs/DATA_ACCESS_POLICY.md)):
  local DB + `npx prisma db seed` + `npm run seed:demo` (rich fake data set). Contributors
  never browse real/preview PII; the demo seeder refuses non-local `DATABASE_URL`s.
- **Branch + PR per change.** Branch names: `feat/<issue>-slug`, `fix/<issue>-slug`,
  `docs/...`. Reference issues with `Closes #N`. Merging to `main` deploys to production.
- **Ship it yourself (standing instruction from the maintainer, 2026-07):** for every change,
  open a PR, self-review the diff, and **merge it once CI is green** (enable auto-merge if
  your session may end before checks finish — `gh pr merge --auto` waits for the required
  checks, see the E2E note under Commands). Don't leave green PRs waiting for a human.
  Track multi-step work with a visible task list as you go.
  **Always open the PR, without being asked** (restated 2026-08-06): the PR is how the
  maintainer *tests* the change — every PR gets its own environment at
  `https://pr<N>.<domain>` (`topic-preview.yml`). Pushing the branch alone gives them
  nothing to click. Open it as soon as the work is committed, even mid-review, and post the
  preview URL. If an issue for the work does not exist yet, file one and reference it
  (`Closes #N`) so the branch, the PR and the issue all point at each other.
- **End-of-session retrospective (standing instruction, 2026-07; one file per session since
  2026-10-06, #2804):** before wrapping up a session, add a short dated file
  `docs/agent-experience/YYYY-MM-DD-<slug>.md` with the concrete, reusable lessons you learned
  (environment quirks, tooling limits, process gotchas). **Never append to
  `docs/agent-experience.md`** — that file is the frozen archive up to 2026-10-06: every PR
  appended to its end, so two open PRs always conflicted there, and GitHub reports a conflicted
  PR as un-mergeable and runs **no CI on it at all** (it ignores the `merge=union` in
  `.gitattributes`, which only helps local merges). Read the newest files in the folder and the
  archive at the start of a session too — they capture fast-changing tactical tips that
  complement these durable rules. Format in `docs/agent-experience/README.md`.
- **Supply-chain evidence** (#2059) — three artefacts and two gates, all cheap and offline:
  `npm run check:licenses` reads `package-lock.json` (no install, no network) and regenerates
  [`docs/legal/third-party-licenses.md`](docs/legal/third-party-licenses.md) with `-- --write`.
  It fails on a licence that blocks **either** AGPL distribution **or** the commercial grant —
  those are different questions, and a GPL-3.0/AGPL-3.0 dependency passes the first and kills
  the second. An unclassified SPDX id fails rather than passing; resolving one by hand means an
  `ALLOWLIST` entry in `scripts/license-policy.mjs` **with a written reason**, which is rendered
  verbatim into the inventory. Drift is keyed on licence *facts*, not versions, so a patch bump
  never reddens a Dependabot PR. `npm run check:audit` is the `npm audit` gate: it no longer
  blocks on `critical` only but implements the ladder written in
  [`docs/trust/vulnerability-management.md`](docs/trust/vulnerability-management.md) — and it
  **parses the open-findings table of `docs/security-exceptions.md`**, so renaming that heading
  or restructuring the table breaks the gate (it fails closed, loudly). The SBOM
  (`npm run gen:sbom` → gitignored `public/sbom.cdx.json`, served at `/sbom.cdx.json`) is
  generated on the runner in `build-image.yml`; it reuses the `RELEASE_STAMPS` plumbing for the
  version and takes the commit as `--commit`, with `--require-stamps` refusing to write an SBOM
  that cannot name its commit. Both policy engines are unit-tested offline —
  `npm run test:supply-chain` (`scripts/test/supply-chain.test.mjs`, in CI): a classifier that
  wrongly answers "permissive", or a gate that reads an unreachable feed as clean, still exits 0,
  so nothing but a direct assertion catches it. Change the ladder or the SPDX table and update
  that file in the same commit.
- **Security work** starts from [`docs/security-audit-playbook.md`](docs/security-audit-playbook.md):
  how to stand up a local DB in this container (no Docker daemon — apt MariaDB), the Playwright
  `executablePath` workaround, the role × endpoint matrix method, **which areas already tested
  clean** (don't re-litigate them; breaking one is a regression), and what was never examined.
  Root tracking issue for the 2026-07 audit: **#951**.
- **Multi-tenancy** (`docs/tenant-isolation.md`, #543): a model that holds tenant data needs
  an `orgId` column **and** an entry in `TENANT_MODELS` (`src/lib/orgContext.ts`) — the Prisma
  middleware ignores unregistered models in silence, so a row with an `orgId` that nobody
  registered only *looks* scoped. `npm run check:tenant-models` (in CI, #1560) compares the
  schema against the registry in both directions and fails on either kind of drift; a
  deliberate exception goes in the script's `EXEMPT` map with its reason, never in a comment
  somewhere else. **Green means clean since #1559:** every model with an `orgId` is now
  registered and the `PENDING_REGISTRATION` ratchet is empty (`EXPECTED_PENDING = 0`). The
  ratchet stays for the next model that must wait for its own reviewed change; its length is
  pinned by that literal, so adding a name means moving the number in the same diff, and
  registering one means deleting the entry (a stale entry fails the check). Registering a
  model changes **writes** too — the middleware fills `orgId` in from the bound context —
  so walk every create path, and remember that sessionless ones (register, invite
  acceptance, the public company-inquiry form, crons, deploy backfills) bind no context at
  all and must keep passing their own `orgId`.
- **The texts are one file per area and locale**: `src/i18n/messages/{en,tr,de}/<area>.ts`, merged by the
  `index.ts` beside them; `src/i18n/dictionaries.ts` stays the only import path (`getDictionary()`). Find a
  namespace with `grep -rn "^  <ns>: {" src/i18n/messages/`; a new one goes into the same, best-fitting area
  of every locale. `scripts/test/dictionary-structure.test.mjs` fails on a namespace in two areas or an area
  file no index merges. Imports inside `messages/` keep their `.ts` extension (plain Node loads them).
- **Landing page copy** lives in the `landing:` block of `src/i18n/messages/<locale>/landing.ts`
  (EN/TR/DE — key parity is enforced by `npm run check:i18n` and CI). Several e2e specs
  assert exact landing strings (e.g. "Companies that want experience", "Everything you need",
  "Pipeline tracking", TR "ve arada duran mentorlar." in `e2e/landing-i18n.spec.ts`) — keep them or
  update the specs in the same PR. Keep the marketing claims in sync with shipped features
  (check `CHANGELOG.md` / `src/lib/releaseNotes.ts` when features land).
  `check:i18n` also **pins the MARKETING leak count** (#2558): per locale, how many
  overlay-resolved MARKETING strings still say mentor/mentee/internship, in `EXPECTED_LEAKS`
  (`scripts/check-i18n.ts`). A new un-overlaid internship word is fixed with a MARKETING entry
  in `src/i18n/verticalOverlays.ts` (or an argued `LEAK_EXEMPT` namespace MARKETING cannot
  render), and removing leaks means lowering the literal in the same diff — the check fails
  both ways. `npm run check:i18n -- --leaks[=locale]` lists the offending keys. E-mail copy
  goes through `emailDictionary(locale, orgId)` (`src/i18n/emailDictionary.ts`), never a bare
  `getDictionary()`, so the recipient org's vertical reaches the mail.
- **The locale list is written once** (`src/i18n/config.ts`; [`docs/i18n.md`](docs/i18n.md), #2082):
  read `locales` / `Locale` / `isLocale()` from there, never spell out `['en', 'tr', 'de']` or
  `'en' | 'tr' | 'de'` — a hand copy (a `z.enum` on a route above all) silently refuses the next
  language. `npm run check:locale-list` (CI) fails on a new copy; the older ones are pinned in
  `scripts/locale-list-baseline.json` (only shrinks, `-- --shrink`). Translators work through
  `npm run i18n:export` / `i18n:import` (a new locale: `--create`), never in `messages/`.
- **The browser gets the dictionary per segment** (#2987): the root layout ships only
  `SHELL_NAMESPACES`; every top-level directory of `src/app` (route groups too) mounts
  `<I18nScope scope="<dir>">` (`src/i18n/scope.tsx`) around its WHOLE layout, and the root page
  mounts `scope="home"`. Which namespaces each scope gets is `src/i18n/scopes.generated.ts`,
  written by `scripts/i18n-scopes.mjs` (an over-inclusive scan of the client module graph for
  `.ns` / `'ns…'`) on `npm install` (postinstall), `npm run dev` and `npm run build` — it is
  **gitignored, never committed**, so parallel PRs cannot conflict on it or leave it stale.
  `npm run check:i18n-scopes` (CI) fails on an unmounted scope. A new
  top-level directory therefore needs a layout with its `<I18nScope>`. `admin` is split one level deeper (#3599, `NESTED` in the script): `scope="admin"` is only its chrome (layout/error/loading), every `src/app/admin/<section>/layout.tsx` mounts `scope="admin/<section>"` and the dashboard page mounts `admin/index` — so a new admin section needs that layout too (the check names it). `auth` is split the same way (#4069): every `src/app/auth/<page>/layout.tsx` mounts `scope="auth/<page>"` — the shared scope had put `notifications` (32 KB) on /auth/signin, and on a production build the dictionary JSON was ~35 % of that page's server time. A section whose record page is much heavier than its list is split once more (#4470, `SPLIT_SECTIONS`): the section layout carries the list's part and each sub-directory with a page mounts `scope="<area>/<section>/<dir>"` for the rest. `mentor`, `portal` (#4116), `sales` and `affiliate` (#4445) follow the same rule: every `src/app/<area>/<section>/layout.tsx` mounts `scope="<area>/<section>"` and the dashboard page mounts `<area>/index` (the dashboards had carried 265 / 212 KB of dictionary). A file whose namespace-looking strings are something else (nav keys, permission names) may say `// i18n-scopes: no-dictionary`; the scan refuses that line on a file that reads the dictionary. Never trim by path in the
  root layout — it survives client navigations, so a trimmed root dict outlives its page. Server
  components are unaffected (`getServerDictionary()` is still the whole dictionary). A bare quoted `'ns'` does not count as a use (only `t.ns` and `'ns.key'` do, #4116): capabilities, e-mail groups and route keys share namespace names. The bell's sentences come from the server (`/api/notifications?view=bell&display=1`, #4116) so the
  shell does not carry `notifications`; `{placeholder}` substitution is `src/lib/interpolate.ts`, not
  `notificationText.ts`, whose import pulls the event templates in. A namespace
  picked dynamically (`t[name]`) is invisible to the scan: write `t.ns` or `'ns.key'`.
- **Dark mode** is class-based (`html.dark`) with flat utility overrides in
  `src/app/globals.css`: `bg-*-50` boxes are retinted dark while `bg-*-100` chips stay
  light. Mid-tone text (`text-*-600/700`) sitting on a tinted `*-50` box goes dark-on-dark —
  add a compound override like the existing blue rules (`html.dark .bg-blue-50.text-blue-700
  { … }`); elements that must stay light in dark mode pin colors with `dark:!` utilities.
  Verify with the `dark-mode`/`landing-cta-dark` e2e specs or a computed-style check.
  `npm run check:dark-mode` (CI, #1614) fails on a `className` that paints a light background the
  retint layer does not cover (`bg-slate-50`, `bg-teal-50`, `bg-white/90`, `hover:bg-gray-300` …)
  with no `dark:` background on the same element. It reads the covered list from `globals.css`
  itself; a flat `html.dark .bg-…` rule there outranks every `dark:bg-…` written on an element, so
  before adding one, check the elements that already pair that utility with their own dark colour.
- **Claude Code web containers:** run `npm install` first (deps aren't preinstalled). If
  Playwright's pinned browser build is missing under `/opt/pw-browsers`, symlink the
  installed build into the expected version directory instead of `playwright install` (or
  pass its path as `executablePath`). A missing database is **not** by itself a reason to
  skip a browser check: `next dev` starts with a dummy `DATABASE_URL`, and any page that
  does not touch Prisma still renders — `/release-notes` and `/features` do (the landing
  page `/` does not; it reads public stats). That is enough to capture release media
  (#2233) or verify a static public page for real, rather than assuming you cannot.
- **Work is tracked on a GitHub Project board** (Epics #5–#11, stories #12+). Move the issue
  to the matching column as you work.
- Co-author trailer on commits: `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.
- **Licensing & IP**: the project is `AGPL-3.0-or-later` with **dual licensing**, and the
  **sole rights holder is Mehmet Erşahin (a natural person — not a company)**. Don't name a
  company as the IP owner in docs or license texts; the invoicing entity is a *separate*,
  still-open question (`docs/legal/legal-tax-framework.md`). Contributor terms live in
  `CONTRIBUTING.md` (§ Contributor terms (IP)) and are confirmed via the PR template;
  rationale in [`docs/legal/licensing-strategy.md`](docs/legal/licensing-strategy.md).
- **E-mail newsletter** (`/admin/newsletters`, #1469): scheduled career content, separate
  from announcements — own audience (`MENTEE`/`MENTOR`/`BOTH`), own archive, own opt-out
  category, one `NewsletterSend` row per recipient, and a **sent issue is immutable and
  undeletable**. Curated issues live in `src/lib/newsletterContent.ts` (EN/TR/DE, house
  style documented there). Full design in [`docs/newsletter.md`](docs/newsletter.md) — read
  it before extending: `lib/newsletter.ts` is client-safe on purpose (the HMAC token and
  URL builders live in `lib/newsletterTokens.ts`), and its schedules are queued jobs
  (`src/jobs/platform.ts`) that import it — `emailService` never imports it back.
- **Staying signed in** (`docs/remember-me.md`, #1495): the session JWT is 12h and stays that
  way; "keep me signed in" is a separate rotating, hashed, revocable per-device token that
  silently mints a new session. Two rules to keep in mind when touching auth: anything that
  revokes sessions (sets `sessionsValidFrom`) **must** also call `revokeAllTrustedDevices()`,
  or the browser signs itself straight back in; and any new sign-out control must go through
  `signOutEverywhere()` rather than NextAuth's `signOut()`.
- **Magic-link sign-in** ([`docs/magic-link.md`](docs/magic-link.md), #1959): "Email me a
  sign-in link" is a **password-equivalent door** — same silent refusals as the password
  (inactive, unverified, pending, SSO-enforced), same host check, and the **same second
  factor**: the credentials provider's TOTP/recovery step lives in `requireSecondFactor()`
  (`src/lib/auth.ts`) and the `magic` provider calls it *before* the link is spent — the
  first visit answers `2FA_REQUIRED` without spending it. Only `sha256(token)` is stored
  (`LoginLinkToken`, user-keyed, no `orgId`); the admission is one conditional `updateMany`
  (`spendLoginLink`), the request route answers the same 200 for every address and mails
  **after** the response (`after()`), and both limits apply: 5/15min per IP *and* per address.
  Never add a second TOTP implementation and never log the raw token.
- **The password policy is data, and one function judges it** ([`docs/password-policy.md`](docs/password-policy.md),
  #1544): `passwordMinLength` (clamped 8…128 on read, refused outside that range on write),
  `passwordRequireUpper/Lower/Digit/Symbol` and `breachedPasswordCheck` are settings read through
  the per-org chain; the rule check is pure and Unicode-aware in `src/lib/passwordPolicyRule.ts`
  and runs identically in the browser (`usePasswordPolicy()` + `<PasswordRules>` under every
  new-password field, fed by `GET /api/auth/password-policy`) and on the server. **Every path
  that accepts a new password calls `checkPassword(password, orgId)`** (`src/lib/password.ts`)
  after it knows the account's org — register, reset, account today — and answers a refusal as
  `400 { code: 'password_policy' | 'password_breached' }`; `passwordSchema` is only the shape.
  The HIBP lookup (`src/lib/breachedPassword.ts`) sends five hex characters of the SHA-1, matches
  the suffix locally, goes through the SSRF guard and **fails open** — never log the password or
  the hash. `HIBP_ALLOW_INSECURE_STUB=1` is the e2e stub's switch and is never set on a deployment.
- **2FA recovery codes** ([`docs/two-factor-recovery.md`](docs/two-factor-recovery.md), #1542):
  enabling 2FA mints **ten single-use codes**, returned by that one response and never
  again — only an HMAC of each is stored (`src/lib/recoveryCodes.ts`; the format rules,
  including what keeps a 6-digit code out of the recovery bucket, are dependency-free and
  unit-tested in `recoveryCodeFormat.ts`). Four things are load-bearing if you touch this:
  consumption is a **conditional** `updateMany` (`where: { id, usedAt: null }`), so two tabs
  cannot spend the same code; a failed recovery attempt is charged to **both** the `totp`
  bucket (no brute-force *around* the 5/15min limit) and its own `recovery` lockout stage
  (so the second door does not *inherit* the first one's allowance); a recovery sign-in must
  leave `lastTotpStep` alone (it is the TOTP replay floor, #865); and no endpoint may return
  a code after enrolment — `GET /api/account/2fa` answers with counts. Admin-side 2FA reset
  is a separate task (#1543).
- **The 2FA policy is one vocabulary and one gate** ([`docs/two-factor-policy.md`](docs/two-factor-policy.md),
  #1644): `require2fa` is `off` | `admins` | `admins_mentors` | `all` (every role, COMPANY and
  SOURCE included), per org through the settings chain. Which mode covers which role, what
  "stricter" means and how many people a switch would hold live in the pure
  `src/lib/twoFactorPolicyRule.ts`; `is2faRequiredFor(role, orgId)` is the server half. **Every
  authenticated role shell** carries the same server-side gate (skip under impersonation,
  `redirect('/security-setup')`) — a new shell without it makes `all` a false claim. The
  coverage report `GET /api/admin/2fa-coverage` counts **active** accounts only, takes the org
  from the session, and the settings form confirms any stricter switch with the number it locks out.
- **Security notices have one sender** ([`docs/security-notices.md`](docs/security-notices.md),
  #1717): a sign-in from a browser the account has not used before, a replayed remember-me
  cookie, a password or e-mail change, 2FA on/off, recovery codes replaced and "sign out of all
  devices" all go through `sendSecurityNotice()` / `observeSignInDevice()` in
  `src/lib/securityNotices.ts` — in-app via `notifyEvent(..., { channels: ['inApp'] })` and the
  mail inline under `category: 'security'`, which is the **essential** `account_security` group
  (no preference, quiet hour or unsubscribe can silence it; the unit test pins every kind to
  that group). The new-device rule is pure in `src/lib/signInDeviceRule.ts`: a device is
  `sha256(userAgent)`, a notice is due only when the sign-in **created** the `SignInDevice` row
  and the account already had one — the first browser is the baseline, so rollout mails nobody.
  A notice never carries a token, hash, code, raw user-agent or geolocation; an admin-side
  notice passes no `request` (the browser/IP would be the admin's). The mail is sent inline,
  not through the router's e-mail channel: that channel renders the event's template, and a
  notice needs the device, the local time and the "not you?" block.
- **The router's channels are adapters** (#1711, `src/lib/notifications/adapters/`): one
  `ChannelAdapter` port, one entry per channel in `adapters/index.ts` — the router decides
  (preferences, then the ledger claim, `ledger.ts`) and the adapter only delivers. A new
  channel is an adapter plus one registry line, never a router edit. The e-mail adapter only
  enqueues the keyed `notification.email` job; its consumer is `emailJob.ts` (#1719).
  `npm run check:notify` (CI) fails on a raw `sendEmail(` / `sendPushToUser(` /
  `prisma.notification.create` outside `src/lib/notifications/`; the sites not moved yet are pinned
  in `scripts/notify-baseline.json` (only shrinks, `-- --shrink`), and the ones that stay by
  decision (newsletter dispatch, security notices, operator alerts, admin test mails) sit in its
  `allowed` block with their reason.
  A site moves behind the router **without changing its copy** by passing the mail it already
  builds: `notifyEvent(…, { email: { subject, html, category } })` — sealed in the job payload
  (`src/lib/notifications/sealedEmail.ts`), sent as-is by `emailJob.ts`; then `-- --shrink`.
- **Channel matrix and quiet hours are router rules** ([`docs/notification-channels.md`](docs/notification-channels.md),
  #1714): `notificationPrefs.channels` (sparse per-category `inApp`/`email`/`push` overrides) and
  `notificationPrefs.quietHours` are read only through `src/lib/notificationChannelPrefs.ts` and
  enforced only in `channelAllowed()` / `notifyEvent()`. An off channel is recorded `SKIPPED
  channel_off` (never filtered out), only push can be added, and e-mail/push/chat inside a quiet
  window or an org blackout day are HELD as a keyed `notification.deferred` job that re-reads the
  preferences — never dropped. `account_security` ignores all of it. `PUT /api/profile` must keep
  carrying the two keys over (it replaces the column).
- **Pasif ilk temaslar** (`docs/dormant-first-contacts.md`, #1499/#1508): biri pipeline'ın
  ilk aşamasında takılı, kendisine yazılmış ve 14 gündür yanıt vermemişse "pasif" sayılır —
  mentor kuyruğundan ve hatırlatma e-postasından düşer, `dormantSince` damgalanır ve
  mentee'ye **en fazla iki** "hâlâ ilgileniyor musun?" maili gider (14. gün + 31 gün sonra).
  Kuralın tek kaynağı `src/lib/dormantFirstContact.ts`, tek yazarı `sweepDormantFirstContacts`.
  İki sınır tartışmaya kapalıdır: **üçüncü mail yok** (gönderen alan adının itibarı) ve
  **otomatik aşama değişikliği / kapatma yok**. Herhangi bir yaşam belirtisi (mentee mesajı,
  yanıtsız soru, bekleyen toplantı, aşama ilerlemesi) damgayı ve sayaçları sıfırlar.
- **"Son temas" tek bir kuraldır** (`docs/last-contact.md`, #2275): mentor panosundaki
  *Yakın zamanda temas yok* rozeti, günlük durgunluk hatırlatması, haftalık özet, mentee
  kartları ve `/admin/candidates/[id]` "Sıradaki aksiyon" — hepsi
  `src/lib/lastContact.ts`'ten okur (kuralın kendisi bağımlılıksız `lastContactRule.ts`'te,
  birim testli). Temas = **en yenisi**: `InteractionLog` kaydı, mentorluk başlığındaki
  **birebir (DIRECT)** mesaj (her iki yönde) ve **mentee'nin kendi yazdığı grup mesajı**.
  Başkasının grup mesajı bilinçli olarak temas **değildir** — grup sohbeti bir yayındır,
  mentorun tek satırı dokuz mentee ile temas sayılsa listeyi hepsi için birden susturur.
  Etkileşim **sayaçları** ("Toplam Etkileşim", `/mentor/interactions`) hâlâ yalnızca
  `InteractionLog` satırlarını sayar: orası bir kayıt defteri, değişen şey tazelik.
- **Beceri listeleri tek kuraldan geçer** ([`docs/skills-input.md`](docs/skills-input.md),
  #2314): bölme, tekilleştirme ve iki limit (**40 beceri × 60 karakter**; iş talepleri
  `REQUISITION_SKILL_LIMITS` ile 50 × 100) yalnızca `src/lib/skills.ts`'te yaşar ve her
  yazma yolu oradan okur. Beceri girilen **her** alan paylaşılan `SkillsField` chip
  editörünü kullanır: yapıştırmayı `onPaste` ile **panodan** okur, çünkü tek satırlık bir
  `<input>`'a yapıştırılan çok satırlı liste satır sonlarını tarayıcıda kaybeder — CV'den
  kopyalanan bir liste böyle tek bir 300 karakterlik "beceri" olarak kaydolmuştu. Düz bir
  `<Input>` + `split(',')` geri gelirse hata da geri gelir. Karşısında kendi profilini
  düzenleyen bir insan olan yollar (`/api/profile`, `/api/users/[id]`) sınırı aşan yazmayı
  `code: 'too_long' | 'too_many'` ile **reddeder**; bir beceri alanı yüzünden düşmemesi
  gerekenler (herkese açık başvuru, mentor başvurusu, SOURCE girişi, kayıt birleştirme, AI
  çıkarımı) kayıplı `capSkills`'i kullanır. `prisma/skill-split.mjs` kuralın düz ESM
  aynasıdır (backfill, içinde `src/` olmayan imajda çalışır, TS import edemez) ve
  `scripts/test/skills.test.mjs` bir korpusla ikisini karşılaştırır — birini değiştiren
  aynı commit'te diğerini de değiştirir.
- **Bir mentee, en fazla bir aktif mentor** ([`docs/one-active-mentor.md`](docs/one-active-mentor.md),
  EPIC F / #419): the invariant is enforced by `src/lib/activeMentorship.ts` and **every**
  write path calls it — no hand-rolled `findFirst`. A duplicate merge whose two records have
  different active mentors is **refused** (`active_mentor_conflict`), never auto-completed.
  A transaction that makes a relation `ACTIVE` or seats a mentee in a group starts with
  `lockMentees()` (#2286) as its **first statement** and asks after it; without the lock two
  admins at the same moment both succeed. The unit test names a file that forgets it.
- **Admin permissions are one rule and one guard** (`docs/role-access-matrix.md` § Admin tiers,
  #1567/#1569): `User.adminLevel` (`ORG_ADMIN` · `PROGRAM_ADMIN` · `OBSERVER`, an empty column on an
  ADMIN = `ORG_ADMIN`) + `AdminScopeGrant` rows; the catalogue, the tier table and every allow/deny
  are pure in `src/lib/authzRule.ts`, and a route asks through `requirePermission(permission,
  { subject, request })` in `src/lib/authz.ts` (server-only; reads the actor LIVE, writes an
  `authz.capability_denied` row per refusal). Do not confuse it with `requireCapability()`
  (`capabilityGate.ts`, the per-vertical product gate). `platform.*` is held only by the per-world
  super admin (`isSuperAdmin`) — there is no SUPER_ADMIN tier — and no tenant permission crosses an
  org, the super admin's included. A PROGRAM_ADMIN with no grant gets nothing.
  A route never compares `session.user.role` to `'ADMIN'` and never defines a private
  `requireAdmin()`: `npm run check:authz` (CI, #1571) fails on a new one, and the sites not
  moved yet are pinned in `scripts/authz-baseline.json`, which only shrinks (`-- --shrink`).
  A route that also serves MENTOR/COMPANY/… uses `requireRoleOrPermission(roles, permission)`;
  a single admin branch inside a shared route asks `can(actor, permission, subject, session)`.
- **Goal sharing scope is a route-level rule** (`src/lib/goalVisibilityRule.ts`, #1858): `Goal.visibility`
  is `PAIR` (default; the pair and the programme's admins — exactly who could read every goal
  before the column existed) | `PROGRAM` | `PRIVATE` (author only, `createdById`, falling back to
  `createdByRole` on older rows). Every reader of goals goes through that module — `GET /api/goals`
  filters with `visibleGoals()`, `PATCH`/`DELETE` answer **404** for a goal the caller may not see
  (the same `'missing'` branch as another tenant's goal, #2542 — a 403 would confirm the id), and
  the relation timeline pages with `readableGoalsWhere()`, the SQL twin the unit test keeps in
  step. Only the author may change the scope (403 `not_author`). Hiding a card in `GoalsPanel`
  is never the check; a new reader of `prisma.goal` must call the rule.
- **Mentör değişimi tek bir işlemdir** ([`docs/mentor-transfer.md`](docs/mentor-transfer.md),
  #2289): bir mentee'nin mentörünü değiştirmenin yolu `POST /api/mentorship/[id]/transfer`
  (admin) — "tamamlandı işaretle, sonra yeniden ata" **değil**; o yol olmayan bir başarıyı
  kayda geçiriyor ve iki istek arasında değişmez kural (#419) yanlış oluyor. Kuralın tek
  yeri `src/lib/mentorTransfer.ts`: sonucu **veri** belirler — eşleştirmede hiçbir kayıt
  yoksa (`src/lib/relationHistory.ts`) `mentorId` **yerinde** düzeltilir (yanlış atama);
  varsa eşleştirme `ENDED_REASSIGNED` olarak kapanır ve `previousRelationId` ile zincirlenen
  yeni ilişki **aynı aşamayı** taşır. **Hiçbir alt kayıt taşınmaz** — geçmişin atfı
  `relation.mentorId` üzerinden kurulur (`InteractionLog.authorId`, #3818, yalnızca yeni ve
  bir kişinin yazdığı satırlarda dolu; eski satırlar boş kalır), dolayısıyla geçmişi
  olan bir ilişkinin mentörünü yerinde değiştirmek eski mentörün emeğini yenisine yazar.
  Gerekçe ilişkide **yalnızca kod** olarak durur (`endReasonCode`); serbest metin sadece
  admin'in okuduğu `ActivityLog` kaydına gider, çünkü birçok okuma yolu ilişkinin tüm
  skalerlerini mentöre/mentee'ye döndürüyor ve #1801 gerekçenin hakkında olan kişiye geri
  okunmamasını kural yapıyor.
- **Contact permission is one rule and one writer** ([`docs/contact-permission.md`](docs/contact-permission.md),
  #2577, UWG § 7): `ContactPermission` holds, per account × channel, the basis
  (`DOI_CONFIRMED` / `EXISTING_CUSTOMER_7_3` / `INQUIRY_REPLY` / `NONE`) and its proof. Who may
  write which basis is `src/lib/contactPermissionRule.ts` (pure, unit-tested); the only writer is
  `src/lib/contactPermission.ts`, and a refused write **throws**. Three rules are load-bearing:
  **machines (import, feeds, an upstream source system's newsletter flag) write `NONE` only** and never
  replace a row; **nobody but the address owner's own click produces `DOI_CONFIRMED`** (no admin
  path); and **the owner's own withdrawal (`revokedVia = 'LINK'`) locks the row against every
  admin write**, a neutral one included (NONE-then-§ 7(3) was a two-step re-grant) — only a
  confirmation dated after it lifts it, and a replayed old confirm link never does. The demo
  form's DOI mail is capped at one per address per UTC day (`ContactConfirmationMailCap`, a
  primary-key insert). No advertising mail to account contacts exists yet — the first one must
  call `canSendMarketingEmail()` per recipient.
- **Outbound approval is one rule and one hook** ([`docs/outbound-approval.md`](docs/outbound-approval.md),
  #2960): with the per-org setting `outboundApproval = 'lead_mail'` (the default of every MARKETING org, with
  no `'off'` since #4869; reads `'off'` in any vertical with `mentorship`), a mail to a lead (MENTEE),
  a customer (COMPANY) or an account-less contact of the org becomes an `OutboundDraft` instead of
  leaving. Which mail is held is decided ONLY by `outboundDecision()` in
  `src/lib/outboundApprovalRule.ts` — every category listed explicitly with its reason, account
  mail and a staff member's hand-written `mentor-direct` and the DOI `consent` link exempt, an application's acknowledgement held,
  the org's ADMIN/MENTOR staff never held, an **unknown category HELD**. The ONE hook is in
  `sendEmail()` (after `prepareEmail()`, before the dispatch), so no sender needs its own check and
  none may route around it; `sendEmail()` answers `'HELD'` (callers comparing `!== 'SKIPPED'` treat it
  as handled, so cron claims stamp and no draft is rebuilt; drafts dedupe on `(orgId, dedupeKey)`).
  A held mail leaves **only** through `applyDraftAction('send' | 'schedule')`
  (`src/lib/outboundDrafts.ts`, the one writer: guarded `updateMany` from `DRAFT` + AuditLog in one
  transaction), which hands the sealed mail to `enqueueMail()` with key `draft:<id>`. A new mail
  category gets an entry in `OUTBOUND_CATEGORIES` (the unit test fails otherwise); never add a
  "skip approval" flag to `sendEmail()`. The third mode `'lead_mail_blocked'` (#3771) asks the same
  recipient and blocks instead of holding — with NO exempt category (a marketing lead never signs
  in), staff untouched: `sendEmail()` answers `'BLOCKED'` (handled, like `'HELD'`),
  records `SKIPPED` / `Blocked: outbound_blocked (…)`, writes no draft and no job — a caller that
  tallies what reached a person counts it with the skipped.
- **Nudges are one evaluator with two hard limits** ([`docs/nudges.md`](docs/nudges.md), #1684):
  an admin-authored `NudgeRule` fires on an allowlisted NON-stage event or the daily
  `nudge.evaluate` scan; stage-change rules are `AutomationRule` (#1703) and are refused at
  write time. A segment reaches Prisma only through `src/lib/nudges/segment.ts` (strict zod
  allowlist, no pass-through). `planRecipients()` (`src/lib/nudges/rule.ts`) is the one
  per-person decision — live run and dry run both call it — and its two hard limits are not
  configurable: no nudge to a dormant first contact (no third dormancy mail) and none to a
  mentee at an ending stage (outcome copy is the mentor's). Dedupe is the `NudgeSend` row,
  claimed before the send; mail is `sendEmail()` category `nudge`. Recipients are MENTOR and
  MENTEE rows only — a role added later must also call `canSendMarketingEmail()`.
- **One meeting link resolver, one link check** (`docs/video-calls-jaas.md` § Bring your own
  link, #2007): every meeting-creation path gets its room from `resolveMeetingLink()`
  (`src/lib/meetingRoom.ts`) — pasted link → the organiser's saved `personalMeetingUrl` (under
  `Organization.conferencingPolicy` `PREFER_PERSONAL` / `REQUIRE_EXTERNAL`) → a room of ours,
  refused under `REQUIRE_EXTERNAL`; the rule itself is dependency-free in
  `src/lib/conferencingRule.ts`. Every link a person types (a `meetLink`, a series `fixedLink`,
  the personal room) goes through `checkPastedMeetingLink()` — https, no credentials, never a
  served host, ≤ 191 chars — never a bare `z.string().url()`. `BUILTIN` stays the default and
  ignores saved rooms. Don't widen `EMBEDDABLE_MEETING_HOSTS` for a provider link; the UI
  offers "Open in <provider>" (`meetingProviderName()`) instead.
- **The audit stream is one reader, one cursor, one signature** ([`docs/audit-stream.md`](docs/audit-stream.md),
  #2012): a tenant's `AuditLog` rows are POSTed to its registered `AuditDrain` URL as signed
  `application/x-ndjson` batches (`X-Signature: sha256=…`, `json_lines` or ECS), read forward
  from a `(createdAt, id)` cursor that moves **only on 2xx** — an outage replays, never loses,
  so delivery is at-least-once and a receiver dedupes on the row `id`. The rules (encoding,
  signing, cursor, 1m→6h backoff, self-pause after 20 failures, URL shape) are pure in
  `src/lib/auditDrainRule.ts`; `src/lib/auditDrain.ts` is the only reader and the only writer
  of the drain row. Three things are load-bearing: **every `prisma.auditLog.create` passes
  `orgId`** (the middleware stamps it only under `MT_ENFORCE_ISOLATION`; a row without one
  reaches no drain), `prisma/backfill-audit-log-org.mjs` runs **before** the generic
  `backfill-organization.mjs` in the deploy, and the stream never folds `NULL`-org rows into
  the default org. The test button ships **synthetic** rows only (`X-Audit-Test: 1`).
  `AUDIT_DRAIN_ALLOW_INSECURE_RECEIVERS=1` is the e2e sink's switch and is never set on a
  deployment.
- **Single-owner background work** (`src/lib/jobs/lease.ts`, #1701): anything that
  must run **once per environment** rather than once per process takes a `JobLease`
  — one row per lease name, a TTL, and a takeover by conditional `UPDATE`. Today
  that is `'scheduler'` (the in-process cron, whose registry side is #1676) and
  `'imap-bridge'` (the inbound-mail poller, gated inside
  `/api/inbound-email/poll`). Four rules are load-bearing: a lease is freed by
  **expiry, never by a release** (a SIGKILLed replica releases nothing); every
  transition is **one conditional UPDATE** so two contenders cannot both win;
  **losing is quiet** — a replica without the lease does nothing and logs
  nothing, because exactly one replica is supposed to lose; and an unreachable
  database reads as "not the holder", so work is skipped rather than duplicated.
  Never add a second lease table or a second election mechanism. The job WORKER
  is the opposite case — it claims rows with `SKIP LOCKED`, so more workers are
  better, and it must never take a lease.
  The worker itself (#1673, [`docs/job-worker.md`](docs/job-worker.md)) runs a job only
  through a handler registered in `src/jobs/index.ts`; every settle is one guarded
  `updateMany` on the claim, retries back off with jitter, and `maxAttempts` ends in
  `DEAD_LETTER`. Handlers are at-least-once — say in each one why a rerun is harmless.
  The **cron is leased per tick** (#1676/#1677): every schedule is declared in
  `src/lib/jobs/schedules.ts` and enqueued by the 30 s `schedulerTick` on the `'scheduler'`
  lease holder (idempotencyKey `<key>:<slotISO>`, missed-slot catch-up via `ScheduleState`);
  each body runs as a handler in `src/jobs/` through the worker — so replica ≥2 no longer
  runs with `CRON_ENABLED=0`. Never call `cron.schedule()`; a new schedule is a
  `queue({ … })` entry plus a `registerJob()`.
- **Stage automation is one engine with a fixed allowlist** ([`docs/automation-rules.md`](docs/automation-rules.md),
  #1703): `AutomationRule`s are judged by the `automation` subscriber of `pipeline.stage_change`
  on the queue, never in the request. The vocabulary, the write-time gate (`parseRuleInput()`) and
  the ONE condition evaluator are pure in `src/lib/automation/rule.ts`; a new action is an entry
  there with a strict schema — never a URL, an address or free text, never a stage move — plus a
  handler in `actions.ts` that goes through `notifyIfAllowed()` / `sendEmail()`. One run per
  `(ruleId, eventId)`, actions at-most-once (claimed `PENDING → RUNNING`). Audience nudges are
  #1684's engine, not this one.
- **Every mail goes through `sendEmail()`** ([`docs/mail-queue.md`](docs/mail-queue.md), #2941/#2944/#2951/#2953):
  that one door applies the opt-out gate, the lane, the shared send budget (`MailBudget`), the
  retry queue and the EmailLog row, and `npm run check:direct-sendmail` (CI) fails on a
  transporter's own send call anywhere else. A mail's lane (CRITICAL / TRANSACTIONAL / BULK) comes
  from its category's group in `src/lib/emailGroups.ts` through `laneFor()` in
  `src/lib/mailDeliveryRule.ts` and nowhere else — a new category gets a group, never a lane of
  its own. Queued mail is a `Job` named `email.send` with a sealed envelope and no address in the
  clear; the drain (`src/lib/mailOutbox.ts`, ticked on every replica) claims with `SKIP LOCKED`
  and **never takes a lease**. The queue is deployment-wide: its operator screen and the health
  `mail` block are for a super admin (or the default organization's ADMIN, scoped to its own
  rows), never a tenant admin. A topic environment sends to a Mailpit sink unless every recipient
  is on `MAIL_RECIPIENT_ALLOWLIST`, and a sink that is down never falls back to the relay.
  **Bounce/complaint suppression** (#1692, `docs/EMAIL_DELIVERABILITY.md` § 2e) is the one
  rule that silences essential mail too: `prepareEmail()` and the drain refuse an address in
  `EmailSuppression` (written only by `src/lib/emailSuppression.ts`, fed by
  `POST /api/webhooks/email/[provider]`), recorded `SKIPPED` / `Suppressed: <REASON>`. The table
  is deliberately not tenant-scoped (one shared sending domain); its admin list uses the mail
  queue's scope. Never add a "send anyway" path — a delist is the admin's audited action.
- **One billing meter** (`docs/metering.md`, #1750): the billable unit is *"a relation in
  ACTIVE state with any logged activity in the calendar month; paused, benched and completed
  pairs are not counted"* — the sentence we publish, and the header comment of
  `src/lib/meteringRules.ts` (the rule, dependency-free + unit-tested) whose queries live in
  `src/lib/metering.ts`. Do **not** write a second count of active pairs: `planGate`'s
  `countActiveRelations()` is *capacity* (a plan cap, no activity requirement) and
  `activeMatchedPairs()` is *usage* — anything commercial reads the latter. Billable states
  are ONE allowlist (`BILLABLE_RELATION_STATES`), so a later PAUSED/BENCHED state is excluded
  without touching a query; month arithmetic is `currentPeriod()`/`periodRange()` (half-open,
  UTC) and nowhere else; dormancy is deliberately never special-cased. History lives in
  `UsageRollup` (unique `(orgId, metric, period)`), written by the nightly
  `src/lib/jobs/usageRollup.ts` — computed metrics absolutely (so a re-run is idempotent),
  counters only at the source. A request path never scans the activity tables; it reads the
  rollup. **Video volume is reported, never gated** — no meeting path may return a 403 for a
  metering reason.
- **An `Application` is the hiring row** (#1828): one person considered for one role, where they are
  in it — `@@unique([requisitionId, menteeId])` in the DB, `orgId` + `TENANT_MODELS`, one
  `ApplicationEvent` per stage change (reached through its application, deliberately unregistered).
  The vocabulary and the rules are pure in `src/lib/applications.ts`: `stage` (`APPLIED → SCREENING →
  SHORTLISTED → INTERVIEW → OFFER → HIRED`, plus `REJECTED`/`WITHDRAWN`) moves forward only through the
  explicit `canTransition` table, `status` is **derived** by `statusForStage()` (never set by hand), a
  move to `REJECTED` needs a `DISPOSITION_CODES` entry, and `canPerformApplicationAction()` is the ONE
  authorization rule — every flag it takes (owning company, own application, active mentor) is derived
  from the database, never from a request body. `CompanyInterest` stays as the company's flat flag;
  `applicationFromInterest()` is the only bridge and `scripts/applications-backfill-lib.mjs` its plain-ESM
  mirror (the image has no `src/`, so a backfill cannot import TS) — the unit test compares the two, change both in one
  commit. `npm run backfill:applications` (also on deploy) only ever adds rows; re-keying or deleting
  `CompanyInterest` is a drop-and-recreate under `db push` and is out of scope by design.
  **`Application.stage` has ONE writer** (#1836): `moveApplicationStage()` in `src/lib/applicationStage.ts`,
  a guarded `updateMany` with the expected stage in the WHERE plus exactly one `ApplicationEvent`, zero
  rows → `409 stage_conflict`; `PATCH /api/applications/[id]/stage`, `POST /api/applications/bulk-stage`
  (≤ 50 ids, honest `{ moved, skipped[] }`), the shortlist write-through in `/api/company/interests` and
  the interview approval all go through it, and `visibleApplicationsWhere()` is the one "which rows may
  this actor see" filter (not yours = 404, never a 403 that confirms the id). A hand-rolled
  `prisma.application.update` of `stage` skips the event, the derived status and the race guard at once.
- **An interview request's SCHEDULED and CANCELLED are written in three places only** (#1844):
  `POST /api/interview-requests/[id]/schedule` creates the `Meeting` and flips the status in ONE
  transaction (a guarded `updateMany` on `APPROVED`; the loser of a race rolls its meeting back and
  answers 409), and `/cancel` writes `CANCELLED` and calls `cancelMeetingRows()`
  (`src/lib/meetingCancel.ts`) — the one way a meeting leaves the calendars (status flip, late-cancel
  record, Google withdrawal), shared with `PATCH /api/meetings/[id]`; a Meeting row is never deleted
  for it. The third is `interviewMeetingsCalledOff()` (`src/lib/interviewMeeting.ts`): an interview's
  meeting cancelled or deleted from the calendar calls the request off with it, and a moved one takes
  the request's and the open panel's time along. Who may act is `interviewRequestActorWhere()` in `src/lib/interviewRequests.ts` (ADMIN the
  org, MENTOR the mentees they actively mentor, COMPANY its own request and only for cancel) — the
  decision route reads the same rule, do not copy the filter. A slot the company did not propose
  needs `override: true`; the company's interviewers are `MeetingGuest` rows, never accounts; every
  confirmed time a person reads is rendered in their zone and language through
  `formatInTimeZone(when, tz, undefined, intlLocaleFor(lang))`, never a bare `toLocaleString()`.
- **A closed panel's outcome is recorded once, through the stage writer** (#1846): `POST
  /api/interview-panels/[id]/outcome` refuses until every score is in or an admin closed the panel (`isPanelComplete()`),
  seals `InterviewPanel.outcome` with a guarded `updateMany` (`outcome: null`), moves the application
  through `moveApplicationStage()` to the stage `outcomeTargetStage()` (`src/lib/interviewOutcome.ts`,
  pure) names — ADVANCE = the next open stage, OFFER needs INTERVIEW, REJECT needs a disposition code —
  and tells the company the **decision only**: never a score, never a divergence flag. The relation's
  pipeline stage moves only on an explicit `advancePipeline: true`, never on a rejection, and only
  through `stageMoveData()` + `recordStageMove()` (the shared stage write path). `schedule` with
  `createPanel` convenes the panel in the meeting's transaction; `InterviewPanel.meetingId` and
  `InterviewRequest.panelId` are the links.
- **Structured compensation on offers** ([`docs/offer-compensation.md`](docs/offer-compensation.md),
  #1851): money on `Offer` is integer **minor units** + ISO code (`baseAmountMinor`, `currency`,
  `basePeriod`…) — never a Float/Decimal, same rule as `ProgramCost`/`Placement`. The rules
  are pure in `src/lib/compensation.ts`; every compensation column is withheld from COMPANY
  through ONE list, `OFFER_COMPENSATION_FIELDS` (`src/lib/offers.ts`) — add a column there or
  `e2e/offers.spec.ts` goes red. The benchmark (`/api/admin/offers/benchmark`) never
  converts currencies and returns buckets under 5 offers as `suppressed: true` with `null`
  figures, never omitted.
- **The VPAT is generated, never hand-edited** (`docs/legal/README.md` § VPAT, #2037): rows live
  in `src/lib/vpat.ts`, the automated evidence in `e2e/a11y-baseline.json`; `npm run vpat:evidence`
  writes `docs/legal/vpat.md`, `docs/legal/vpat-evidence.md` and `src/lib/vpatEvidence.generated.ts`,
  and `scripts/test/vpat.test.mjs` fails on a stale copy, a `Supports` row without an evidence
  path, a path that does not exist, or a `check:` claim whose quoted command no longer "returns
  nothing" / "lists … only" (it executes them; a grep there must `--exclude=vpat.ts` or it finds its
  own quotation). Whenever the a11y baseline changes, regenerate in the same PR and re-review the
  affected rows. Markdown is not in the image, so the public copy is the
  `/accessibility/vpat` page and the `/accessibility/vpat.md` route, both rendered from the data.
- **Feature catalogue**: when a user-visible feature ships, add/update its entry in
  `src/lib/features.ts` (+ `featureCatalog` i18n block) — the landing cards and the `/features`
  page are both fed from that single source. Same discipline as CHANGELOG/releaseNotes.
- **Versioning (maintainer instruction, 2026-07-20; mechanism reworked 2026-08-23, #1275):
  every shipped change is versioned** — the maintainer tracks "what changed / what's live"
  from the version. But PRs **never edit** `package.json`'s version, `CHANGELOG.md` or
  `src/lib/releaseNotes.ts` directly anymore: those three changed on the same lines in every
  PR, so parallel PRs always conflicted and raced for the same number.
  **Versioning checklist — ONE step per shipped PR:** add a file
  `releases/unreleased/<kebab-slug>.json` with `bump` (`minor` for features, `patch` for
  fixes), `changelog` (developer-facing Keep-a-Changelog bullet, markdown) and — for
  user-visible changes — `notes` with EN/TR/DE user-facing highlight strings (all three or
  none), and — optionally, never as a checklist item — `media` with a captured
  screenshot/clip of the screen that changed (#2233; `e2e/release-media.spec.ts`
  captures it, `npm run test:e2e:media`, and it never runs in CI).
  Full format + rationale: [releases/README.md](releases/README.md). Trivial
  non-user-facing changes (pure docs, CI config) still need no fragment.
  The displayed version is derived at build time from base+fragments (`next.config.js` →
  `src/lib/version.ts`), so it is correct immediately after every merge; a scheduled workflow
  (`release-compact.yml`) later folds fragments into the canonical files through a normal PR.
  `npm run check:release-fragments` validates fragments in CI (and prints the version each
  pending change will ship as); `npm run test:release` guards the arithmetic. A shipped change
  without a fragment is a checklist failure — reviewers will call it out.
  **One fragment = one release (#1457):** each fragment gets its own version number, dated to
  the minute (UTC) and linked to the commit that added it — in `CHANGELOG.md`, in
  `src/lib/releaseNotes.ts` and on `/release-notes`. The order is the **merge** order read
  from git, not the filename order: filename order let a `patch` fragment be swallowed by a
  later `minor`'s `patch = 0` reset (three merges in a row shipped as `0.114.0-beta`) and the
  compaction buried a whole cron window — 45 changes — under one heading. Consequences to know:
  a shallow clone cannot date a release, so anything that stamps checks out with
  `fetch-depth: 0` and compaction **fails closed**; `.git` is `.dockerignore`d, so
  `build-image.yml` resolves the stamps on the runner and passes them in as `RELEASE_STAMPS`.
- **k6 load tests** (`k6/`, added 2026-08-26): a k6 script here points at a **live shared
  environment**, so the safety rules are hard constraints, not preferences — **GET only**
  (nothing may mutate a row), **never authenticated** (bcrypt is expensive and the
  failed-login bucket would lock the runner's IP out), never an endpoint that mails, calls
  an AI provider or increments a counter, and **never a rate-limited route** (all VUs share
  the runner's single IP, so `/api/public/stats` at 60/10min and `/api/v1/*` at 120/min are
  excluded — a 429 in a report means the mix drifted, not that the app is sick). The ONE
  exception is the demo-only pair `k6/authenticated-load.js` / `k6/sse-load.js` (#1612): they
  sign in and write, and `k6/lib/demoTarget.js` makes `setup()` refuse every host but the demo —
  any new authenticated scenario imports that guard. Keep the
  files **`.js`**: a `.ts` under `k6/` is pulled into `npx tsc --noEmit` and fails on the
  missing `k6/*` module types — deliberately left un-excluded in `tsconfig.json` so the rule
  enforces itself. The `.js` files themselves are linted and typechecked by **nothing**
  (`next lint` only visits `src/`, tsconfig's `include` only `*.ts|tsx`), which is why
  `npm run check:k6` (a `k6 archive` parse, wired into `ci.yml`) exists — without it a
  mistyped threshold key first surfaces at 23:40 UTC as a crash email. Tag every request `{ ep: '<name>' }` and give each tag both a
  `http_req_duration{ep:…}` budget and `http_reqs{ep:…}: ['count>0']` — a tagged sub-metric
  only reaches the JSON summary when a threshold names it, and the alert email's
  per-endpoint table is built from exactly those. Validate a change with
  `K6_SMOKE=1 K6_PEAK_VUS=3 npm run test:load` (~40s) instead of the full 6-minute ramp.
  `BASE_URL` defaults to **preview**, not prod, so a reflexive `npm run test:load` cannot
  ramp the live site. A new scenario gets **its own workflow** — `k6-load.yml` hardcodes one
  summary filename, so a second `k6 run` step there would overwrite the first one's summary.
  **Writing a new k6 test is expected** when a change puts real load on a new surface —
  follow the checklist at the end of the k6 section in `docs/testing.md`.
- **Past instants read as a distance** (#2813): an instant that already happened (sent,
  updated, last seen, logged) renders through `<RelativeTime>` (`src/components/ui/RelativeTime.tsx`)
  — "5 dk. önce" on screen, the absolute reading as its hover `title`; a translated sentence
  takes it through `fillTemplate()` rather than `.replace('{when}', …)`, which can only splice
  text. Schedules, future dates, date-only calendar fields and anything printed, signed or
  exported stay absolute. Don't hand-roll `relativeTime()` text in JSX: it loses the hover and
  the element's hydration guard (keyed on hydration, so a server's or a cache's "now" never sticks).
- **In-app bug reports mask in ONE place** ([`docs/feedback-reports.md`](docs/feedback-reports.md),
  #3130): the floating feedback button sends a `SupportReport` (tenant model) with a screenshot and
  the console / failed-request context the browser kept **in memory only** until Send. What a report
  may carry and how it is masked (query values, tokens, JWTs, `password=` pairs, e-mail addresses) is
  `src/lib/feedbackContext.ts` — the collector masks before it keeps, and `POST /api/support/reports`
  runs `sanitizeFeedbackContext()` again; never add a second masking path. Fields that must never be
  in a screenshot get `data-private` (or `.rr-block`, which the Phase 2 replay will honour too).
  A report is not a `SupportTicket` (a record to triage, not a conversation); the inbox is ADMIN-only
  and org-scoped (another org's id is 404).
  The session replay (#3131) is OFF in production unless `FEEDBACK_REPLAY_ENABLED` says otherwise,
  records with `maskAllInputs`, forgets its buffer on sign-out, and is accepted by the route only as a
  gzip that decodes (80 MB ceiling) to rrweb events — keep all four if you touch it.
  **A GitHub issue from a report is public-safe by construction** (#3132, `buildIssueDraft()`): path,
  build, counts and request ids only — never the description, reporter, e-mail, console text, host,
  screenshot or replay, because the target repo may be public. Don't add a field to the draft without
  that question answered.
- **Images open in the app, never in a new tab** (#2147): every user-supplied image
  (message and support attachments, announcement images) is a `<button>` that opens
  `ImageLightbox` (`src/components/ui/ImageLightbox.tsx`) via `useImageLightbox()` — never an
  `<a target="_blank">`. Inside the installed PWA a new tab has no chrome, so an enlarged
  image was a dead end you could only leave by killing the app. The viewer closes on ✕,
  Escape, a backdrop tap **and the phone's back button** (it pushes a history entry while
  open and pops it again on close — keep that balance if you touch it). Non-image
  attachments still hand off to the browser, which is the right viewer for a PDF.
- **One import engine, one parser** (`docs/roster-feed.md`, #1965/#2072): every importer in
  the tree runs on `runImport({ parse, validate, resolve, apply })` in
  `src/lib/importPreview.ts` and parses with its shared delimited parser (quoted embedded
  newlines, CRLF, BOM, `;` for a German Excel export). Do not add a second parser or a
  second dry-run engine: **a dry run is the same call with a writer that does not write**,
  and a preview built in its own branch is a different program from the run it previews
  (that is #1432). The scheduled roster feed is its first consumer — `src/lib/rosterIngest.ts`
  (pure: transport, file hash, diff, resume protocol) plus `src/lib/rosterIngestStore.ts`
  (the only Prisma-aware half: one transaction per chunk, the contiguous
  `RosterRun.nextChunkIndex` checkpoint, and `runWithOrg(feed.orgId, …)` because a cron run
  has no session). What an external system may overwrite on a user is decided in exactly one
  place, `src/lib/externalSyncPolicy.ts`, shared with SSO sync.
- **E2E locator pitfalls** (hit repeatedly): `AdminNav` renders its own sidebar
  `input[type="search"]` filter box present on every admin page — an unscoped
  `input[type="search"]` selector in a new test will hit that instead of a page-level search
  box; add a `data-testid` to any new search input and target that. `getByText('X')` does
  substring matching, so a seeded name like "RB Company" also matches `getByText('Company')`
  — use `{ exact: true }` or scope to a container (`page.locator('table').getByText(...)`).
  **Responsive dual lists**: `/admin/candidates` renders every candidate *twice* — once in the
  `md:hidden` mobile list (`candidates-mobile-list`, cards `candidate-mobile-card-<id>`) and
  once in the desktop grid (`candidates-desktop-list`, cards `candidate-card-<id>`). Strict mode
  counts matched elements regardless of CSS visibility, so any unscoped name locator there
  resolves to 2 and throws; scope to `getByTestId('candidates-desktop-list')` (what the Desktop
  Chrome viewport shows) or to a specific card testid. Assume the same for any future
  mobile/desktop split.
  **Streamed Suspense content** (#2479/#2312/#2316, the one nobody expects): a route with a
  `loading.tsx` is wrapped in a Suspense boundary, and React Fizz streams the resolved segment
  into `<div hidden id="S:0">` parked at the end of `<body>` — a complete second copy of the
  page, testids and DOM ids included. React 19 reveals it up to **~300ms later**, and if
  hydration renders the content in place first, the document holds both for that window.
  Strict mode counts hidden elements, so the first assertion after `page.goto` throws
  `resolved to 2 elements` instead of polling (a strict-mode violation is raised on the first
  query and is never retried — which is why it fails on the retry too). **Every navigation in
  `e2e/` waits this out by itself since #4311**: `e2e/tsconfig.json` maps `@playwright/test` to
  `e2e/support/test.ts`, whose `goto`/`reload`/`goBack`/`goForward`/`waitForURL` also wait until the page's
  buttons are hydrated (a click before that succeeds and does nothing). Keep importing from
  `@playwright/test`; a new spec does not need `gotoSettled`. It is a wait, not a mask: bounded,
  it never throws, and a duplicate that persists still fails. The same file closes a
  `browser.newContext()` the test left open. A client-side navigation (a click on a link) is
  not covered. Never pass an `async` predicate to `page.waitForFunction()`: its promise is
  truthy, so it returns at once; use `page.evaluate(async …)` or `expect.poll`. Deleting a `loading.tsx` that buys nothing (a `'use client'`
  page with no server data, e.g. `/account`) removes the window at the source — verified: that
  route's served HTML no longer carries an `S:` container at all.
- **Flaky tests are quarantined, not re-run** ([`docs/testing.md` § Flaky tests](docs/testing.md), #1610):
  a red run is a bug report, and so is a green gate that needed a re-run. A known flake gets a
  `@quarantine` tag with `// quarantine: #<issue> until YYYY-MM-DD — reason` directly above it.
  `playwright.config.ts` leaves it out of every gating run. The scheduled full suite runs it
  again in a non-gating step (`E2E_QUARANTINE=only`), and `npm run check:quarantine` (CI) fails
  when the issue is missing or the expiry has passed or is more than 30 days out. At the expiry
  the test is fixed or deleted, never re-dated. Per-test pass and retry rates over the last 40
  scheduled runs come from the `test-history` branch (`scripts/e2e-reliability.mjs`) and appear
  in the e2e-full job summary, the `ci-alert` issue and the e-mail. Read that table before
  calling a failure "flaky". The two specs this paragraph used to list
  (`account-self-service`, `sign-out-all`) were hardened since, and the scheduled run of
  2026-10-27 shows neither flaky nor the `reading 'user'` warning.
- **The bundled React carries two patches** (#4460): the App Router renders with `next/dist/compiled/react-dom`,
  and the build in Next 15.5 can drop a finished `router.refresh()` / navigation. `next.config.js` runs
  `scripts/react-dom-ping-loader.cjs` (facebook/react#36134, and a lost hydration cursor that redrew pages with #418) over it in the client bundle; it fails the
  build when a Next upgrade changes that code. Then check for the upstream fix and delete the loader.
- **zsh gotcha**: `for f in $(cmd)` does **not** split on newlines in zsh (unlike bash), so
  iterating multi-line command output silently processes it as one word. Use
  `cmd | while IFS= read -r f; do ...; done` instead.
- **`gh` CLI + GitHub API rate limits**: `gh pr merge` / `gh pr create` / `gh pr checks` all
  use the GraphQL API, which has its own (separate, sometimes-exhausted) quota from REST —
  check both with `gh api rate_limit`. If GraphQL is exhausted but REST still has headroom,
  fall back to REST directly: `gh api --method PUT repos/<owner>/<repo>/pulls/<n>/merge -f
  merge_method=squash`, `gh api --method POST repos/<owner>/<repo>/pulls -f title=... -f
  head=... -f base=... -f body=...`, and `gh api repos/<owner>/<repo>/commits/<sha>/check-runs`
  for polling CI status.
- Local `main` can end up diverged from `origin/main` (e.g. an upstream force-push/history
  rewrite, or a stray local commit) — `git pull --ff-only` failing with "Diverging branches"
  is a signal to inspect first (`git log --oneline main..origin/main` and
  `origin/main..main`), not to force through. If the actual file contents match between the
  two tips, `git reset --hard origin/main` is safe.
- **One served-host allowlist** (`src/lib/servedHosts.ts`, #2488): one container serves several
  public hosts (interncrm.com + the marketing hosts (`MARKETING_HOSTS`), their preview twins, a topic env's own
  `pr<N>` host), and NextAuth resolves every `callbackUrl` against `NEXTAUTH_URL` without ever
  seeing the request. So a redirect or an absolute same-app link is built from the REQUEST —
  `requestOrigin(headers)` on the server, `absoluteHere(path)` on the client — and
  `callbacks.redirect` keeps an absolute target only when its hostname is in `servedHosts()`
  (the hostnames of `NEXTAUTH_URL`/`NEXT_PUBLIC_APP_URL` + `MARKETING_HOSTS`; exact match, no
  wildcard, no new env var). Never build a browser-facing URL from `NEXTAUTH_URL` or
  `NEXT_PUBLIC_APP_URL` again; those stay for IdP/OAuth-registered endpoints, which cannot
  follow the request host by nature. An **e-mail link** cannot follow a request either, so it
  follows the recipient tenant (#2495): `appOriginForOrg(orgId)` (`src/lib/orgLinkOrigin.ts`)
  returns the org's `Organization.publicHost` when this deployment serves it, else the old
  `NEXT_PUBLIC_APP_URL` — invites, password reset, verification, the unsubscribe footer and
  List-Unsubscribe header (`sendEmail({ orgId })`, resolved from `userId` when omitted —
  the `appUrlFor*` resolvers in `emailService.ts`, #2590), newsletters, digests, meeting
  invites, message mails and the weekly analytics report use it. **One mail, one host:**
  a sender whose body links come from a recipient's org passes that `orgId` to
  `sendEmail()` so the footer resolves the same way; the one-click unsubscribe GET
  answers with a **relative** Location. robots/sitemap
  follow the request host and list only the pages that host's vertical serves. **SSO and
  Google OAuth** (#2494) keep their ONE registered endpoint; the host a flow started on rides
  along (SAML `RelayState`; signed into the OAuth `state`) and is honoured only through
  `servedOrigin()` — a bare origin of a served host, nothing else. The rule is unit-tested
  (`npm run test:served-hosts`) and pinned end-to-end with forged proxy headers
  (`e2e/host-coherent-redirects.spec.ts`).
- **Bir kişi, iki dünya** ([`docs/worlds.md`](docs/worlds.md), #2590): oturum açılan **URL** ürünü
  seçer — `MARKETING_HOSTS`'taki host ⇒ MARKETING, diğer her host ⇒ INTERNSHIP
  (`src/lib/hostWorld.ts`) — ve aynı e-posta her dünyada ayrı bir `User` **satırı**
  olabilir (`User.email` artık `@unique` değil, DB'de `@@unique([email, orgId])`; üyelik
  değil satır, çünkü `orgId` tenant filtrelerinin anahtarı). Dört kural yük taşıyor:
  (1) e-postadan hesap arama **yalnızca** `src/lib/userWorld.ts` üzerinden
  (`findUserInWorld` / `emailTakenInOrgWorld`, her arama hangi dünyada olduğunu söyler) —
  çıplak `findFirst({ where: { email } })` bir kişiyi sessizce yanlış ürüne alır ve
  `scripts/check-user-email-lookups.mjs` CI'da kırar; her `user.create`'ten önce
  `emailTakenInWorld` sorulur, çünkü DB yalnızca aynı org'daki kopyayı yakalar;
  (2) "bu e-posta zaten kayıtlı" hep *bu dünyada* demektir — öbür dünyadaki hesap davet
  ve kayıt yolunu kapatmaz; (3) bir postadaki bağlantı alıcının **kendi** ürününü açar:
  origin `originForWorld(...)` / `appUrlFor(orgId)`'den gelir, `NEXTAUTH_URL`'den değil;
  (4) bir akış yalnızca üretildiği satıra etki eder (token'lar `userId` anahtarlı), ama
  **yanlış-parola sayacı adrese göredir ve iki dünya arasında paylaşılır** — bilinçli. Doğru
  parola + yanlış dünya `WRONG_WORLD_<VERTICAL>` verir, ama giriş sayfası öbür ürünü
  **adlandırmaz ve bağlamaz** — bir eylemin ürettiği her şey başladığı dünyada kalır
  (öbür dünyanın daveti ve SSO org kodu da bu host'ta bilinmeyen gibi reddedilir); oturum yalnızca kendi dünyasının host'unda geçerlidir (`session`
  callback'i yanlış host'ta `null` döner).
  **Süper admin de dünya başınadır** (#2647): `isSuperAdmin(session)` yalnız kendi dünyasının
  host'unda ve yalnız o dünyanın org'ları için doğrudur (`isSuperAdminFor(session, orgId)`,
  kural `src/lib/superAdminWorld.ts`); org oluşturmak `vertical` ister ve çağıranın dünyasına
  kilitlidir, dünyalar arası vertical taşıma yoktur. Bayrağı verme yolu
  `prisma/set-super-admin.mjs --email … --world …` (varsayılan dry-run). Yalnız-internship
  yüzeyler (`mentorship` capability) MARKETING'de hem menüden hem sunucudan kapalıdır: sayfa
  kapısı segment `layout.tsx` + `gatePage()` (`src/lib/pageCapabilityGate.ts`), API kapısı
  `requireCapability()`; hazır içerik (doküman şablonları, bülten sayıları) vertical başına
  anahtarlıdır, yüklenen/yazılan her içerik org'unda kalır.
- **The site inside the native app** (#2775, `apps/mobile/README.md`): the app's web view sends
  `InternCRMApp/1` in its User-Agent and the root layout renders `<html data-embedded-app>`
  (`src/lib/embeddedApp.ts`); anything marked **`data-app-chrome`** (the mobile top bar and drawer,
  the messages header, the install prompt) is hidden there, because the app draws its own header,
  tabs and menu. New web chrome that duplicates something native gets the same marker. The app's
  menu is `GET /api/app/navigation` — `navLinks.ts` through `appNavLinks()`, never a second list;
  a new nav key needs an icon in `apps/mobile/src/lib/menu.ts` (a unit test enforces it). Presentation
  only: a forged User-Agent hides chrome on the forger's own screen and grants nothing.
- **One request, one id** (#1601): `src/middleware.ts` mints an `x-request-id` (or honours an
  inbound one, bounded to the log-safe alphabet in `src/lib/requestId.ts` — never trusted
  verbatim), forwards it to the handler and echoes it on **every** response, error responses
  included. `src/lib/logger.ts` stamps `requestId` (and `orgId`) onto every line by itself, so
  no caller passes it. Three rules: the value is carried by the `AsyncLocalStorage` in
  `src/lib/requestContext.ts` — the same shape as `orgContext.ts`, do not add a second
  mechanism; that file is **server-only** (`node:async_hooks`) and is reached from client-safe
  code only through the `ambientRequestId()` seam in `requestId.ts`; and a handler binds it
  with `withRequestScope(request, () => …)` **around** `withTenantScope`, so both contexts are
  established at the top of the handler. Only the header is read — never the body, the other
  headers or the query string, which carry PII. Not every handler binds it yet: wrap the one
  you are touching if it logs.
