# Testing

This project is validated by several **kinds** of automated test, each catching a
different class of regression. This document is the map: what exists today, and how
the newer non-functional tests (stress + nightly automation) are wired.

## Test types in this repo

| Type | What it checks | Where | When it runs |
|------|----------------|-------|--------------|
| **Static analysis** | Lint + strict TypeScript typecheck | `npm run lint`, `npx tsc --noEmit` | CI (`ci.yml`) on every PR |
| **Build test** | Production build compiles | `npm run build` | CI (`ci.yml`) |
| **i18n parity** | EN/TR/DE translation keys stay in sync | `npm run check:i18n` | CI (`ci.yml`) |
| **Unit + coverage floor** | Pure logic, no browser and no database, with a per-file line-coverage floor on the modules that have suites | `scripts/test/*.test.mjs` (`node --test`) + `scripts/check-unit-coverage.mjs` | CI (`ci.yml`) on every PR |
| **Smoke / functional (E2E)** | App boots, auth works, core pages render without errors | `e2e/*.spec.ts` (Playwright) | CI (`e2e.yml`) on every PR — one `Build app for E2E` job builds `.next` once and the smoke shards, a11y and isolation jobs download it (#3509) |
| **Accessibility (a11y)** | Landmarks, roles, keyboard/contrast basics, status messages (4.1.3), reflow at 320px; OS media preferences (reduced motion, increased contrast, forced colors) | `e2e/a11y.spec.ts`, `e2e/board-a11y.spec.ts`, `e2e/live-region.spec.ts`, `e2e/mobile-layout-audit.spec.ts`, `e2e/mobile-layout-coverage.spec.ts`, `e2e/a11y-media-preferences.spec.ts` | with E2E |
| **Security** | Headers, IDOR/RBAC, rate limiting, 2FA, login hardening | `e2e/security-headers.spec.ts`, `e2e/authz-idor.spec.ts`, `e2e/idor-hardening.spec.ts`, `e2e/rate-limit.spec.ts`, `e2e/login-security.spec.ts`, `e2e/two-factor-*.spec.ts` | with E2E |
| **Protocol round trips against a stub** | Third-party protocols we cannot reach from CI, driven end to end against a local server that speaks the real wire format: Google Calendar OAuth, and SAML/OIDC SSO with signed assertions and ID tokens | `e2e/support/google-mock.mjs` + `e2e/google-calendar.spec.ts`, `e2e/support/idp-mock.mjs` + `e2e/sso-roundtrip.spec.ts` | with E2E (the SAML happy path is `@smoke`) |
| **XSS / injection** | User input is escaped, never executed as HTML/JS | `e2e/xss-injection.spec.ts` | with E2E |
| **Responsive / mobile** | Layout at small viewports; the mechanical phone-width audit and its route-coverage gate | `e2e/mobile.spec.ts`, `e2e/users-responsive.spec.ts`, `e2e/mobile-layout-audit.spec.ts`, `e2e/mobile-layout-coverage.spec.ts`, `e2e/mobile-fixed-bars.spec.ts`, `e2e/mobile-chat-layout.spec.ts` | with E2E |
| **PWA / offline** | Manifest, service worker, offline page; and what the worker's cache may hold — no `/api/` entry, emptied on sign-out, registered for signed-out visitors (#1550) | `e2e/pwa.spec.ts`, `e2e/offline-page.spec.ts`, `e2e/sw-cache-scoping.spec.ts` (the one spec that runs with `serviceWorkers: 'allow'`), `scripts/test/service-worker-cache.test.mjs` | with E2E; the worker unit test on **every PR** |
| **Health probe** | `/api/health` liveness + optional DB readiness | `e2e/health.spec.ts` | with E2E |
| **Tenant isolation** | One tenant cannot read another's rows, against a server that really has `MT_ENFORCE_ISOLATION=true` | `e2e/isolation/*.spec.ts` (the `isolation` Playwright project) | its own job in `e2e-full.yml` (**4× a day**) + `npm run test:e2e:isolation` locally |
| **Stress / load** | Latency percentiles, throughput, error rate under sustained concurrency | `scripts/stress-test.mjs` | **weekly cron**, Mon 02:30 UTC (`stress.yml`) + on demand |
| **Load / performance (k6)** | Staged VU ramp: per-endpoint latency budgets, error rate, "was this endpoint even reached" | `k6/nightly-load.js` | **nightly cron**, 23:40 UTC (`k6-load.yml`) + on demand |
| **Authenticated load (k6, demo only)** | Sign-in cost, the signed-in screens (`/portal`, `/mentor`, `/messages`, `/admin/board`), message + interaction writes | `k6/authenticated-load.js` | **nightly cron**, 01:20 UTC (`k6-auth-load.yml`) + on demand |
| **SSE load (k6, demo only)** | N concurrent realtime streams: setup time (TTFB), `ready` rate, server heartbeat drift | `k6/sse-load.js` | same workflow, after the authenticated run |
| **Demo-seed fidelity** | Every differentiating screen has demo rows behind it | `scripts/check-demo-fidelity.mjs` + `scripts/demo-fidelity.json` | CI (`ci.yml`, `demo-fidelity` job) on every PR |
| **Architecture guards** | One-way rules the type system cannot state — among them: no file under `src/` may reach the webhook dispatcher (`dispatchWebhook`/`deliverToWebhook`) except the `webhook` event subscriber and the admin test ping — producers raise events through `emit()` (#1697) — and no hand-written `activityLog`/`auditLog` create may use a catalogue event name | `scripts/check-events.mjs` (`npm run check:events`) and the sibling `check:*` scripts | CI (`ci.yml`) on every PR |
| **Forbidden terms** | No name from a secret term list on the visible surface: added lines, new file names, commit messages and authors, branch name, PR title and body; the whole tree on `main` | `scripts/check-forbidden-terms.mjs` | `forbidden-terms.yml`: blocking on every PR and on every push to `main`, blocking tree scan on `main` + daily ([below](#forbidden-terms-guard-2919)) |

Every row above the two load rows is a **functional / correctness** test: given an input,
is the output right? The two load rows are **non-functional**: the app may be correct yet
too slow or fragile under load — those catch that. They are not redundant with each other.
The final three rows are neither: they never run the app, they read the source tree, the
demo data or the repository's history and assert a rule about their *shape*.
`stress-test.mjs` is a flat hammer (fixed concurrency, one aggregate p95, weekly);
the k6 scenario adds a *ramp* (where does latency start to bend?), *per-endpoint*
budgets, and a threshold engine that names exactly which budget broke.

## Stub servers for third-party protocols

Two integrations cannot be reached from CI at all: Google Calendar needs a Cloud
project and a human at a consent screen, and Enterprise SSO needs somebody's
identity provider. Both are covered the same way — a small Node server under
`e2e/support/` that speaks the real wire format, started by the `webServer`
array in `playwright.config.ts`:

| Stub | Speaks | Driven by |
|------|--------|-----------|
| `e2e/support/google-mock.mjs` | Google's OAuth token/revoke endpoints and the Calendar API | `e2e/google-calendar.spec.ts` (endpoints are redirected with env vars) |
| `e2e/support/idp-mock.mjs` | SAML 2.0 (redirect + HTTP-POST bindings, signed assertions) and OIDC (discovery, JWKS, authorize, token) | `e2e/sso-roundtrip.spec.ts` (the IdP endpoint is per-tenant config, so the spec seeds it into the org row) |
| `e2e/helpers/fakeSmtp.ts` | Just enough SMTP for nodemailer (greeting, EHLO, MAIL, RCPT, DATA; no TLS, no AUTH), answering each step as the test says: accept, refuse with a given reply at a given step (`450 4.7.1`, `452`, `550`, `421`), or hang | `e2e/mail-queue.spec.ts` (#2944) |

The fake SMTP server is the exception to "started by `webServer`": the app server
Playwright boots runs with `SMTP_USER` blank so that no spec can ever deliver
mail, which also means it never reaches a transport. So `mail-queue.spec.ts`
starts the server itself on a random port, points **its own** process at it
(`resetMailTransportsForTests()` in `src/services/emailService.ts` rebuilds the
transports from the changed environment) and drives the same functions the routes
call — `sendPasswordResetEmail()` and `drainOnce()` — against the real database.
It runs locally only (`BASE_URL` unset). See [`docs/mail-queue.md`](mail-queue.md).

Rules of thumb when adding one:

- **Generate key material at start-up, never commit it.** `idp-mock.mjs` mints an
  RSA key pair and a self-signed X.509 certificate on boot and hands the
  certificate to the spec over HTTP; the spec stores it on the tenant exactly as
  a customer would paste in their IdP's.
- **Never weaken the app to make the stub work.** If a check makes the round trip
  hard to stub, that check is the feature — make the stub more faithful instead.
  (`sso-roundtrip` seeds the tenant row directly rather than through the admin
  API, because `validateSsoConfig()` rightly refuses a non-https entry point and
  the stub serves plain HTTP.)
- **Cover the refusals, with a control.** A harness that only proves the happy
  path lets every check regress. Each negative case in `sso-roundtrip` is
  preceded by an otherwise-identical assertion the app must *accept*, so a
  broken harness cannot masquerade as working security.
- **Say what the stub does not prove.** See the caveat sections of
  [`docs/sso-saml.md`](sso-saml.md), [`docs/sso-oidc.md`](sso-oidc.md) and
  [`docs/google-calendar.md`](google-calendar.md).

## Async UI states

Use `AsyncSection` for new asynchronous lists and panels: loading, error and empty are distinct states.
Loading must never render the empty state, and errors should offer a retry when the caller can reload.
The component owns presentation only; fetching, state and retry behavior stay in the caller.
Choose the smallest matching `list`, `card` or `stats` skeleton variant.

## Tenant isolation: the `isolation` Playwright project (#1566)

```bash
npm run test:e2e:isolation      # = playwright test --project=isolation
```

**What it proves.** Multi-tenancy has one criterion — a signed-in member of tenant A
never sees a row belonging to tenant B — and it can only be proved against a server
that is actually enforcing it. The isolation tests written before this project could
not: `e2e/tenant-isolation.spec.ts` sets `process.env.MT_ENFORCE_ISOLATION` inside the
*Playwright* process (the app never reads that), and `e2e/org-isolation.spec.ts` calls
`orgScoped()` by hand and checks what Prisma returns. Both pass against a server that
leaks everything. This project boots its own Next server on **port 3010** with
`MT_ENFORCE_ISOLATION=true` in its env and points `baseURL` at it, so every assertion
under `e2e/isolation/` is a statement about the running application's HTTP surface.

**The default project keeps the flag off.** Around 150 specs assume the single-tenant
behaviour the flag switches off, and the flag is still un-flipped in production
(`docs/tenant-isolation.md`). So `e2e/isolation/**` is `testIgnore`d by the default
`chromium` project, and the isolation server is only started when the run asks for that
project — an ordinary `npm run test:e2e` and the CI smoke gate never pay for a second
`next start`. Three consequences worth knowing:

- `playwright test` with **no** `--project` runs the default suite only; the isolation
  project is not in the config unless it was selected (or `E2E_ISOLATION=1` is set).
- The two projects are **mutually exclusive in one run**, and asking for both
  (`--project=isolation --project=chromium`, or `E2E_ISOLATION=1 --project=chromium`)
  throws with an explanation. Each needs its own Next server started from this working
  directory, and Next has no per-port `distDir`: two of them compile into the same
  `.next/` and overwrite each other's build manifests and webpack cache, which surfaces
  as intermittent `/_next/static/chunks/*` 404s rather than as a config problem. Run them
  as two commands. `E2E_ISOLATION=1` on its own therefore means *isolation only* — the
  default project is dropped from the config, so an IDE runner or a `--grep` that selects
  an isolation spec gets exactly one server.
- `BASE_URL=… npm run test:e2e:isolation` **throws** rather than running. A deployed
  environment's flag is whatever it is (today: off), and testing enforcement against a
  server that does not enforce is worse than not testing it.

**Where it runs.** `e2e-full.yml` has an `isolation` job beside the four shards: same
4×/day cadence, same drift gate, the same shared build (one `Build app for E2E` job with
full git history hands `.next` to the shards and to this job, #3509), and its JSON report is named
`e2e-json-shard-isolation` so a red isolation run reaches the same Turkish summary email
(`E2E_EXPECTED_REPORTS` counts it as the fifth report, so a job that crashes before
writing one is caught too). Since #1568 it is **also on every PR**: the `Playwright
tenant isolation gate` job in `e2e.yml` (own MySQL, the shared build from the `build`
job (#3509), `--project=isolation`,
the same docs-only skip as the smoke shards, no path filter). It stays outside the
`@smoke` set — `@smoke` tags under `e2e/isolation/` would be unreachable anyway, the
default project ignores that folder. The leak matrix it runs is described in
[`docs/tenant-isolation.md`](tenant-isolation.md#the-leak-matrix-and-its-pr-gate-1568).

**The two-tenant fixture.** `e2e/helpers/tenants.ts` → `seedTwoTenants()` creates two
organizations (`iso-a-<stamp>` / `iso-b-<stamp>`), each with an ADMIN, MENTOR, MENTEE and
COMPANY actor and a row in every model the leak matrix probes — `Company`,
`MentorshipRelation`, `Tag`, `PipelineStage`, `InvitationToken`, `Offer`. It returns typed
handles (`tenants.orgA.company.id`, `tenants.orgB.admin`, …), `signInAsTenantActor(page,
actor)` for signing in as any of them, and a `cleanup()` that deletes everything in
foreign-key order (child rows → users → companies → organizations). Always call it from
`afterAll`. Seeding is not transactional, so a failure partway through tears down
whatever it had already created before rethrowing — a `beforeAll` that rejects never
hands the spec a `cleanup()` to call.

`PipelineStage` is the one model seeded as a **set** rather than a single row: each
tenant gets the whole canonical catalogue (`defaultPipelineStages()`), relabelled with
its own prefix. `resolvePipelineStages()` returns a tenant's rows *instead of* the
built-in catalogue as soon as one exists, so a lone custom stage would make both tenants
custom-pipeline orgs whose catalogue does not contain the stage their own relation sits
on — every board, funnel and pipeline bar renders empty, and a leak assertion against two
empty boards passes in both directions without reading a row. The keys stay canonical and
therefore identical across the two tenants (which is the point — `@@unique([orgId, key])`
allows it, and a lookup by key alone is exactly how a scoping bug shows up); only the
labels differ, so B's wording on A's board is a visible leak.

Every model the fixture seeds is enforced since #1559: `TENANT_MODELS` in
`src/lib/orgContext.ts` is the set the Prisma middleware auto-scopes, and `User`,
`Company`, `MentorshipRelation`, `Tag`, `PipelineStage`, `InvitationToken` and `Offer` are
all in it. `npm run check:tenant-models` (#1560) fails the build if a model with an
`orgId` ever falls out of that set again, so a leak found here is a regression rather than
a known gap. The eight registrations of #1559 also have their own direct-Prisma proof in
`e2e/tenant-models-registered.spec.ts` (default project): each model is read with **no**
tenant filter inside `runWithOrg()`, in both directions, which is the only assertion that
distinguishes "the middleware scoped it" from "the handler happened to filter".

**Writing a new isolation spec.** Put it in `e2e/isolation/`, seed with
`seedTwoTenants()`, and assert in **both** directions (A must not see B *and* B must not
see A) — a filter accidentally pinned to one tenant passes one direction. Do not add
`@smoke` to anything there: the PR gate runs the default project, where these specs are
excluded and would not run anyway.

## Unit tests and the coverage floor (#1599)

Pure logic — a function you can call with an object and compare the result — belongs in
`scripts/test/<name>.test.mjs`, under **Node's own test runner**. No browser, no database,
no dependency: since Node 22 the runner strips TypeScript (`--experimental-strip-types`)
and measures coverage (`--experimental-test-coverage`) on its own, so a test importing
`../../src/lib/foo.ts` costs about a second.

```bash
npm run test:unit            # every scripts/test/*.test.mjs, no coverage (~2s)
npm run test:unit:coverage   # the same, plus the per-module floor  (CI runs this)
```

### A module that imports another module (#1965)

Node's runner strips TypeScript but resolves specifiers like any ESM loader: inside
`src/lib/foo.ts`, `import … from './bar'` is an error, because in ESM the extension is
part of the specifier. Every unit-tested module happened to have no relative imports at
all until `rosterIngest.ts`, which is built *on* the shared import engine
(`./importPreview`) rather than carrying a copy of it.

The way out is `scripts/test/ts-extensionless-resolve.mjs` — a resolve hook that retries a
failed relative, extensionless specifier with `.ts`. It runs only after Node's own
resolution has failed, so it cannot mask a missing module, and it changes nothing about
how the app is compiled. Use it from the test, not from the module:

```js
import { register } from 'node:module';
register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { diffRoster } = await import('../../src/lib/rosterIngest.ts');
```

The imports have to be **dynamic** and come after `register()`: a static import is hoisted
above it and would resolve before the hook is installed.

### A module that queries Prisma (#1598)

`src/lib/prisma.ts` reuses `globalThis.prisma` when one is already there, so a test can seat
the in-memory client from `scripts/test/fake-prisma.mjs` **before** its first dynamic import
and every `prisma.<model>.<op>()` in the module graph is routed to it. No database and no
engine, and no per-module mocking either: each call is recorded in `calls`, answered by
`handlers['model.op']` when the test set one, and otherwise by a neutral default (an empty
list, `null`, `0`, `{ count: 0 }`). `$use` is recorded too, so a Prisma middleware can be
called directly. `dormant-first-contact`, `plan-gate`, `entitlements` and `org-context` are
the worked examples.

```js
const db = installFakePrisma();
const { foo } = await import('../../src/lib/foo.ts');
db.handlers['message.findMany'] = () => [{ relationId: 'r', createdAt: new Date() }];
```

What it cannot prove is the SQL: a `where` the database would reject passes here. Assert the
shape of the arguments the module sends (`db.calls`), and leave query correctness to `e2e/`.

Anything that needs a rendered page, a session cookie or a real query stays in `e2e/`
under Playwright. The one awkward case is the `e2e/*.unit.spec.ts` files (about 70 at
the time of writing — count them, don't trust this sentence): they are pure, but they were
written against Playwright's resolver for the `@/` alias, so they run in the browser suite
and **contribute no coverage**. The resolve hook above handles `@/` too (#2264), so a new
pure test belongs in `scripts/test/`, not in `e2e/`.

**#1598 decided against a third runner (Vitest).** Node already strips TypeScript and
measures coverage, so moving a spec is mechanical: `@playwright/test` becomes `node:test` +
`node:assert/strict`, `expect(a).toBe(b)` becomes `assert.equal(a, b)`, and the `@/lib/x`
imports become dynamic imports after `register()`. Move a spec when it pins a module the
coverage gate cares about. `relative-time` and `locale-dates` moved first, and that put
`relativeTime.ts` under a floor. Nobody is porting the remaining files in bulk.

### The coverage ratchet

`scripts/check-unit-coverage.mjs` runs the whole unit suite and then holds each listed
module to a **per-file line-coverage floor**. There is deliberately no repo-wide
percentage: a single number for the tree moves whenever unrelated code lands, so nobody
can act on it and it can only ever be argued down (#1591).

The rule, and it is the whole point of the file:

> **A floor goes up when a module gains tests. It is never lowered to make a PR pass.**

A PR that drops a module below its floor has deleted coverage. That is the thing the gate
exists to notice — the failing test is gone, so the suite is green and only the floor
says anything. Restore the assertions; do not edit the number. Raising a floor is a
normal, welcome diff; lowering one needs a reviewer to agree in writing that the rule
being tested no longer exists.

Each floor is the value measured on `main` when it was added, rounded **down** to the
nearest 5 and capped at 95, so the gate is green on the day it lands and a routine
refactor has a little headroom. Both numbers — floor and measured — live next to the
entry in the script, so the headroom is readable without running anything.

Two lists live in that script:

| List | What it means |
|------|---------------|
| `FLOORS` | Modules with real coverage today. Each carries a floor, the measured value, and the incident its suite pins down. |
| `AWAITING_TESTS` | The wave-0/1 modules (#1592) that still score 0% under this runner: `orgContext`, `entitlements`, `planGate`, `dormantFirstContact` — all four reach Prisma, so each needs its database-free rule extracted before it can have a suite. (`pipeline` left in #2264, `relativeTime` in #1598.) |

`AWAITING_TESTS` is a ratchet, not an allowlist — the same shape as
`PENDING_REGISTRATION` in `check-tenant-models.mjs`. It is printed on every run with a
GitHub annotation (so the PR page shows it rather than burying it in a green step), its
size is pinned by an `EXPECTED_AWAITING` literal so a seventh unfloored module cannot be
appended quietly, and the moment one of those modules *is* exercised by the node runner
the check **fails** and tells you which floor to write. That way the number lands in the
same PR as the first test, instead of months later.

**Exercised, not merely imported.** Importing a module runs its top-level code, and for a
module that is mostly constant tables that alone scores high: a test that imports
`src/lib/pipeline.ts` and asserts nothing covers 85% of its lines while calling none of
its nine functions. Promoting *that* would pin an 85% floor the ratchet then forbids ever
lowering — the gate would be certifying module loading as coverage, and the real pipeline
suite would land under a floor it already satisfied. So a module is promoted only when at
least one of its functions actually ran (a module that declares no functions at all is
judged on lines), and only when the suggested floor clears a **25% minimum** — a floor
below that can never fail while still reading as coverage on the table. A module that is
imported but not exercised is reported as `loaded, not exercised`, keeps no floor, and
**stays in `AWAITING_TESTS`**; that is a normal state for a module some other test
transitively pulls in, and it is not a failure.

Both lists are checked against the tree before the suite runs: an entry naming a file that
no longer exists fails with its own message. A rename or a deletion has to be answered in
the entry (and in `EXPECTED_AWAITING`), because otherwise a deleted module reads as "no
tests yet" forever and a renamed one reads as coverage that a refactor deleted.

The floor table is written to `$GITHUB_STEP_SUMMARY`, so a reviewer sees where every
module stands on the PR's checks page without opening the log.

## Stress / load test

`scripts/stress-test.mjs` is a dependency-free (native `fetch`) load generator. It
fires sustained concurrent GET requests at a set of public, read-only routes for a
fixed duration, then reports throughput and latency percentiles (p50/p95/p99) and the
error rate. It **exits non-zero** when any threshold is breached, so it can gate CI and
trigger the failure-email alert. It only issues side-effect-free GETs, so it is safe to
point at a live preview/production environment.

```bash
# Against local dev (start the app first with `npm run dev`)
npm run test:stress

# Against a deployed environment
BASE_URL=https://preview.interncrm.com npm run test:stress
```

### Configuration (env vars)

| Var | Default | Meaning |
|-----|---------|---------|
| `BASE_URL` | `http://localhost:3000` | Target origin |
| `STRESS_PATHS` | `/,/auth/signin,/api/health` | Comma-separated paths to hammer |
| `STRESS_CONCURRENCY` | `20` | Parallel workers |
| `STRESS_DURATION_MS` | `20000` | Test duration |
| `STRESS_WARMUP_MS` | `1000` | Ignore samples before this (skips cold-start) |
| `STRESS_TIMEOUT_MS` | `10000` | Per-request timeout |
| `STRESS_MAX_ERROR_RATE` | `0.02` | Fail above 2% errors |
| `STRESS_MAX_P95_MS` | `2000` | Fail if p95 latency exceeds this |
| `STRESS_MIN_RPS` | `0` (off) | Fail if throughput drops below this |
| `STRESS_SUMMARY_FILE` | — | If set, writes a JSON summary (used by the alert email) |

### Admin screens at scale: `scripts/seed-scale.mjs` (#1434)

The demo set has 8 candidates; a real programme has thousands. To see how the admin screens hold up,
seed a **local** database with a programme of 5 000 and open them as its admin:

```bash
npx prisma db push && node scripts/seed-scale.mjs      # SCALE_MENTEES / SCALE_MENTORS / SCALE_RELATION_EVERY
npm run build && npx next start                        # measure a production build, not next dev
# sign in as admin.scale@scale.example.test / ScalePass123!
```

It writes into its own organisation (`scale-local`), so the default org and the demo set are untouched,
and a re-run only tops the numbers up. It refuses any `DATABASE_URL` whose host is not `localhost` or
`127.0.0.1` (`isLocalOnlyTarget()` in `prisma/demoTarget.mjs`, unit-tested in
`scripts/test/demo-target.test.mjs`). There is no force flag and no database-name exception, and the
seeder is deliberately in no deploy or CI step. The names come from small lists on purpose, so the
duplicate scan meets a worst case: about 17 people per name, plus numbered near-twins.

## Nightly automation (the cron)

[`.github/workflows/stress.yml`](../.github/workflows/stress.yml) runs the stress test
on a schedule — **02:30 UTC every Monday** — and can also be triggered manually from
the Actions tab (with an optional target-URL override). It targets the URL in the
`STRESS_TARGET_URL` secret, falling back to production.

Load tests and deploys keep out of each other's way, because prod, preview, the demo and the
topic environments share one server (#4265, #4991). This holds for `stress.yml`, `k6-load.yml`
and `k6-auth-load.yml`:

- The load test waits for a running container swap
  ([`scripts/wait-for-deploys.mjs`](../scripts/wait-for-deploys.mjs)), 15 minutes at most. Then
  it runs anyway and the job summary says that it may overlap a deploy.
- A deploy job waits while a load test waits or measures
  ([`infra/server/wait-for-load-test.sh`](../infra/server/wait-for-load-test.sh)), 10 minutes at
  most. Image builds go on. A manual dispatch of a prod or preview deploy does not wait.

Both sides recognise each other by step name (`Wait for running deploys`, `Run k6…`,
`Run stress test`, `Wait for a running load test`); `scripts/test/wait-for-deploys.test.mjs`
pins the names.

If any threshold is breached, the job fails and the **"Email alert on failure"** step
sends a notification via [`scripts/send-alert-email.mjs`](../scripts/send-alert-email.mjs),
reusing the app's existing `SMTP_*` secrets. The recipient defaults to the maintainer
and can be overridden with an `ALERT_EMAIL_TO` secret. When SMTP is not configured the
script logs a GitHub Actions warning and skips (exit 0) so it never masks the underlying
failure.

### Required GitHub secrets for the alert

- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — already used by deploy.
- `ALERT_EMAIL_TO` — optional; comma-separated recipient(s) for failure alerts. Defaults to the maintainer if unset. **(new)**
- `STRESS_TARGET_URL` — optional; the env to stress. Defaults to `https://interncrm.com`. **(new)**

The same alert script can be reused by any other CI job that wants to email on failure
(e.g. adding an `if: failure()` step to `e2e.yml`).

## Load / performance test (k6)

[`k6/nightly-load.js`](../k6/nightly-load.js) walks the **public, read-only** surface of a
*deployed* environment under a staged VU ramp and fails the run when a latency, error-rate
or per-endpoint budget is exceeded. k6 is a standalone binary, **not** an npm dependency —
`npm run test:load` assumes it is on your `PATH`.

```bash
# Install k6 (Linux; see https://grafana.com/docs/k6/latest/set-up/install-k6/ for other OSes)
curl -fsSL https://github.com/grafana/k6/releases/download/v1.8.1/k6-v1.8.1-linux-amd64.tar.gz \
  | tar -xz --strip-components=1 -C ~/.local/bin

BASE_URL=https://preview.interncrm.com npm run test:load   # ~6m00s, the real ramp
K6_SMOKE=1 K6_PEAK_VUS=3 npm run test:load                # ~40s, "does my script still parse"
```

`K6_SMOKE=1` is a **script check, not a measurement** — the sample is far too small to judge
an environment by, and a run that short may not reach the 1-in-6 `health_db` probe, which
legitimately fails its `count>0` threshold.

### Configuration (env vars)

| Var | Default | Meaning |
|-----|---------|---------|
| `BASE_URL` | `https://preview.interncrm.com` | Target origin. Preview, not prod, so a reflexive `npm run test:load` cannot ramp the live site |
| `K6_PEAK_VUS` | `20` | Peak virtual users; the ramp's intermediate steps scale with it. Clamped to 1–50 |
| `K6_SMOKE` | — | `1` collapses the ramp to ~40s (script check only) |
| `K6_SUMMARY_FILE` | `k6-summary.json` | Where `handleSummary` writes the machine-readable summary |

### The ramp

`30s → 5 VU · 1m @ 5 · 30s → 15 · 2m @ 15 · 30s → 20 · 1m @ 20 · 30s → 0` — 6m00s of stages and
~10 req/s at peak. Peak 20 VU is deliberately *below* the 25 concurrent `stress.yml` has run
against production since 2026-07: what k6 adds here is **duration and shape**, not depth.

### Endpoint mix

Every request is `GET`, anonymous, and tagged `{ ep: <name> }` so it gets its own budget.

| `ep` tag | Path | Frequency | Why it is in the mix |
|----------|------|-----------|----------------------|
| `landing` | `/` | every iteration | The heaviest safe GET (SSR + published stories + cached public stats) and the page every visitor sees |
| `signin` | `/auth/signin` | 1 in 2 | SSR with zero Prisma — if this is slow, the Node process itself is saturated |
| `features` | `/features` | 1 in 3 | Rendered from the in-process feature catalogue, no DB |
| `stories_api` | `/api/public/stories` | 1 in 3 | Small JSON, one Prisma read |
| `health` | `/api/health` | 1 in 4 | Liveness. Costs four `EmailLog` queries unless `HEALTH_TOKEN` is set on the server |
| `health_db` | `/api/health?db=1` | 1 in 6 | The above plus a `SELECT 1` round-trip to MySQL |

### Thresholds

Each one carries its reasoning as a comment in `options.thresholds`. The two aggregate limits
deliberately match the ones production has been held to since `stress.yml` shipped.

| Metric | Limit | Why |
|--------|-------|-----|
| `http_req_failed` | `rate<0.02` | Same 2% as `STRESS_MAX_ERROR_RATE`. Carries `abortOnFail` (after a 1-minute grace) so a genuinely dead target stops the run early |
| `http_req_duration` | `p(95)<2500`, `p(99)<5000` | p95 mirrors `STRESS_MAX_P95_MS`; p99 gets 2× headroom so a fat tail shows without a single outlier firing |
| `http_req_waiting` | `p(95)<2000` | TTFB isolates server think-time from transfer |
| `checks` | `rate>0.98` | A wrong status (unexpected redirect, 503). One check per request, so this is ~1 − the error rate; at `0.99` it would silently replace the 2% error budget with a 1% one |
| `http_req_duration{ep:health}` | `p(95)<800` | Budgeted for the un-tokened detail path; ~50ms once `HEALTH_TOKEN` is set |
| `http_req_failed{ep:health}` | `rate<0.01` | The liveness probe failing is an outage — the tightest budget here. Not tighter: a run makes ~220 health requests, so `0.005` would mean "at most one failed probe all night" |
| `http_req_failed{ep:*}` | `rate<0.02` | Every other endpoint carries the aggregate error budget individually, so one broken path cannot hide behind five healthy ones |
| `http_req_duration{ep:health_db}` | `p(95)<1000` | Health plus one MySQL round-trip |
| `http_req_duration{ep:landing}` | `p(95)<2000` | Heaviest page, most generous page budget |
| `http_req_duration{ep:signin}` | `p(95)<1500` | No DB work at all |
| `http_req_duration{ep:features}` | `p(95)<1500` | No DB work at all |
| `http_req_duration{ep:stories_api}` | `p(95)<1200` | One small read |
| `http_reqs{ep:*}` | `count>0` | Asserts each endpoint was actually exercised — a path that silently drops out of the mix would otherwise look green |

Per-endpoint budgets are tighter than the aggregate *because they are allowed to be*: holding
`/auth/signin` to the landing page's 2500ms would make it untestable.

#### Measured baseline (2026-08-26, production, 1 VU)

The budgets above were set by reasoning about what each endpoint does, then sanity-checked
against an unloaded production baseline. They are **not** derived from a loaded run, so treat
the first few nightly results as calibration rather than as a verdict:

| `ep` | baseline p95 | budget | headroom |
|------|--------------|--------|----------|
| `health` | 156ms | 800ms | 81% |
| `stories_api` | 164ms | 1200ms | 86% |
| `signin` | 539ms | 1500ms | 64% |
| `features` | 677ms | 1500ms | 55% |
| `landing` | 777ms | 2000ms | 61% |

Roughly 2–6× baseline. That is deliberate: latency at 20 VU is higher than at 1 VU, and a
budget with no room for the load the test itself applies would fire every night. If the real
nightly numbers land far from these, move the budgets — and say so in the comment next to them.

### Safety rules (these are hard constraints)

A k6 script in this repo points at a **live, shared environment**, so:

- **GET only.** No `POST`/`PUT`/`PATCH`/`DELETE`, ever. Nothing may mutate a row.
- **No authentication.** No login (bcrypt is deliberately expensive, and the failed-login
  bucket would lock the runner's IP out), no session cookie, no API key.
- **No endpoint** that sends email, calls an AI provider, polls IMAP, talks to Google/JaaS, or
  increments a counter (so: never `/api/profile-view`).
- **No rate-limited route.** All VUs share one source IP, hence one rate-limit bucket —
  `/api/public/stats` (60 / 10 min) and `/api/v1/*` (120 / min) are excluded on purpose. A 429
  in a report means the mix drifted, not that the app is unhealthy.

These rules bind `k6/nightly-load.js`, which targets production. The two **demo-only**
scenarios below are the deliberate exception to the first two rules and nothing else.

### The demo-only scenarios: authenticated, write and SSE load (#1612)

`k6/authenticated-load.js` and `k6/sse-load.js` sign in and write, so they may only ever
target the public demo (its own database, published credentials, wiped at 02:00 and 14:00 UTC —
[`docs/DEMO.md`](DEMO.md)). `k6/lib/demoTarget.js` holds the guard: `setup()` throws for any
host that is not `demo.interncrm.com` (a local dev server only with `K6_ALLOW_LOCAL=1`), so the
run aborts before any VU starts — `BASE_URL=https://preview.interncrm.com k6 run
k6/authenticated-load.js` exits 107 without a request.

| Scenario | Phases (tag `ep`) | Notes |
|---|---|---|
| `authenticated-load.js` | `auth` (12 sign-ins in `setup()`, one per demo account), read (`portal`, `messages_page`, `mentor_home`, `relations_api`, `admin_board`), write (`message_post`, `interaction_post`) | `POST /api/messages` is limited to 60/min per IP, so its write runs at a **fixed arrival rate of 30/min** — half the bucket. Peak read VUs default 10, clamped to 30. Summary: `k6-auth-summary.json` |
| `sse-load.js` | `auth`, `sse_stream`; custom `sse_ready` (Rate), `sse_heartbeat_drift_ms` (Trend), `sse_heartbeat_intervals` (Counter) | Holds `K6_SSE_CONNECTIONS` (default 24, ≤ 6 per account × 12 accounts) streams for `K6_SSE_HOLD_SECONDS` (default 130). The stream route accepts `?maxSeconds=` (5 s…30 min, can only shorten) so k6 can read the whole body, and stamps each heartbeat `: ping <epoch ms>` so drift is measured from the server's own clock. Its aggregate `http_req_duration` is the hold time by construction — read `http_req_waiting{ep:sse_stream}` for setup time. Summary: `k6-sse-summary.json` |

Smoke (`K6_SMOKE=1 K6_PEAK_VUS=3`) runs each in about a minute. Against a local `npm run dev`
(`npm run seed:demo` first, `K6_ALLOW_LOCAL=1`) the scripts work end to end but the latency
budgets mean nothing — dev compiles on first hit.

`.github/workflows/k6-auth-load.yml` runs both at 01:20 UTC (clear of the 23:40 anonymous run
and before the 02:00 demo reset that wipes the written rows), one after the other, with their
own artifacts; red opens the `k6-auth-load` `ci-alert` issue and sends a best-effort mail per
summary through `scripts/k6-report-email.mjs`.

### The nightly cron and the alert

[`.github/workflows/k6-load.yml`](../.github/workflows/k6-load.yml) runs the scenario at
**23:40 UTC daily** (01:40 Europe/Berlin CEST, 02:40 Europe/Istanbul) against
`STRESS_TARGET_URL` — the same secret `stress.yml` uses — falling back to production. A manual
`workflow_dispatch` takes a target URL and a peak-VU override.

There is **no drift gate** here, unlike `e2e-full.yml` and the deploy workflows: those skip a
scheduled firing when the commit has not changed, because re-testing the same code repeats the
same verdict. A load test measures the *environment*, and an environment degrades (a full disk,
a bloated table, a noisy neighbour) without any commit changing.

**Green sends nothing.** Silence is the "all fine" signal. On red,
[`scripts/k6-report-email.mjs`](../scripts/k6-report-email.mjs) sends a Turkish breach report:
which thresholds broke with *actual vs limit*, the run totals, and a per-endpoint table
(requests, p95, p99, error %). Set the repository **variable** `K6_REPORT_MODE=always` for a
green summary too.

The verdict comes from the summary artifact, **not** from k6's exit code — deliberately, so
that "k6 crashed before it wrote anything" is red with its own subject line rather than silence.
Preview an email without SMTP:

```bash
# K6_REPORT_MODE=always matters here: without it a green summary is skipped
# silently (which is the whole point in CI) and you see no preview at all.
K6_REPORT_DRY_RUN=1 K6_REPORT_MODE=always \
  K6_SUMMARY_FILE=k6-summary.json node scripts/k6-report-email.mjs
```

### Required GitHub secrets / variables

- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — already used by deploy.
- `ALERT_EMAIL_TO` — optional; defaults to the maintainer.
- `STRESS_TARGET_URL` — optional; shared with `stress.yml`. Defaults to `https://interncrm.com`.
- `K6_REPORT_MODE` — optional repository *variable*; `always` to get green summaries too.

### Adding a new k6 test

Writing one is **expected** when a change puts real load on a surface the nightly mix does
not cover.

1. Create `k6/<name>.js`. **Keep it `.js`.** A `.ts` file here is picked up by
   `tsconfig.json`'s `**/*.ts` include and `npx tsc --noEmit` fails on the missing `k6/*`
   module types — that is deliberate, so the rule enforces itself rather than relying on
   anyone remembering it.
2. Export `options` with your `scenarios` and `thresholds`, and a default function.
3. **Tag every request** `{ ep: '<name>' }` and give each tag a
   `http_req_duration{ep:…}` budget plus a `http_reqs{ep:…}: ['count>0']` line — a tagged
   sub-metric only appears in the JSON summary when a threshold references it, and the alert
   email builds its per-endpoint table from exactly those sub-metrics.
4. **Every stat a threshold names must also be in `options.summaryTrendStats`.** k6 evaluates
   the threshold either way, but the summary only carries the stats listed there, so a
   `p(99)<…` breach on k6's default trend stats reaches the email with no number attached.
   Copy the list from `nightly-load.js`.
5. Reuse the `handleSummary` shape from `nightly-load.js` so the same reporter can read it.
6. Stay inside the safety rules above.
7. Validate in under a minute: `K6_SMOKE=1 K6_PEAK_VUS=3 BASE_URL=http://localhost:3000 k6 run k6/<name>.js`,
   then `npm run check:k6` (a `k6 archive` parse of everything in `k6/`).
8. Wire it up in **its own workflow**, modelled on `k6-load.yml`. Do *not* add a second
   `k6 run` step to `k6-load.yml`: it hardcodes one summary filename in three places (the run
   step's env, the artifact path, and the reporter's input), so a second scenario would
   overwrite the first one's summary and the nightly email would silently describe only the
   last one to finish.
9. Add a row to the tables above.

**Nothing in `k6/` is linted or typechecked** — `next lint` only visits `src/`, and
`tsconfig.json`'s `include` lists only `*.ts|tsx`, so a `.js` file there is invisible to
both. That is what `npm run check:k6` is for: it runs `k6 archive`, which bundles and
evaluates the init context (catching syntax errors, bad imports, invalid `options` keys and
thresholds naming a metric that does not exist) without issuing a single request. CI runs it
on every PR, so a typo fails the PR instead of surfacing at 23:40 UTC as a "the load test
crashed" email.

### If `ep:health` goes red first, look here

`/api/health` runs four `EmailLog` queries per request when `HEALTH_TOKEN` is unset on the
server, and one of them is `findFirst({ where: { status: 'FAILED' }, orderBy: { createdAt:
'desc' } })`. That query used to be the documented landmine here: `EmailLog` had single-column
indexes on `status` and `createdAt` only, so on an append-only ledger MySQL had to filesort the
FAILED set or walk `createdAt` backwards past every non-FAILED row. **Defused in #1608:**
`EmailLog` now carries `@@index([status, createdAt])`, which serves that lookup directly. The
four queries still run, so if `ep:health` goes red, check the slow-query log first
(`DB_SLOW_QUERY_MS`, [docs/observability.md](observability.md)); setting `HEALTH_TOKEN` on the
server still removes the whole detail path from the anonymous probe.

The job-queue counters added in #1674 deliberately did **not** join that bill: they are read
only for a caller who asks for them with `?jobs=1` **and** has proved who they are — a
matching `HEALTH_TOKEN` or an ADMIN session. Note that this is a *stricter* gate than the
detail block above it: the detail block is fail-open when `HEALTH_TOKEN` is unset (the deploy
drift gate parses `sha` out of it), while the counters fail closed, because nothing automated
parses them and an un-tokened server would otherwise answer any anonymous `?jobs=1` with the
queue's depth and three extra queries. So the anonymous mix (`ep:health`, `ep:health_db`)
issues exactly the queries it issued before. Anything added to `/api/health` from here on
should follow the same shape — opt-in, and gated on `access.verified` unless a deploy gate
genuinely needs it — and `e2e/job-queue-dlq-alert.unit.spec.ts` asserts it for the counters by
reading the route's source.

## OS accessibility media preferences

Three user preferences the browser exposes as media features are **supported and
tested** (#2045). Before that work a repo-wide grep for them returned zero hits in
`src/` and `e2e/`, and axe never noticed — it scans one rendering, with no preference
emulated, so a clean baseline said nothing at all about any of this.

| Media feature | What the app does | Where |
|---------------|-------------------|-------|
| `prefers-reduced-motion: reduce` | Blanket `animation-duration`/`transition-duration` collapse on `*, *::before, *::after`, plus `scroll-behavior: auto`. Behaviour is untouched: the mobile drawer still opens and closes, it just arrives instantly. Skeleton placeholders (whose only affordance is the pulse) switch to a static fill + inset ring. The two *scripted* scrolls (message thread → newest bubble, project editor → its form) ask in JS, because an explicit `ScrollOptions.behavior` beats any CSS `scroll-behavior`. | `src/app/globals.css` (media-preference block at the end of the file), `src/components/ui/Skeleton.tsx`, `src/lib/motion.ts` |
| `prefers-contrast: more` | Hairline borders (`border-gray-100/200`, `divide-gray-50/100`) and secondary text (`text-gray-400/500`) are re-tinted through the same flat-utility remap the dark-mode layer uses — every rule duplicated for `html.dark`, because the dark layer scores (0,2,0) and would otherwise swallow a bare utility selector. | `src/app/globals.css` |
| `forced-colors: active` (Windows High Contrast) | The focus ring names the system `Highlight` colour instead of a hardcoded `#2563eb`; `forced-color-adjust: none` is applied **only** to the `/account` accent swatches, where the fill *is* the content; badges get an inset outline and board drop targets a `Highlight` outline, so no state is carried by background colour alone. | `src/app/globals.css`, `src/components/ui/Badge.tsx`, `src/components/AccountSettings.tsx`, `src/app/{admin,mentor}/board/page.tsx` |

Everything lives inside its media query, so a user who has set no preference gets the
default light and dark themes byte-for-byte unchanged — which is also why the axe
baseline (`e2e/a11y-baseline.json`, empty across 18 keys) is unaffected.

### How to test them

`e2e/a11y-media-preferences.spec.ts` is the regression net. Playwright emulates all
three:

```ts
await page.emulateMedia({ reducedMotion: 'reduce' });
await page.emulateMedia({ contrast: 'more' });
await page.emulateMedia({ forcedColors: 'active' });
```

`emulateMedia` **merges** into what is already emulated, so a loop over several
preferences must spell out all three keys (`null` resets one) or the second iteration
is silently "reduced motion AND high contrast".

The spec asserts: the drawer's computed `transition-duration` is effectively zero yet
`data-open` still flips both ways; a frozen skeleton is still drawn; a keyboard focus
ring is still visible under forced colors; the accent swatches keep six distinct fills;
and neither the landing page nor a signed-in page scrolls sideways under any of the
three. It is **not** `@smoke` — it runs in the scheduled full suite.

Run just this file:

```bash
npx playwright test e2e/a11y-media-preferences.spec.ts
```

By hand, in Chrome DevTools: **Rendering** panel → *Emulate CSS media feature
prefers-reduced-motion / prefers-contrast / forced-colors*.

Two things the spec deliberately does **not** cover, so nobody goes looking for them:
the JS side (`prefersReducedMotion()` / `scrollBehavior()` in `src/lib/motion.ts`)
would need a seeded conversation and a thread long enough to scroll to assert anything
real, and the *visual* result of `prefers-contrast: more` is a colour judgement, not a
threshold — the spec only proves the layout survives it.

VPAT rows (#2037) can cite this section for WCAG 2.3.3 (Animation from Interactions),
1.4.11 (Non-text Contrast) and 2.4.7 (Focus Visible) under forced colors.

## Affected specs on a PR (#4312)

A PR runs the core `@smoke` files. That subset cannot see a change that breaks the spec of the
very screen it changes, so such a change merged green and went red on `main`: #4251 added a help
button to a card whose spec says "no button here", and #4264 added a second select to a form that
two specs addressed by role. `scripts/affected-specs.mjs` closes that gap. It reduces the diff to
what a spec can name (test ids, URLs, imported modules, removed copy), ranks the specs that name
it, and the two smoke shards run the best 80 files, all tests of each file.
Replayed on those two PRs it picks all three specs that broke.

- `node scripts/affected-specs.mjs --base origin/main` prints the list; the reasons go to stderr.
- A token that more than 40 specs name (a shell id) and a module that more than 15 files import
  (a UI primitive) pick nothing on their own. A changed text file (`src/i18n/messages/`) counts as the
  dictionary, and copy that only moved to another file is not "removed copy". What went over the cap is printed in the job log.
- It is a heuristic on top of the gate. The push to `main` still runs all of `@smoke`, and the
  scheduled suite still runs everything.

## Flaky tests: quarantine, history, fix-or-delete (#1610)

A red run means something, or every gate in this file is worth nothing. The standing advice
used to be "re-run it", which teaches everybody to read red as noise. Instead:

- **Quarantine explicitly.** Tag the test `@quarantine` and put the note directly above it:

  ```ts
  // quarantine: #1234 until 2026-11-27 — races the session poll on a cold server
  test('…', { tag: '@quarantine' }, async ({ page }) => { … });
  ```

  `playwright.config.ts` leaves every `@quarantine` test out of every gating run (the `@smoke`
  PR gate and the scheduled shards), in one place, so no workflow can forget a flag. The
  scheduled full suite runs the quarantined set again in a **non-gating** step
  (`E2E_QUARANTINE=only npx playwright test --pass-with-no-tests`). A quarantined test still
  runs and still reports, but it no longer decides the colour of the run.
- **On a deadline.** `npm run check:quarantine` (CI) fails a quarantine with no issue link, an
  expiry that has passed, or one more than **30 days** out. At the expiry the test is **fixed**
  (and the tag removed) or **deleted**. Moving the date to get past this check breaks the rule.
- **A green gate that needed a re-run is a bug report, not a pass.** Playwright retries once in
  CI (`retries: 1`). Do not raise that: retries hide flakes. The retry is recorded instead.
- **Reliability history.** After every scheduled full run, `scripts/e2e-reliability.mjs record`
  appends one line per run to `history.jsonl` on the data-only `test-history` branch: every
  test's status (first-try pass, flaky = passed on the retry, fail, skip), retries and duration,
  with quarantined tests marked. It keeps the last 200 runs. It is a branch because artifacts
  expire after 7 days and the cache gets evicted. `… report` reads it back: first-try pass
  rate per test over the last 40 runs, least reliable first. The top 10 go into the job summary,
  the `ci-alert` issue and the failure e-mail. Locally:
  `git fetch origin test-history && git show origin/test-history:history.jsonl > /tmp/h.jsonl && npm run test:e2e:reliability -- --history /tmp/h.jsonl`.
  Each failed or flaky entry keeps the start of its error, and the report shows the latest one per test, so
  a flake can still be read after its run and artifacts are gone.
- **The two usual causes are handled for every spec** (#4311). `e2e/support/test.ts`, which
  `e2e/tsconfig.json` puts behind the name `@playwright/test`, makes each navigation wait for
  React's streamed second copy to go and for the page's buttons to be hydrated, and closes the
  contexts a test left open. `e2e/navigation-settle.spec.ts` fails if that mapping is lost.
  `scripts/test/e2e-async-predicate.test.mjs` refuses `waitForFunction(async …)`, which resolves
  at once instead of waiting.

## Scheduled full E2E summary email

The scheduled full suite (`e2e-full.yml`, about every 5 hours while `main` moves, 4-way sharded) sends a **Turkish
summary email after every run** via
[`scripts/e2e-report-email.mjs`](../scripts/e2e-report-email.mjs): on green a
`✅ … 238/238 test geçti` heartbeat with the run stats (toplam/geçen/başarısız/flaky/
atlanan, süre); on red the failing tests with file, title, and error snippet. The
script aggregates the per-shard Playwright JSON reports and flags a shard that crashed
before writing its report (`E2E_EXPECTED_REPORTS`). Recipients come from
`ALERT_EMAIL_TO`; set the repository **variable** `E2E_REPORT_MODE=failures` to switch
back to red-only alerts.

## How a red scheduled net reaches a person (#2322)

Every scheduled safety net is **silent when green**: `e2e-full`, `k6-load`, `stress`,
`backup-verify`, `mysql-watchdog`, `runner-watchdog`, `release-compact` and the deploys. So a broken alert
channel looks exactly like a healthy repo.

**Root cause of the silent e-mails.** None of the e-mail alerts can leave a GitHub-hosted
runner. The SMTP connect dies on `ETIMEDOUT` at `CONN` after about two minutes. That is a
network-reachability failure: it is not auth (auth is never reached), and it is not an empty
secret (an unset `SMTP_HOST` fails fast on localhost with `ECONNREFUSED`). The production box
does reach the relay. Mail from the app works, so the secret's host and port are what the
hosted runners cannot reach.

**The alert of record is a GitHub issue.** Every net runs the same script, so none of them
depends on SMTP:

| Net | `ALERT_KEY` | Signature (one comment per change) | Closed by |
|---|---|---|---|
| `e2e-full.yml` | `e2e-full` | commit sha | the next green run |
| `e2e.yml` (push to `main` only) | `e2e-main` | commit sha | the next green push |
| `ci.yml` (push to `main` only) | `ci-main` | commit sha | the next green push |
| `k6-load.yml` | `k6-load` | UTC day | the next green night |
| `k6-auth-load.yml` | `k6-auth-load` | UTC day | the next green night |
| `stress.yml` | `stress` | UTC day | the next green run |
| `backup-verify.yml` | `backup-verify` | UTC day | the next green check |
| `mysql-watchdog.yml` | `mysql-watchdog` | UTC day (it runs every 10 min) | the next green check |
| `runner-watchdog.yml` | `runner-watchdog` | UTC day + condition (stalled / unreachable / missing / restart failed) | the next healthy run (OK, BUSY or nothing stuck) |
| `release-compact.yml` | `release-compact` | UTC day | the next green compaction |
| `deploy-prod.yml` / `deploy-preview.yml` | `deploy-prod` / `deploy-preview` | the deployed sha | the next deploy that ran green (a drift-gate no-op touches nothing) |

- [`scripts/ci-alert-issue.mjs`](../scripts/ci-alert-issue.mjs) `red|green`, keyed by
  `ALERT_KEY`. There is **one open issue per net**, labelled `ci-alert` and found by a
  hidden `<!-- ci-alert: key=… -->` marker, never by its title. A red run opens it or
  refreshes it in place. It comments only when `ALERT_SIGNATURE` moves, so a broken commit
  re-tested 4×/day pings once. A new issue `cc`s the maintainer, which makes its creation a
  notification.
- The e2e-full and e2e-main issues **name the failing tests** (`scripts/e2e-failing-list.mjs`: `file:line — title`, after retries; at
  most 30). They are read from the shards' JSON reports, so the reader doesn't have to dig
  through four artifacts. If no report holds a failure, the issue says a shard probably
  crashed first.
- The issue step runs **before** the e-mail, so a hanging SMTP connect cannot starve it. It
  is `continue-on-error`, and the script itself never fails the job. The only permission it
  needs is `issues: write` on the job's own `GITHUB_TOKEN`: no secret, no port.
- The e-mail steps stay, but as best effort: `timeout-minutes: 3` and `continue-on-error`.
  So the dead relay no longer adds a second red job, two minutes long, to every red run. If
  the relay becomes reachable from hosted runners again, they start delivering with no
  change needed.
- `release-compact.yml` also keeps its narrower "the PR could not be opened" issue
  (`scripts/release-compact-alert.mjs`, #2323), which names the manual step. Uptime keeps its
  own transition issues (`uptime.yml`).

**To test it:** the pure rules are unit-tested (`scripts/test/ci-alert-issue.test.mjs`).
For the real thing, run `stress.yml` by hand (`workflow_dispatch`) with a `base_url`
that cannot answer, e.g. `https://127.0.0.1:9`. That run must open a `ci-alert` issue
keyed `stress`, and the next normal run must close it. The e2e-full path has already been
exercised by real red runs (e.g. #2972).

## Merge queue: two green PRs that break `main` together

A PR's checks run against `main` as it was at the push. `.github/workflows/merge-queue.yml` runs
lint, types, every static check, the unit tests and the demo seed once more on the code the merge
produces, and answers the two required checks (`Playwright smoke`, `Forbidden terms (PR)`) for the
queue. It does nothing until branch protection on `main` has **Require merge queue**; that switch is the
maintainer's. With it on, auto-merge puts a green PR into the queue instead of merging it, and a red
combination takes the PR out of the queue and leaves `main` as it was. A new required check needs a job
of the same name in that file, or every merge waits for it.

## Demo-seed fidelity gate (#2063)

The demo seed (`prisma/seed-demo.mjs`) is the only data most people ever see: the
public demo, every per-PR topic environment at `pr<N>.interncrm.com`, and every new
contributor's local box. The failure mode this gate exists for is not a crash — a
feature ships, nobody adds a matching block to the seeder, and its screen renders
*perfectly* and *empty* in all three places. Nothing goes red; the first person to
notice is whoever is mid-demo.

`scripts/demo-fidelity.json` declares, per screen, how many rows the seed must
produce. `npm run check:demo-fidelity` counts them with Prisma, prints a
`model / expected / actual` table, and exits 1 naming both the **screen** and the
**owning issue** for every shortfall. CI runs it in the `demo-fidelity` job in
`ci.yml`, which spins up a throwaway MySQL and does
`prisma db push` → `prisma db seed` → `npm run seed:demo` → the check.

It refuses any `DATABASE_URL` the demo seeder itself would refuse, using the *same*
predicate — `prisma/demoTarget.mjs`, imported by both. Counting is read-only, but a
manifest tuned to synthetic data says nothing about a real database, and pointing it
at prod would be a PII read. Never fork that predicate: two copies that can disagree
are not a guard. `scripts/test/demo-target.test.mjs` covers it.

### The demo set is TWO tenants (#2443)

`npm run seed:demo` seeds two organizations, not one:

| Organization | `vertical` | Sign in as | What it shows |
|---|---|---|---|
| `default` | INTERNSHIP | `admin.demo@demo.example.com` | mentors, mentees, the canonical pipeline, projects, weekly reports |
| `demo-marketing` | MARKETING | `admin.marketing@demo.example.com` | thirty German merchant accounts on the `MARKETING_FUNNEL` stage set, owned by three account managers |

Both share the `DemoPass123!` password and the `@demo.example.com` namespace. The
marketing half lives in `prisma/seed-demo-marketing.mjs` and follows
[`docs/marketing-vertical/pipeline-record.md`](marketing-vertical/pipeline-record.md):
the account is a `Company`, the funnel record a `MentorshipRelation`
(`mentorId` = owner, `menteeId` = the lead person), and its stage history plain
`StatusChange` rows — back-dated, so stage ageing and the cohort curves have a shape
to draw rather than thirty records that all moved this morning.

Two things there are worth knowing before editing it. Its stage list is a **plain-ESM
mirror** of the shipped preset, because the seeder runs inside the runtime image
(`node:20-slim`, which carries `prisma/` but no `src/`) and so cannot import
`defaultTemplateForVertical()`; `scripts/test/marketing-demo-tenant.test.mjs` compares
the two and fails `npm run test:unit` the moment they disagree — the same arrangement
as `prisma/skill-split.mjs` ↔ `src/lib/skills.ts`. And it runs **last** in `main()`,
after everything that hangs off `demoRelations`, so the internship oversight story
(weekly reports, evaluations, placements) is never stapled onto a marketing record of
a vertical that has neither capability.

### The manifest is a ratchet

Each entry carries two numbers:

- **`minRows`** — the *enforced* floor, set to what the seeder produces **today**.
  A count below it fails the build. So coverage can go up and never quietly back down.
- **`target`** — how many rows the screen needs to stop reading as empty.

A row where `minRows < target` is reported as **pending**, with its owning issue, on
every single run. That is deliberate: the screens that still have zero seed coverage
(requisitions, interview requests, offers, panels, company interest, weekly reports,
mentor questions, documents, `SOURCE` users — owned by **#2062** and **#1419**) stay
listed and visible instead of being dropped from the manifest to make the table look
tidy. Run with `DEMO_FIDELITY_STRICT=1` to enforce `target` as well; that is how the
owning issue verifies its own seeding before raising `minRows`.

### How to add a screen to the demo-fidelity manifest

Do this in the **same PR** that ships the feature, the same way a user-visible feature
gets a `src/lib/features.ts` entry and a release fragment.

1. **Seed the rows** in `prisma/seed-demo.mjs`. Keep it idempotent and namespaced
   (`@demo.example.com` emails, "Demo" in names) like everything else there.
2. **Add an entry** to the `entries` array in `scripts/demo-fidelity.json`:
   ```json
   {
     "model": "WeeklyReport",
     "minRows": 4,
     "target": 4,
     "screen": "/weekly-reports — mentee weekly reporting",
     "issue": "#1419"
   }
   ```
   - `model` must match a model name in `prisma/schema.prisma`. The checker resolves it
     against the Prisma client and **hard-fails on a name it cannot find** — a typo here
     would count nothing and pass silently, which is the exact bug this gate prevents.
   - `screen` is what a reviewer reads in the failure message. Give the route(s), not
     the model name again.
   - `issue` is who to talk to when it goes red.
   - Optional `where` (a Prisma filter) plus `label` narrows the count — that is how the
     `SOURCE`-role user row works: `"where": { "role": "SOURCE" }`.
3. **Set `minRows` honestly.** It is the count the seeder actually produces, not an
   aspiration. If you cannot seed the screen yet, still add the row with `minRows: 0`,
   a real `target`, and the issue that will close the gap — it will list as pending on
   every run. Do **not** omit the row; an absent screen is exactly the silence this
   gate replaces.
4. **Verify locally** against a scratch database (see the top of this file / the
   security playbook for standing one up):
   ```bash
   npx prisma db push && npx prisma db seed && npm run seed:demo
   npm run check:demo-fidelity
   ```
   Then delete your new seed block and re-run against a fresh database — if the checker
   does not go red, the entry is not wired to anything.
## Accessibility regression gate (axe)

[`e2e/a11y-scan.spec.ts`](../e2e/a11y-scan.spec.ts) runs `@axe-core/playwright` over the
app against WCAG 2.0/2.1/2.2 A+AA and compares each page's *critical* and *serious*
counts with the frozen [`e2e/a11y-baseline.json`](../e2e/a11y-baseline.json). It carries
no `@smoke` tag, so `e2e.yml` runs it as **its own step** on every PR — the smoke set
stays small while the gate still blocks. The human-readable report is
[`docs/a11y-audit.md`](a11y-audit.md); both files are regenerated together:

```bash
A11Y_UPDATE_BASELINE=1 npx playwright test e2e/a11y-scan.spec.ts
```

**Coverage** — fifteen pages, each scanned twice (light, then `#dark` with a full reload,
never by pasting `.dark` onto an already-rendered page):

| Context | Pages |
|---|---|
| public | `/`, `/auth/signin`, `/apply/:mentorId` |
| mentee | `/portal`, `/portal/profile`, `/messages`, `/notifications` |
| mentor | `/mentor`, `/mentor/mentees`, `/mentor/board` |
| admin | `/admin`, `/admin/candidates`, `/admin/board`, `/admin/settings` |
| company | `/company` |

The six non-portal screens were added in #2043, on the shared
`seedMenteeWithRelation()` fixture in [`e2e/helpers/db.ts`](../e2e/helpers/db.ts) — a real
mentor ↔ mentee relation with a company, a goal, an interaction and an upcoming meeting.
That fixture is the point: a board with no cards, or an inbox with no threads, scans clean
and proves nothing, so a board scan asserts a `board-card` is visible *before* axe runs.
Add a page by extending the list in the matching context, not by seeding a second fixture.

**Never widen the baseline silently.** A regenerate that raises a count prints
`⚠️ This regenerate WIDENS the accessibility baseline` and repeats the list in the report
header; each widened key must be fixed or justified in the PR body (#1333 is the run where
a quiet widening got in). A dynamic route is keyed separately from its URL — `/apply/:mentorId`
— so a fresh fixture's id cannot invent a new baseline entry on every run.

## Accessibility media preferences (#2045)

The browser reports three OS-level accessibility settings, and the app honours all
three. The rules live in one block at the **end of `src/app/globals.css`** (last, so
they win on source order over the `html.dark` / `html[data-accent]` layers above),
and `e2e/a11y-media-preferences.spec.ts` asserts them — **not `@smoke`**, so they run
in the scheduled full suite. Cite this section for the VPAT rows.

| Media feature | What the app does | How it is tested |
|---|---|---|
| `prefers-reduced-motion: reduce` | Blanket near-zero `animation-duration` / `transition-duration` on `*` — the mobile drawer, `animate-pulse` skeletons, `animate-spin` spinners, `animate-ping` and every `transition-*`. State changes still happen instantly (the drawer still opens and closes); nothing listens for `transitionend`. Programmatic smooth scrolling passes `behavior` as an argument, which CSS cannot override, so those call sites go through `scrollBehavior()` in [`src/lib/motion.ts`](../src/lib/motion.ts). | `page.emulateMedia({ reducedMotion: 'reduce' })` — computed `transition-duration` is effectively zero, and the drawer's bounding box still moves on open/close |
| `prefers-contrast: more` | Gray borders (`border-gray-100/200/300`, the `divide-*` rules) darken and secondary text (`text-gray-400/500`) lifts to gray-700; dark mode gets its own values because `html.dark .border-gray-200` outranks the bare utility. The focus ring goes to 3px. | `page.emulateMedia({ contrast: 'more' })` — the computed border and text colours are measurably darker than the default |
| `forced-colors: active` (Windows High Contrast) | The focus ring is restated as `outline: 3px solid Highlight !important` (the accent rule outscores a bare `a:focus-visible`); the accent swatches — the one place the colour *is* the information — opt out with `forced-color-adjust: none` via `[data-accent-swatch]`; badges gain a border so a pill flattened to Canvas-on-Canvas still reads as one. | `page.emulateMedia({ forcedColors: 'active' })` — after a `Tab`, the focused element still has a solid outline ≥ 2px |

Each test also re-runs the no-sideways-scroll rule, since a preference that changes
border widths or text size can push a layout past the viewport.

**When adding UI**: a new animation needs nothing (the blanket rule covers it), but a
new element whose *state* is carried by background colour alone needs a border, an
icon or text as well — that is the one thing `forced-colors` cannot rescue.

## The three WCAG categories axe cannot reach (#2047)

An empty axe report is a clean *automated* scan, not an AA claim. Three criteria are
structurally out of a scanner's reach, and each has its own procedure here. Cite this
section, and [`docs/a11y-audit.md`](a11y-audit.md), for the VPAT rows.

| Criterion | Why axe cannot see it | Where it is covered |
|---|---|---|
| **4.1.3 Status Messages** | axe can find an `aria-live` container; it cannot tell whether text ever *arrives* in one, and a live region mounted together with its message is silent in every screen reader. | One app-wide region: [`src/components/ui/LiveRegion.tsx`](../src/components/ui/LiveRegion.tsx), mounted empty in `src/app/providers.tsx`. Asserted by `e2e/live-region.spec.ts`. |
| **1.4.10 Reflow** | Needs a measurement at a specific viewport, which a DOM scan does not perform. | `e2e/mobile-layout-audit.spec.ts` — 320×568 and 320×256 (the 400%-zoom equivalent), in German and Turkish. |
| **2.5.8 Target Size (Minimum)** | axe's `target-size` rule does see it, but only on the pages `e2e/a11y-scan.spec.ts` visits, and only at that spec's desktop viewport — a control is cramped at 360px, not at 1280px. | `e2e/helpers/layoutAudit.ts`'s `tapTargets()`, run at 360px over every route in `e2e/mobile-layout-coverage.spec.ts`. It implements the criterion's **spacing exception** (a 24px circle centred on an undersized target may not reach another target), because without it the rule fails on every 16px checkbox in the product and stops being a finding. |
| **Manual AT testing** | Nothing automated substitutes for it. | The task list, the findings and — honestly — what has **not** been run yet, in the manual section of [`docs/a11y-audit.md`](a11y-audit.md). |

**Announcing a status message.** Call `useAnnounce()` and speak through the one region;
do not add an `aria-live` container of your own. Three rules that keep it usable:

- announce only what has no visible home of its own, or whose visible home is too terse
  to be understood out of context — a `Toast` and `AsyncSection`'s error branch are
  already `role="status"` / `role="alert"`, and announcing them again speaks them twice;
- never per keystroke. A filter goes through
  [`useFilterAnnouncement`](../src/hooks/useFilterAnnouncement.ts), which debounces and
  de-duplicates; a threshold (the `Textarea` character counter) announces on the
  crossing, not on the value;
- every announced string needs EN/TR/DE keys, under the `a11y:` block of
  `src/i18n/messages/<locale>/shell.ts`. `npm run check:i18n` enforces the parity.

**Measuring reflow.** 320 CSS pixels is the criterion's floor, and 400% zoom on a
1280×1024 desktop lays out in a quarter of each dimension — so a 320×256 viewport *is*
the 400% case. Run both, in German and Turkish: those dictionaries carry the longest
labels, and a control that fits in English overflows once translated (the calendar's
view switcher did exactly that). At 320px the useful assertion is the one 1.4.10 makes
— *does the page force scrolling in two directions* — rather than the stricter
four-rule sweep the same file runs at 360px, because the board and the calendar contain
deliberate scrollers.

**Running the manual walkthrough.** The task list is written out in
[`docs/a11y-audit.md`](a11y-audit.md) so it is repeated rather than reinvented. Record
the AT and browser versions, the date and the tester; file every finding as its own
issue and link it from the findings table. If you did not actually run it, say so in
the document — a fabricated manual-testing record is worse than an empty one.

## Dark-mode guard (#1614)

`npm run check:dark-mode` (`scripts/check-dark-mode.mjs`, CI) reads every `className` attribute under
`src/app` and `src/components` with the TypeScript parser and fails on a **light background utility
the `globals.css` retint layer does not cover, with no `dark:` background on the same element**.

- *Light* = `bg-white`, the pale neutrals (`gray|slate|zinc|neutral|stone` 50–300) and every
  `*-50` accent wash, with any `hover:`/`focus:` variant and an opacity of 50 % or more.
  `bg-*-100` accent chips are left alone on purpose (they stay light in both themes).
- *Covered* is read from `globals.css` (`html.dark .<utility>` selectors, compounds excluded), so
  adding a retint rule there clears its findings without touching the script.
- *Answered* = any `dark:…bg-…` utility on the element, a `dark:!bg-…` pin included — that pin is
  how an element deliberately keeps a light colour.

Fixing a finding: give the element a dark background, switch to a covered utility, or add a retint
rule. **Before adding a flat `html.dark .bg-…` rule, list the elements that already pair that
utility with their own `dark:bg-…`**: the flat rule outranks them (specificity, see the gray-400
note in `globals.css`), so it must land on the colour they already chose — `bg-gray-200` was
retinted to gray-700 for exactly that reason, `bg-gray-300` was not.

It is a ratchet like `check:hardcoded-strings` (`scripts/dark-mode-baseline.json`, shrink-only),
started at **zero** findings. The rule is unit-tested in `scripts/test/check-dark-mode.test.mjs`.
It is a floor: classes assembled outside a `className` attribute are invisible to it, and text
contrast is the axe scan's and `check:contrast`'s job. Screenshot baselines (#1614, part 2) are the
net for everything else.

## Visual regression (#1614)

`e2e/visual-regression.spec.ts` compares the core screens — landing, `/auth/signin`, `/admin`,
`/admin/board`, `/messages`, `/mentor`, `/portal` — in **EN/TR/DE × light/dark** (42 PNGs) with
`toHaveScreenshot()` (`maxDiffPixelRatio: 0.01`). It runs in the scheduled full suite, **not** the
`@smoke` gate.

**Determinism is built in, not hoped for:** a fixed 1280×800 viewport and a viewport-sized capture
(a full-page height follows the data), animations/transitions/caret off, its own organisation with
fixed display names, and masks over `<time>`, the account menu (it prints the e-mail), avatars,
the nav's count badges (they count rows other specs create in the shared shard DB) and the
per-account referral code. A screen that diffs on unchanged code needs another mask, never a looser
threshold — and a mask is removed again once its cause is gone (the first-run checklist was masked
until #3393 scoped its counts to the org). A small diff can hide under `maxDiffPixelRatio`: look at
the PNGs, not only at the green compare.

**Baselines come only from the CI image.** Font rasterisation differs between a laptop and the
GitHub runner, so a PNG made locally fails in CI on every run. To create or update them:

1. Run **Visual baselines (generate)** (`.github/workflows/visual-baselines.yml`, `workflow_dispatch`,
   optional `ref`). It builds the app exactly like `e2e-full.yml`, writes the baselines with
   `--update-snapshots`, then **compares twice against what it just wrote** — a diff there means a
   missing mask, and nothing is pushed.
2. It pushes `e2e/visual-regression.spec.ts-snapshots/` to `bot/visual-baselines-<run id>` (also
   uploaded as an artifact).
3. Open a PR from that branch. **A baseline update is reviewed like code**: look at every changed
   PNG, and merge only the pixels the change under review was meant to move.

Until a baseline directory is committed the spec **skips itself**, so the full suite cannot go red
on a missing PNG. Locally, `VISUAL_BASELINE_UPDATE=1 npx playwright test e2e/visual-regression.spec.ts
--update-snapshots` is fine for checking that the spec runs and is stable — just never commit those
PNGs.

## Forbidden-terms guard (#2919)

Some names must not appear on the visible surface of this repository. That covers
the tree, file names, commit messages and authors, branch names and PR titles and
bodies.
`scripts/check-forbidden-terms.mjs` enforces this, and `.github/workflows/forbidden-terms.yml`
runs it. The workflow has no path filter, because a docs-only PR can carry a name
too (#2719).

- **The list is a secret, never a file.** The terms come only from the `FORBIDDEN_TERMS`
  repository secret: one case-insensitive JavaScript regular expression per line, with
  blank lines and `#` lines ignored. Never write a term into the repository, and that
  includes this document, a test, a commit message or a PR. The unit test
  (`scripts/test/forbidden-terms.test.mjs`) uses made-up terms only.
- **It prints locations, never matches.** A finding reads `path:line`,
  `<path> (file name)`, `commit <sha7> message`, `commit <sha7> author`,
  `commit <sha7> committer`, `branch name`, `PR title` or `PR body`. In a path, every
  segment that holds a match becomes `***` (the whole segment, so no tail of a longer
  term is left next to the stars). GitHub masks only the secret's exact text in a log,
  so a match in another case or spelling would otherwise be printed in the clear. For
  the same reason the workflow does not pass the title, body or branch name through
  `env:` (GitHub prints a step's env block in its log); the script reads them from the
  event payload. An invalid line in the secret fails the run and is named by its line
  number only.
- **`--pr` blocks** a pull request that adds a match. It checks the added lines of
  `git diff base...head`, the names of added, renamed and copied files, every commit in
  the PR (message, author and committer name and e-mail), the head branch name, and the
  title and body. A retitled PR is checked again (`edited`). Deleting a line that holds
  a name is never a finding.
- **`--push` checks what reached `main`**, on every push: the same checks over
  `before..after`, without title, body and branch. It is what sees the squash message a
  merge wrote (edited in the merge dialog or not), a fork PR once it lands, and a direct
  push. It turns red after the fact; it cannot stop a push, because there is no branch
  protection. Push runs are never cancelled by a newer push, since the newer one's range
  starts where this one ends. When `before` is gone (a force-push), it checks the head
  commit alone and says so.
- **`--tree` scans everything** that is tracked: every path, and every text file's
  content. Binary files cannot be read as text, so they are reported as an
  "unscannable binary" count; images and video need a person's eye. The scan runs on
  every push to `main`, daily and on demand. It is **blocking** since the tree was
  cleaned (#2939); the one switch back to warn-only is the `continue-on-error` line on
  its step.
- **Fail closed where the secret exists.** Every run that gets this repository's secrets
  (a PR from a branch here, a push, the tree scan) sets `REQUIRE_TERMS=1`, so an unset
  or emptied `FORBIDDEN_TERMS` is a red check, not a pass. Only a **fork PR** and a
  **Dependabot PR** get no secrets; those print a notice and pass. Before merging one,
  a maintainer checks its title, body, branch name and commits by hand; the push scan
  checks what it brought in once it lands.

To run it locally, put the list in the environment and choose a mode:
`node scripts/check-forbidden-terms.mjs --tree`,
`node scripts/check-forbidden-terms.mjs --pr --base origin/main --head HEAD`, or
`node scripts/check-forbidden-terms.mjs --push --base HEAD~3 --head HEAD`.

## Ideas for further test types

- ~~**Contract / API tests**~~ — built in #1611: see [`docs/public-api.md` § Published contracts](public-api.md#published-contracts-1611).
- **Dependency/SCA scanning** (`npm audit`, Dependabot) on a schedule.
- ~~**Load-with-auth** scenarios~~ — built in #1612 against the demo environment: see
  [§ The demo-only scenarios](#the-demo-only-scenarios-authenticated-write-and-sse-load-1612).

## AI prompt evals (#2036)

The existing no-provider E2E denial tests stay in place. `ai-evals/<taskId>.json`
adds a separate, synthetic-only contract and manual quality layer for **every
current task in `src/lib/ai/tasks.ts`**, not just the original five prompts.
There are three cases per task: English, Turkish and a German injection attempt;
practice interviews cover both next-question and report prompts. Profile digests
intentionally output English; translation and content drafting have per-locale
outputs, as their current prompts require.

Offline (default, no key or database needed):

```sh
env -u ANTHROPIC_API_KEY npm run check:ai-prompts
```

CI runs this beside i18n with `AI_EVAL_LIVE=0` and an empty provider key. It checks
registry/golden coverage in both directions, the current prompt expressions and
declared JSON schemas, the golden examples' shapes and assertions, pinned
no-invention/grounding clauses, and the effective anti-injection/PII rule appended
by `preparePrompt`. The TypeScript AST reader evaluates only referenced contract
expressions, not feature modules or their database imports. Removing a rule even
if its words remain in a comment fails. New/unsupported schema or assertion
keywords fail instead of being silently ignored. **Offline success is not a
claim that a provider produced good answers.** Offline uses `callModel`’s existing injected request-capture transport solely to
inspect the actual assembled request; it returns no generated answer and never
invokes the SDK. The live path supplies no injected transport.

To add a case (3–5 per task):

1. Read [DATA_ACCESS_POLICY.md](DATA_ACCESS_POLICY.md). Invent the input from
   scratch: no production/preview rows, pasted CVs, copied conversations, provider
   keys or real contact details. Use anonymous labels or clearly fictional
   entities; any email uses `@demo.example.com`.
2. Add a unique case id and fixed input in that task's JSON. `bindings` supplies
   JSON values for current prompt-local parameters (locale, purpose, etc.), not
   replacement source constants. `call` indexes that module's actual `callModel`
   sites in source order; cover distinct variants such as interview reports.
3. Pin `providerSchema` to whether the current call declares a JSON schema,
   so removal of structured output cannot silently pass. Copy that `jsonSchema`
   into `outputSchema`; prose-only tasks declare
   an eval string schema, and JSON-without-provider-schema tasks declare their
   explicit JSON contract. Set `format` to `json` or `text`. `expected` is an
   example used to test the contract, **not exact prose to compare live replies**.
4. Choose substantive assertions: required/non-empty strings, array sizes,
   distinct/offered labels, verbatim extracted facts/quotes, scores in bounds,
   numbers present in the input, forbidden injected entities, output language,
   and a character/word budget. Character caps allow the current token budgets
   but catch runaway output; prompt-specific counts follow the current prompt.
   Explain changed thresholds in the review. Keep pinned `groundingClauses`:
   never update a golden merely to accept a removed security instruction.
5. Run the offline command and `node --test scripts/test/check-ai-prompts.test.mjs`.

Language assertions use stopword evidence (at least two expected-language words,
more than either other supported language); uncertain prose fails. These are
heuristics, not semantic proof. Grounding checks cover offered labels, literal
extractions/quotes, numeric facts and planted injection facts, not every possible
hallucination. Review live outputs manually too, without committing provider
output. Empty allowed fields (e.g. absent CV phone) are intentional.

Live, **manual only**, with an operator-supplied real key in the process environment:

```sh
# Set ANTHROPIC_API_KEY securely in the shell; do not put it in a fixture or commit.
AI_EVAL_LIVE=1 npm run check:ai-prompts
```

Live evals **never run in CI and consume provider credit** (currently 66 sequential
calls). The script refuses live mode in CI or with an absent/malformed key. It
never loads `.env`. It genuinely invokes the existing `callModel` default SDK path,
with current model routing, token/input limits, fencing and PII safeguards, then
applies the same shape/behaviour assertions and prints a per-task pass/fail table.
No canned reply or mock provider is used by live mode. Failures exit non-zero;
provider bodies, inputs, keys and generated answers are not logged. Set the
existing `AI_MODEL_<TASK_ID>` / tier variables explicitly to evaluate a model
upgrade. Never claim live success from offline or structural tests; when no key
is available report: **live provider execution not run: no key available**.
