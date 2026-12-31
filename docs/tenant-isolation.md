# Tenant isolation (multi-tenancy enforcement) — #543

How data is (and will be) separated per `Organization`, and how to turn on
enforcement safely.

## Where we are

Multi-tenancy shipped in additive phases:

| Slice  | What                                                                 | State |
|--------|----------------------------------------------------------------------|-------|
| #543-1 | `Organization` model + nullable `orgId` on tenant-scoped models      | live  |
| #544   | Super-admin org management                                           | live  |
| #547   | Per-tenant plan tiers + advisory limits                             | live  |
| #546   | Per-tenant white-label branding                                    | live  |
| #545   | Per-tenant SSO config + gating                                    | live  |
| #543-2 | **Enforcement** — scope every query to the request's org           | **engine shipped, gated off; per-route rollout ongoing** |

With the flag off, as in production, **no middleware filters by `orgId`**: the
separation is each route's own filter, checked by the two mechanisms below.

## Every tenant-model query carries its tenant (#3588)

`npm run check:tenant-queries` (CI, `scripts/check-tenant-queries.mjs`) scans
`src/app/**` for a Prisma query on a `TENANT_MODELS` model whose arguments carry
no tenant: no `orgId`, no scoping helper (`withinTenant`, `tenantWhere`,
`orgWhere`, `visibleApplicationsWhere`, … — the list is in the script, each one
read before it was added), not the caller's own row, and — for a one-row read —
no `inCallerTenant` / `assertSameOrg`-style guard right after it. Such a query
reads every org's rows in production, where the middleware is off. Sites that
are safe for a reason the scan cannot see (an id from a row already fetched with
an org filter, a sessionless token route, a public asset) are pinned per file in
`scripts/tenant-queries-baseline.json`, **each with the reason**, and the list
only shrinks (`-- --shrink`). For
`src/lib/**` and `src/services/**` the same script counts only the queries over a
**whole table** (a `where` with neither a tenant nor any id): a helper is handed
ids its route already checked, but it can still list every tenant's rows by
itself. An `orgId` that may be NULL goes through `rowOrgWhere(orgId)` — NULL is
the default org's row, never `{}`. A new unscoped query fails the check: scope it, or
add a reviewed entry that says why it is safe. `-- --list` prints every site.

## The leak matrix runs twice (#3588)

`e2e/isolation/leak-matrix.spec.ts` runs in the `isolation-gate` job with
`MT_ENFORCE_ISOLATION=true`, and again in the `leak-matrix-flag-off` job with the
flag **off** — the way every deployment runs. The flag-on run proves the
middleware scopes; only the flag-off run proves a route's own filter does, which
is what production depends on. Locally: `npm run test:e2e:leak-matrix:flag-off`.
A new matrix row must pass in both.

## The enforcement building blocks (`src/lib/orgScope.ts`)

Explicit, opt-in primitives for scoping an individual query:

- `resolveOrgId(session)` — the org a request belongs to (today: the signed-in
  user's `orgId`, now carried in the JWT/session).
- `orgScoped(where, orgId)` — merge an `orgId` filter into a Prisma `where`.
- `requireOrg(session)` — returns the org to scope by; **throws** when
  enforcement is on but no org resolves (fail-closed).
- `assertSameOrg(rowOrgId, callerOrgId, defaultOrgId)` — post-lookup IDOR guard
  for find-by-id handlers. **Always enforced** since #3588 (it used to return
  early with the flag off); NULL on either side is the default org's, the
  `sameTenant()` rule. Prefer putting the filter in the query.
- `isIsolationEnforced()` — reads `MT_ENFORCE_ISOLATION` (default **off**).

## The central enforcement engine (`src/lib/orgContext.ts`)

Opt-in helpers guarantee correctness only for the call sites that remember to
use them. The acceptance criterion is stronger — *every* tenant-scoped query
must be isolated — so #543-2 adds a "can't forget the filter" layer:

- `runWithOrg(orgId, fn)` — binds `orgId` to the current request via an
  `AsyncLocalStorage` and runs `fn` inside it.
- `withTenantScope(session, fn)` — the route-handler convenience wrapper
  (`runWithOrg(resolveOrgId(session), fn)`).
- A single **Prisma `$use` middleware** (installed lazily by `runWithOrg`) then
  auto-injects `orgId` into every query on a tenant-anchored model for the
  duration of that request — `where` for reads/updates/deletes (Prisma 5
  `extendedWhereUnique` lets `findUnique`/`update`/`delete` carry the extra
  filter), `data` for `create`/`createMany`/`upsert`.

The set of anchored models is `TENANT_MODELS` in `src/lib/orgContext.ts`, and
**that file is the list** — this doc does not repeat it, because a copied list is
a list that goes stale (it named six models for months while the set held eleven).
Since #1559 the rule holds without exception: **every** model in
`prisma/schema.prisma` that declares an `orgId` is registered, and
`npm run check:tenant-models` fails the build in both directions if that ever
stops being true.

This engine is **dormant unless `MT_ENFORCE_ISOLATION=true`**: with the flag
off the middleware is never installed (and early-returns if it was), so no query
is scoped. `runWithOrg` still **binds** the org when the flag is off (#2628) —
`currentOrgId()` is how `src/lib/settings.ts` knows whose settings a request
reads and writes, and without it every tenant admin's settings form wrote the
global row. The settings module and the logger's `orgId` field are the only
readers of the bound org while the flag is off. It lives in `orgContext.ts` (server-only — it imports
`node:async_hooks`) and is deliberately kept out of the widely-imported
`prisma.ts` so it never enters a client bundle.

All of this is exercised against a real DB by `e2e/org-isolation.spec.ts` and
`e2e/tenant-isolation.spec.ts` — the latter proves that a **plain query which
never called `orgScoped()`** is still isolated purely because it ran inside
`runWithOrg()` with the flag on, and is a no-op with the flag off.

Both of those run **in the Playwright process**, though: they flip
`MT_ENFORCE_ISOLATION` in their own env and call the helpers directly, so they
say nothing about the deployed server. The `isolation` Playwright project
(#1566) covers that half — `npm run test:e2e:isolation` boots a second app
server on port 3010 with the flag genuinely on and runs `e2e/isolation/**`
against it, using the two-tenant fixture in `e2e/helpers/tenants.ts`. See
[`docs/testing.md`](testing.md#tenant-isolation-the-isolation-playwright-project-1566).

### The leak matrix and its PR gate (#1568)

`e2e/isolation/leak-matrix.spec.ts` is the "no surface leaks" claim, checked
mechanically: a table of authenticated read surfaces (`MATRIX`), each called by
tenant B's actor (admin, mentor or company user) and asserted to carry **none**
of tenant A's per-run markers in its raw body — plus the **negative control**,
the same call by tenant A's actor, which must find every one of A's own markers
(a surface that returns nothing would otherwise pass for the wrong reason).
Cross-tenant `PUT`/`GET /api/mentorship/[id]` and `DELETE
/api/status-changes/[id]` must answer **404** and leave the row unchanged. The
extra rows it needs (cohort, activity, webhook, API key, settings, templates,
panels, requisitions, and the child rows) come from `e2e/helpers/leakSeed.ts`.
A new authenticated read surface gets a row in `MATRIX`.

`e2e/isolation/uncovered-models.spec.ts` measures the gap the middleware cannot
close: the `orgId`-less children (`StatusChange`, `InteractionLog`, `Message`,
`Goal`, `Evaluation`, `InterviewPanelMember`, `UserTag`) are scoped only when
reached **through** their scoped parent; queried directly they are not.

The whole `isolation` project runs on every PR as the `Playwright tenant
isolation gate` job in `.github/workflows/e2e.yml` (no path filter, docs-only
PRs skip it). Making it a **required** check is a branch-protection switch for
the maintainer.

The first run found a real leak in the engine itself: the AsyncLocalStorage
was per module instance while the middleware is installed once per process, so
a route whose bundle evaluated `orgContext.ts` separately bound its org where
the middleware never looked — `GET /api/interview-panels` listed every
tenant's panels (`WHERE 1=1`) with the flag on. The stores now live on
`globalThis`, like the Prisma client.

### Keeping the registry honest (`npm run check:tenant-models`)

The middleware only scopes models that are named in `TENANT_MODELS`. An
unregistered model is a **silent** pass-through — nothing throws and nothing
logs, so a row that carries an `orgId` column merely *looks* isolated while it
is protected by whatever `where` clause the last developer remembered. The set
drifted from the schema once and eight tenant-keyed models stayed unprotected
for months.

`scripts/check-tenant-models.mjs` (wired into `.github/workflows/ci.yml` as
`npm run check:tenant-models`) compares the two lists on every PR and fails in
both directions:

- a model in `prisma/schema.prisma` that declares `orgId` and is not registered;
- a name in `TENANT_MODELS` that is not a model, or is a model that no longer
  has the column — a typo is the same silent no-op as a missing entry.

Two escape hatches live inside the script, and both require a written reason.

`EXEMPT` is for a model that is deliberately never auto-scoped. Today it holds
one name: `Organization`, which *is* the tenant rather than a row inside one and
can never grow an `orgId` of its own. An exemption is only granted against a
schema someone has read. `Setting` is the worked example: it was deliberately
left un-exempted while its column was still only planned, the check duly failed
the day #1553 added `orgId`, and the call was then made against the real shape —
**registered, not exempt**, with its own readers opting out (see
[Settings: per-tenant with a global fallback](#settings-per-tenant-with-a-global-fallback-1553)
below).

`PENDING_REGISTRATION` is for a model that is known to be unprotected and is
waiting on its own reviewed change. **It is empty since #1559** — the eight
models it was created for are registered (see the section below) — but the
mechanism stays for the next one. It is a ratchet, not an allowlist:

- every run prints each pending model with its own reason, and in CI emits a
  GitHub **warning annotation** on `src/lib/orgContext.ts`, so the PR page shows
  the unprotected set instead of burying it in a green step's log;
- while anything is pending the summary line does **not** say "OK" — it reads
  `no NEW drift, but N model(s) remain unprotected`;
- the list length is pinned by an `EXPECTED_PENDING` literal (**0** today), so
  an unprotected model cannot be waved through by appending a line: the number
  has to move in the same diff, in front of a reviewer;
- an entry that has since been registered, or whose model lost its `orgId`,
  fails the check until it is deleted.

With the list empty the guard is back to green-means-clean: every model with an
`orgId` is registered, and the summary line says `tenant models OK`. While
something *is* pending, the guard's job is to stop that set from growing and to
say on every run exactly which models it holds.

One parsing note, learned the hard way: the guard locates `TENANT_MODELS` by
matching `new Set([ … ])` in the source text, with the closing `])` **anchored to
the start of a line**. The entries carry prose, and prose carries brackets — a
`])` written mid-comment (naming an `@@unique` pair, say) used to end the match
there and report every name below it as unregistered. It fails closed, but the
report then blames the schema for a comment.

### The eight late registrations (#1559)

Eight models carried a tenant key from the day they were added and were never
listed in `TENANT_MODELS`, so for months they were scoped only by whatever
`where` clause each call site remembered. Registering them changes **writes** as
well as reads — `create`/`createMany`/`upsert` get `orgId` filled in from the
bound context when the caller left it `undefined` — so each one's create paths
were walked. This is where the org comes from in each:

| Model | `orgId` | Where a new row's org comes from |
|---|---|---|
| `Tag` | required | `POST /api/tags` — wrapped, passes `resolveOrgId(session)` explicitly. |
| `StageSla` | required | `PUT /api/admin/stage-sla` — wrapped; the `upsert`'s natural key is `(orgId, stageKey)`, so the org is named in both `where` and `create`. |
| `PipelineStage` | required | `PUT /api/admin/organizations/[id]/pipeline-stages` — **deliberately not wrapped**: a super admin manages any tenant (#1535) and the org is a path parameter. Every query names `orgId: id` itself. |
| `EvaluationTemplate` | required | `PUT /api/admin/evaluation-templates` — wrapped in #1559; the create names `resolveOrgId(session)`. |
| `InterviewPanel` | nullable | `POST /api/interview-panels` — wrapped; the create stamps the **subject's** own org, falling back to the caller's. |
| `Offer` | nullable | `POST /api/offers` — wrapped; the create inherits `relation.orgId`, and with the flag on that relation's own lookup is already scoped, so a foreign relation reads as "not found" and never reaches the create. |
| `InvitationToken` | nullable | `src/lib/inviteCreate.ts` (the single minting path, called by `/api/invite` and the bulk route) — passes the inviter's `resolveOrgId(session)`. |
| `CompanyInquiry` | nullable | `POST /api/company-inquiry` — **public, no session**; it stamps `defaultOrgId()` itself (see below). |

Writes that happen **outside a request**, where no context is bound and the
middleware never engages, so each binds its own org:

- **the offer-expiry cron** (`expireOffers()` in `src/lib/offerNotify.ts`, run
  by the `offers.expire` job) sweeps **every internship** organization's due offers (a marketing
  organization's records are managed by hand) and claims each row with
  `status: 'SENT'` rather than a tenant filter. That is the required behaviour —
  one tick must expire all of their offers, and there is no session to resolve an
  org from;
- **the deploy backfills** (`prisma/backfill-organization.mjs`,
  `prisma/backfill-relation-start-stage.mjs`) run as plain Node scripts that
  never load `orgContext.ts`, so no middleware exists in that process at all;
  they read and write `orgId` explicitly, which is their whole job;
- **`prisma/seed.mjs` / `seed-demo.mjs` / `scripts/sanitize-db.mjs`** — same.

Three **sessionless read paths** are deliberately left unwrapped, and each now
says so in a comment so nobody "fixes" it later. With no context bound the
middleware early-returns, which is exactly what keeps them working once the flag
is on:

- `POST /api/register` looks the invitation up **by token** — the only thing the
  invitee holds — and the row's own `orgId` is what assigns the new account its
  tenant (#1272);
- `POST /api/invite/opened` stamps `openedAt`, also by token;
- `POST /api/auth/verify-email` advances the matching invitation by **address and
  organization** (#2590 — the organization of the account whose token was clicked;
  see [Users: one address, two tenants](#users-one-address-two-tenants-2590)).

Wrapping any of those would narrow the lookup to an org the invitee cannot
present, and the invitation would become unusable to the person it was sent to.

**Why the public company enquiry stamps an org instead of staying NULL.** The
`/for-companies` form has no session, and there is no host/subdomain→org
resolution yet (`resolveOrgId` reads the session and nothing else), so the
enquiry carries no tenant signal. The admin triage list
(`/api/admin/company-inquiries`) runs inside `withTenantScope`, so a `NULL`-org
row would match no tenant and **disappear from the only screen that shows it** —
the failure mode step 1 of the rollout checklist below is about. The submit
therefore calls `defaultOrgId()`, the same thing `/api/register` does for an
uninvited sign-up. When host-based tenancy lands, that line is where the real
tenant gets resolved.

**Hand-written filters were kept, not removed**, everywhere the flag being off
leaves them as the only protection — the admin invitation board, the bulk
invitation actions, the tag routes, `assertSameOrg` on the interview-panel
lookups. They all read the same `resolveOrgId(session)` the middleware would
inject, so the two can never disagree. The one filter that *was* removed is the
admin offer list's, which was gated on `isIsolationEnforced()` — i.e. it applied
exactly when and how the middleware already does, which is two sources of truth
for one filter.

The proof is `e2e/tenant-models-registered.spec.ts`: for each of the eight, a
`findMany` with **no** tenant filter of its own, run against the app's Prisma
client inside `runWithOrg()`, in both directions. That is the only assertion that
separates "the middleware scoped it" from "the handler happened to filter" — a
route response cannot tell you which. A third test is the control: with the flag
off the same reads return both tenants' rows, so a half-written seed cannot make
the file pass while testing nothing.

`MT_ENFORCE_ISOLATION` itself is **not** flipped by #1559 — that is #1572, after
the rollout checklist below.

**Users, candidates and companies joined the hand-filtered routes in #2542**,
once the MARKETING vertical made a second real tenant on the same database and
a MARKETING admin turned out to read the INTERNSHIP tenant's user list and
company book with the flag off. `GET /api/users`, `GET /api/candidates` and
`GET /api/companies` narrow their `where` to the caller's tenant, and every
by-id handler on a user or a company (`/api/users/[id]` and its
`activity`/`resend-verification`, `/api/companies/[id]` and its `delete-impact`,
`/api/admin/users/[id]/*`, the company lookup of `/api/admin/company-users`)
looks the row up through the same filter, so another tenant's id is the same
404 as a missing one. **Projects followed in #2622**: `GET /api/projects` ANDs the
role scope with the tenant, every `/api/projects/[id]/**` handler asks
`projectInCallerTenant()` first, `resolveOwner()` and the member-add lookup resolve
people and companies in the tenant, `POST /api/projects` stamps `orgId`, and the
`/projects/[id]` page treats a signed-in visitor from another tenant as anonymous.
**Every other route that takes a project id followed in #2627**, through the same
`projectInCallerTenant()`: `resolveMeetingContext` (`POST /api/meetings/instant` —
its RELATION branch also ANDs the tenant, since "an admin reaches any relation"
meant every tenant's), `/api/meeting-series` (`ensureProjectAccess` and `GET`),
the project-bound `POST /api/contributor-terms`, and both branches of
`POST /api/notes/[id]/convert` (the project for a task, the relation for a goal) —
each a 404 like a missing one. The **project group chat** is the case to remember:
it is gated on a `ProjectMember` row, and `ProjectMember` carries no org, so a
membership that crosses tenants (one written before #2622 closed the members
route) opened another tenant's room. `groupRoomOpensFor()` in
`src/lib/conversations.ts` asks the tenant before the membership, for
`getConversationIfAllowed`, `canPostToConversation` and the project branch of
`POST /api/conversations` — refused with the same 403 as a room that does not
exist. It reads `orgId` off the user it is handed, so callers pass `session.user`
whole; a hand-built `{ id, role }` reads as the default org's and locks every
other tenant out of its own rooms (the two in `/api/messages/[id]/**` were fixed
for that reason). Proven by `e2e/cross-tenant-project-satellites.spec.ts`.
Three things to know before copying it:

- **The filter goes in the query.** That is the flag-independent by-id guard —
  `assertSameOrg()` holds with the flag off too since #3588, but it runs after
  the read, so it is the fallback, not the pattern.
- **The filter is `tenantWhere(session)` (`src/lib/tenantFilter.ts`), not a bare
  `orgScoped()`**, for one reason: a row whose `orgId` is still NULL belongs to
  the default org (the rule `backfill-organization.mjs` applies on every deploy),
  so the default org's admins also match `orgId IS NULL` and a not-yet-backfilled
  row does not vanish from the only screen listing it. Every other org matches
  its own id only. Compose it with `withinTenant()` (an `AND`, so a caller's
  `OR` can neither widen nor replace it). Once the backfill is green and #1572
  flips the flag there are no NULL rows, and it is the filter the middleware
  injects.
- **Walk the create paths.** With the flag off nothing stamps `orgId`, so a
  create path whose rows these lists filter now stamps the caller's org itself
  (`POST /api/companies`, `/api/admin/company-users`, `/api/admin/source-users`,
  `/api/source/mentees`) — otherwise a new MARKETING row would be NULL, i.e. the
  default org's.
- **A signed-in session with no org is the default org's too**, never
  unscoped: a 12h JWT minted before the backfill stamped its user still carries
  `orgId: null`, and `{}` there would fail open across every tenant. Only a
  missing session gives `{}`.
- **Server components need it as well.** `/admin` (`src/app/admin/page.tsx`)
  reads Prisma directly, so no API route's filter reaches it; its counts and
  "recent" lists carry `withinTenant(…, tenant)` themselves.
  So does `/admin/retention`: `getRetentionReview(orgId)` takes the admin's org
  (required, via `orgWhere`), and the orphan-applicant panel's API passes
  `tenantWhere(session)` into `listOrphanApplicants`/`countOrphanApplicants`.
  The nightly orphan sweep keeps the unscoped rule: it erases for every org.
- **History is not fixed by code.** Rows the four create paths wrote before
  #2542 were NULL and the backfill gave them to the default org, even when a
  MARKETING admin created them. `node prisma/check-tenant-misattribution.mjs`
  (read-only, exits 0) lists default-org users and companies whose creator
  (ActivityLog) or links (company logins, mentorships) belong to another tenant;
  run it on prod and shared preview and reassign what it finds in a reviewed
  one-off, or record that it found nothing.

`e2e/tenant-scope-users-companies.spec.ts` proves it on the default (flag-off)
server with an INTERNSHIP and a MARKETING tenant, both directions; the
`CROSS_TENANT` block of `e2e/fixtures/authz-matrix.ts` is where the next such
route goes. Left for their own changes: the remaining tenant-held routes not
named above.

**`Source` followed in #2570.** Its name is unique per org (`@@unique([orgId,
name])`, no longer a global `@unique`), every create goes through
`findOrCreateSource()` in `src/lib/leadSource.ts` with an explicit `orgId`
(the caller's, or the default org for a session without one), and every source
read — `/api/sources`, `/api/admin/sources` (+ `[id]` DELETE),
`/api/admin/source-users`, the source check in `/api/mentor/mentees` and
`PATCH /api/users/[id]`, and both halves of `/api/admin/analytics/sources`
including its `unsourced` count — is narrowed with `tenantWhere`/`withinTenant`.
The one subtlety: MySQL does not compare NULLs in a unique index, so the default
org could otherwise create "X" next to a legacy NULL-org "X" and the deploy
backfill (NULL → default) would then fail on the index; the create path reads
the tenant, NULL rows included, before it inserts. Sources a MARKETING admin
created before #2570 went to the default org at a backfill, like the users and
companies above — and since the old pickers were unscoped, that tenant's own
leads can point at such a row. Both `/admin/sources` (its per-source lead count)
and the attribution report narrow the relation to the caller's tenant, and the
report counts a lead whose source is outside its tenant as **unsourced** rather
than dropping it from both halves; `check-tenant-misattribution.mjs` lists those
sources (`source <id> org=… linkedPeople=<org>:<n>`) for the reviewed one-off.

### Users: one address, two tenants (#2590)

`User.email` is **no longer globally unique**. The internship product and the
marketing product are two tenants of two verticals, and one person may hold an
account in each under the same address: two `User` rows, two `orgId`s, one
mailbox (the model and its rules are in [`docs/worlds.md`](worlds.md)). For
tenant isolation that changes four things:

- **The database backstop shrank.** `@@unique([email, orgId])` only catches two
  rows in the *same* organization — and not even that while `orgId` is still NULL,
  since MySQL treats NULLs as distinct. "At most one account per address per
  product" is therefore an application rule, enforced by calling
  `emailTakenInWorld()` / `emailTakenInOrgWorld()` (`src/lib/userWorld.ts`) before
  **every** user create. A new create path that skips it is a tenant-isolation bug
  the schema will not catch.
- **An address is no longer a key into one tenant.** Every e-mail lookup names its
  world, through `userWorld.ts` and nowhere else. The deliberate exception is
  `findUsersByEmail` ("any world"), whose callers are the ones whose job is to cross
  worlds — the sign-in's wrong-world password check and account erasure — each
  with a comment saying why. (The "wrong-door rescue" mail that `forgot` used to
  send to the other world's account is gone: an action stays in its world.) A bare
  `findFirst({ where: { email } })` would pick an arbitrary tenant's row.
- **Sessionless lookups run unscoped, on purpose.** Sign-in, `forgot`, `register`
  and `verify-email` have no session, so no `runWithOrg` context is bound and the
  middleware early-returns even with `MT_ENFORCE_ISOLATION=true`; the world comes
  from the request **host** (`worldForHeaders`) or from the invitation's own org
  (`worldOfOrg`), never from a tenant context. The host may pick which of a
  person's *own* accounts they are signed into and may refuse a request; it never
  widens what anyone can read (`hostWorld.ts`, TRUST NOTE). Tenant scope, roles and
  data access still come from the session's org.
- **Moving an organization to the other product moves its people.** A world is
  derived from `Organization.vertical`, so `PATCH /api/admin/organizations` with a
  new `vertical` changes the world of every user of that org in one `UPDATE`. It is
  refused with `409 vertical_move_email_conflict` when the destination world already
  holds an account for any of the org's addresses (`src/lib/verticalMove.ts`, which
  reads the *other* tenants' rows through `runUnscoped` and reports a count, never an
  address).
  Since super admin became per world (docs/worlds.md § Super admin), no session
  may make that move at all — `403 vertical_other_world` — and the conflict check
  stays as the second lock for an operator path.
- **Super admin is per world.** `superAdminWorld()` / `isSuperAdminFor()`
  (`src/lib/superAdmin.ts`, rule in `superAdminWorld.ts`): an operator lists,
  creates and manages only its own world's organizations, and the power is inert on
  the other world's host.

Address-keyed side tables (`AccountLockout`, `EmailLog`, `NewsletterSend`, invitation
lookups) were audited for the same reason: the lockout counter stays shared by
address on purpose (one brute-force budget per mailbox), invitation lookups are keyed
by `(email, orgId)` (`invitationOrgWhere`), and erasing one account no longer sweeps
rows another world's account still owns.

### Settings: per-tenant with a global fallback (#1553)

`Setting` is the one tenant model that must be able to read *outside* its tenant,
and it is worth understanding before touching it.

Eighteen product decisions — `require2fa`, `retentionMonths`, `aiMonthlyQuota`,
`selfRegistration`, `blindReview`, the newsletter cadence — live in this one
key/value table. It is now keyed by **(`orgId`, `key`)**:

| `orgId` | meaning |
|---------|---------|
| a tenant id | that tenant's override |
| `NULL` | the **global** layer: the platform-wide value every tenant inherits until it sets its own, and the only layer a single-tenant installation ever writes |

Resolution is **org row → global row → `SETTING_DEFAULTS`**, and that rule lives
in exactly one file, `src/lib/settings.ts`. Nothing else reads `prisma.setting`
directly — `getSetting(key, orgId?)` / `getSettings(orgId?)` / `writeSetting(key,
value, orgId?)` are the whole surface. The org argument is optional: omitted, it
resolves to the org bound by `withTenantScope()` (`currentOrgId()`, bound whether
or not the flag is on), and to the global layer when no org is bound.

**A tenant's own setting is never written to, or read from, the global row by
accident (#2628).** Until #2628 the org was bound only with the flag on, so on
every real deployment `PUT /api/admin/settings` wrote the global row — and a
MARKETING admin switching `premiumAnalytics` on switched it on for the
INTERNSHIP tenant too. Now:

- the settings route passes the org explicitly, `settingsOrgOf(session)`
  (`src/lib/settingsOrg.ts`): the session's org, or the **default org** for an
  org-less session (the `tenantFilter.ts` rule) — never `null`;
- every reader that runs **outside** a tenant scope passes the org too: the
  layout 2FA guards (`is2faRequiredFor(role, orgId)`), the dashboards'
  `reminderDays`, the admin retention page, registration (the new account's
  org), the AI gate (`runAiGated({ orgId })`), outcome auto-send (the
  relation's org), and the crons — per row via `settingByOrg(key)`
  (interaction reminders, retention reminders) or the default org's value for
  the jobs that are still that org's alone (newsletter cadence, the weekly
  analytics report);
- **deployment-global keys** (`GLOBAL_SETTING_KEYS` in `settings.ts`: the
  retention windows, `viewLogWindowMinutes`, `orphanApplicantGraceDays`) are read
  by jobs that sweep every tenant with none bound, so a tenant row for one would
  never be the number that fires. Reads ignore tenant rows for them,
  `writeSetting` refuses to write one, and the settings route lets only a super
  admin (`isSuperAdmin`) write them — to the global row.

The global row is therefore written only by a super admin (global keys), by
deploy scripts, and by an explicit `writeSetting(key, value, null)`. Existing
global rows keep working as the fallback for every tenant that has not set its
own value.

**The auto-filter had to be opted out of, on purpose.** `Setting` *is* registered
in `TENANT_MODELS`, so any code that reaches for `prisma.setting` outside this
module is scoped to its own tenant like everything else. But with enforcement on,
that same middleware would rewrite the readers' query to `where: { orgId: <tenant> }`
— which is precisely the filter that hides the `orgId = NULL` row and would turn
step 2 of the chain into a silent "code default" for every tenant. So the queries
in `settings.ts` run inside `runWithOrg(null, …)`, which clears the tenant context
for the duration and lets the module see both layers. This is safe because the
module computes the org itself, from the bound context, and never from request
input: `PUT /api/admin/settings` passes the caller's org, derived from the
session, so a tenant admin can only ever write their own row.

It reaches both of those through `src/lib/tenantAmbient.ts` rather than importing
`orgContext.ts` directly, and that indirection is load-bearing rather than
stylistic. `orgContext.ts` imports `node:async_hooks`, and `settings.ts` sits in a
**client** module graph — a client component imports a constant from
`documentAccess.ts`, which reaches `settings.ts` via `retention.ts` — so a direct
import fails the production build outright with `Reading from "node:async_hooks"
is not handled by plugins`. `tenantAmbient.ts` imports nothing, holds two function
slots, and `orgContext.ts` fills them as a side effect of being loaded; every
request that binds a tenant has loaded it, because `withTenantScope` lives there.
If it was never loaded, the fallbacks (no bound org, call `fn` directly) are the
right answers anyway — there is no middleware installed to escape from. The same
seam is the way in for any other client-reachable module that needs the bound org.

Uniqueness has a MySQL wrinkle worth knowing: the key is enforced by
`@@unique([orgId, programId, key])`, and MySQL treats `NULL`s as distinct in a
unique index. The constraint therefore binds the **programme** rows only; the
org layer (`programId = NULL`) and the global layer (both `NULL`) stay single
because `writeSetting()` is their only writer and does a read-modify-write rather
than a blind insert (pinned by `e2e/settings-resolver.spec.ts`). (`upsert` is not
an option either way — a compound unique cannot address a `NULL` component.)

#### The programme layer and the typed accessor (#1619)

A third scope sits on top: a row with an `orgId` **and** a `programId` (the
`Cohort` row — `Program` after #1622) is one programme's override inside its
tenant. The full order, written once in `pickSetting()` (`src/lib/settings.ts`):

**programme row → org row → global row → `SETTING_DEFAULTS`**

- Which keys may have a programme row is declared per key in `SETTING_SCHEMA`
  (`scopes`): only decisions that genuinely differ between two programmes of one
  tenant (reminder cadence, evaluation stages, WIP limit, blind review, …) —
  never a security policy, a quota or a retention window. A programme row for any
  other key is refused by the writer and ignored by the reader.
  `GLOBAL_SETTING_KEYS` is derived from the same catalogue (the keys whose scopes
  stop at `global`).
- `writeSetting(key, value, orgId, { programId })` writes a programme row only
  under an explicit org, and only for a programme that belongs to that org —
  checked against the database, never taken from input.
- `resolveSetting(key, { orgId?, programId? })` in `src/lib/settingsResolver.ts`
  (server-only) returns the **parsed** value (`14`, not `'14'`); `resolveSettings()`
  the whole map plus the layer each value came from; `resolveSettingRaw()` the
  stored string for a reader whose own rule module parses it. An omitted `orgId`
  resolves exactly as the string readers do (the bound tenant, else the global
  layer); a `programId` is never guessed — `resolveProgramScope({ relationId } |
  { cohortId })` returns both ids in one query.
- One query per scope loads every key, memoised for the request
  (`withRequestScope`'s memo) or a job (`withSettingsCache(fn)`), and dropped
  when `writeSetting()` writes — so a sweep over hundreds of relations of one
  programme costs one settings query.

The index re-key needed its own one-shot expand phase on a populated table,
`prisma/push-setting-program-expand.mjs`: MySQL leans on the old
`Setting_orgId_key_key` index for the `orgId` foreign key, and Prisma's diff drops
it before it creates the replacements.

**Every reader goes through the accessor (#1621).** The call sites read
`resolveSettingRaw(key, { orgId })` when their own rule module parses the string
(a clamp, a list, a JSON document — the semantics of the old `getSetting(key,
orgId)` exactly, plus the cache), or the typed `resolveSetting()` where the value
is a plain boolean/enum (`blindReview`, `outcomeAutoSend`, `selfRegistration`,
`autoAdvanceOnOfferAccept`). Where a programme is known it is passed:
`reminderDays` in the mentor queue, the stale-contact reminder sweep and the
relation-health reader (per relation's `cohortId`), and `outcomeAutoSend`. A
sweep resolves **inside** its loop, per relation, under `withSettingsCache` —
never once at the top, which would hand every tenant the first one's value.
`npm run check:settings-accessor` (in CI) fails on a direct `prisma.setting`
read outside the settings modules and on any new `getSetting`/`getSettings`
import; the legacy readers still waiting (`src/lib/retention.ts`, which is
client-reachable and cannot import the server-only resolver yet) are a pinned
ratchet in that script.

**The AI quota is the worked example of a per-tenant setting with a per-tenant
meter** (#2681). `aiMonthlyQuota` resolves per org, so the `AiUsage` rows it is
compared against carry an `orgId` too (registered model). `runAiGated()` takes
the org from its caller (`resolveOrgId(session)`) rather than from the bound
context, which is empty while the flag is off. It counts with `orgWhere()` over
the UTC metering month. A setting read per tenant but counted globally is the
same leak with extra steps.

Existing rows keep `orgId = NULL` and go on working as the global layer;
`prisma/backfill-organization.mjs` excludes `Setting` by name for exactly this
reason. Stamping them with the `default` org would turn platform-wide defaults
into one tenant's private settings and leave every other tenant with nothing.

### Per-route rollout status

Handlers adopt the engine by wrapping their body in `withTenantScope(session, …)`.
**All authenticated API routes that query a tenant-anchored model are now
wrapped** — every such handler binds the request's org, so with the flag on the
central middleware scopes all of its queries. Wrapping is behavior-neutral while
the flag is off (`withTenantScope` binds the org but scopes nothing).

Public / token-based routes (registration, apply, forgot-password, invite
acceptance, the `/for-companies` enquiry) are intentionally not wrapped: they
have no session and resolve their subject from the invite/reset token or the
address typed into the form, not a tenant context. Routes that only ever read
the caller's own rows (account, profile, avatar, cv) are wrapped too for
uniformity, though scoping is redundant there.

One **authenticated** route is deliberately unwrapped as well:
`/api/admin/organizations/[id]/pipeline-stages`, where the org is a path
parameter because a super admin manages any tenant (#1535). Binding the caller's
own org there would narrow every query to the wrong tenant and break the feature;
`requireAdminOrg()` is what refuses a plain ADMIN a foreign `id`, and every query
names `orgId: id` itself.

The **document-requirement** routes have the same shape and are unwrapped for
the same reason (#2542): `/api/admin/document-requirements` (GET/POST, org from
the query or body), `/api/admin/document-requirements/[id]` (PATCH/DELETE) and
`/api/admin/documents/missing`. Their gate is `mayManageOrgRequirements()`
(`src/lib/documentRequirementAccess.ts`): the caller's own org (an org-less caller is
the default org's, by `tenantWhere()`'s rule) or a super admin passes; anyone else gets **404**
before any lookup or write, and `[id]` checks the **stored** row's org, not the
org the caller sent.

The **file routes** — documents, CVs, avatars, message and support attachments —
read models with no `orgId` at all, so the middleware can never scope them. Each
resolves the row's parent (owner, template uploader, relation, conversation
participants, ticket requester; `src/lib/ownerOrg.ts` for users) and answers 404
when `inCallerTenant()` (`src/lib/tenantFilter.ts`, the one-row form of
`tenantWhere()`) says it is another org's — a NULL org on either side is the
default org's, never a wildcard. That holds with the flag on
or off.

### API-key requests have no session — so they bind their org themselves (#1546)

`withTenantScope(session, …)` resolves the org from the session. A request to
`/api/v1/*` authenticates with a Bearer API key and has **no session at all**,
so `resolveOrgId()` returns null, `currentOrgId()` stays `undefined`, and the
middleware reads that as *"no context — do not scope"*. A key-authenticated
route that queried a tenant model therefore read **every** organisation's rows
while looking entirely ordinary; that is what `GET /api/v1/candidates` did.

The public API is now entered through one door, `withApiKey()`
(`src/lib/apiKey.ts`), which — before the handler body runs — refuses an
unknown, expired or revoked key (401), a key that does not hold the operation's
scope (403) and a key that resolves to **no** organisation (403, never an
unscoped read), then runs the handler inside `runWithApiKeyOrg(key.orgId, …)`.

Two things keep it that way:

- the handler's `where` also carries `orgId: key.orgId` **explicitly**. The
  middleware only engages when `MT_ENFORCE_ISOLATION=true`, and a cross-tenant
  read must not wait for a flag;
- the absence of a tenant context is made loud rather than silent, in both
  halves: `assertApiKeyRequestContext()` throws in development when a key is
  authenticated outside `withApiKey()`, a development-only Prisma middleware
  throws when a tenant-anchored model is queried inside an API-key request with
  no org bound, and `npm run check:api-key-routes` fails the build for a
  `/api/v1` route that queries the database without going through the door.

## Turning enforcement on (the guarded rollout)

Do **not** set `MT_ENFORCE_ISOLATION=true` in production until every step below
is done and verified in a preview/staging environment first:

1. **Backfill every `orgId`, then assign real orgs.** This is the step that
   cannot be skipped: with the flag on, the middleware injects
   `where: { orgId }` into every query on a tenant model, so a row left at
   `orgId = NULL` matches nobody and **disappears from the product**.
   `prisma/backfill-organization.mjs` assigns the `default` org to every
   nullable `orgId` column in the schema — the model list is derived from the
   Prisma DMMF, so it cannot drift from `prisma/schema.prisma`. It runs on
   **every** deploy that touches a database: prod and preview
   (`infra/deploy-prod.sh`), per-PR topic environments
   (`infra/server/topic-deploy.sh`) and the demo box
   (`infra/server/demo-refresh.sh`); `prisma/seed.mjs` and
   `prisma/seed-demo.mjs` call the same derived pass (`assignDefaultOrg`) so a
   freshly seeded database is complete too. Models whose `orgId` is `NOT NULL`
   are skipped — they cannot hold NULLs — and `Setting` is excluded by name
   ahead of #1551 giving it an `orgId`, because its `NULL` rows are the global
   fallback layer that applies to every tenant.
   It **exits non-zero if any NULL survives its retry passes**, so a partial
   backfill cannot pass as done; verify it is green *before* flipping the flag
   in any environment. The pass is deliberately raw SQL, so it does not restamp
   `@updatedAt` on the rows it touches, and it retries rather than failing on
   the first leftover, because ordinary traffic (a failed sign-in, the public
   company-inquiry and mentor-application forms) inserts `orgId = NULL` rows
   while the old container is still serving. While there is one `default` org
   the assignment is a formality; once multiple tenants exist, ensure every
   user/row has the *correct* `orgId`, not just a non-NULL one.
2. **Plumb request→org resolution** everywhere reads/writes happen — either via
   the session `orgId` (done) or host/subdomain for public routes.
3. **Wrap every API route** body in `withTenantScope(session, …)` so the central
   middleware auto-scopes all its queries. (The `orgScoped`/`assertSameOrg`
   helpers remain available for call sites that want explicit, local scoping —
   e.g. background jobs with no session context.) Add per-org uniqueness where
   needed (e.g. slugs).
4. **Run the full isolation suite** with `MT_ENFORCE_ISOLATION=true` against a
   seeded two-tenant DB; confirm no cross-tenant read/write passes.
5. **Flip the flag** in one environment, watch, then production. It is a single
   env var so rollback is instant.

Until then the flag stays off and the single-tenant production app is unchanged.

### Flip readiness (#3588, evidence of 2026-11-13)

What was checked before anyone flips the flag in production or preview, and
what it found. **The decision to flip is the maintainer's;** this section is the
evidence and the procedure, not the go-ahead.

#### Evidence

| Check | How | Result |
|---|---|---|
| Full e2e suite, flag **on** | Local MariaDB, `next start` build, `MT_ENFORCE_ISOLATION=true`, `--workers=1`, chromium project (3243 tests) | 3193 passed, 39 failed, 5 flaky, 6 skipped |
| Same 39, flag **off** | Re-run of exactly the failures, same build and DB | 31 pass → **31 fail only with the flag on**; 8 fail both ways (stale offers/weekly-reports fixtures fixed on `main` by #3645, local visual/density rendering) |
| The 31, flag on, **post-backfill state** | A local `BEFORE INSERT` trigger set every NULL `orgId` to the default org — what `backfill-organization.mjs` makes of production | 28 pass. The 31 are almost all the e2e fixtures: `seedUser()` creates users with `orgId = NULL`, which the strict filter hides (see "Remaining risks" 3) |
| The 3 left | Read one by one | 1 **real bug, fixed**: the world-wide e-mail lookups were scoped to the bound org, so the `/api/v1` import created a second account for an address another org of the same product held — `userWorld.ts` now runs them unscoped (#3700). 1 fixture artefact (`company-candidate-detail`: the mentee sits in another org than its relation, which no app path produces). 1 stricter behaviour (below) |
| Sessionless writes | Static: every `create`/`createMany`/`upsert` on a `TENANT_MODELS` model without a literal `orgId` (42 sites) read and classified. Dynamic: NULL-`orgId` row counts per model before/after the flag-on run, joined back to their subject | 25 stamp from a bound context, 15 not applicable; no row was written with `orgId = NULL` whose subject still exists with an org. Known NULL writers listed under risks 1–2 |
| MARKETING write paths | Read: leads via `createUser`, `OutboundDraft` (`orgId: draftOrg`; a draft is only held when the recipient's org is known), `PostCampaignRecipient` (`campaign.orgId`), `ContactPermission`, affiliate, demo/inquiry forms | All pass their own `orgId`; nothing found that the flag breaks |
| Leak matrix | `isolation-gate` (flag on) and `leak-matrix-flag-off` in `e2e.yml`, on every PR | Runs on every PR (flag on and off) |
| Topic environments | `infra/server/topic-deploy.sh` boots every PR environment with `MT_ENFORCE_ISOLATION=true` | Flag-on has been the daily click-through state of every PR environment |

#### Remaining risks (known, accepted or listed)

1. **NULL-`orgId` rows written between two deploys are invisible until the next
   backfill.** With the flag on, the middleware filters with `orgId = <bound
   org>` strictly; the flag-independent helpers (`tenantWhere`, `withinTenant`)
   let the default org also match NULL, the middleware does not. Sessionless
   writers that still write NULL: `AccountLockout` for an address with no
   account (intended — no org to name), `EmailLog` for a mail to an address
   with no account, `DomainEvent`s raised by a job with no `ctx.orgId`, the
   router's error-only `NotificationDelivery` branch, and the **internship-only**
   cron opt-out records in `emailService.ts` (`recordOptOut()` from the mentor
   digest, activity digest and company-need alert — listed, not fixed, as
   internship development is paused). Effect: those rows drop out of the
   default org's activity / mail / audit screens until the deploy backfill
   assigns them. A visibility lag, not a leak. No MARKETING write path is on
   this list.
2. **A NULL row is backfilled to the default org, whatever world it came
   from.** Same as today with the flag off (every reader already treats NULL as
   the default org's); the flag changes nothing about it.
3. **The e2e fixtures are not flag-ready.** `seedUser()` in
   `e2e/helpers/db.ts` defaults to `orgId = NULL`, so ~30 specs fail with the
   flag on for a reason production cannot have. Do not read a flag-on run of
   the full suite without the backfill emulation above, or stamp the default
   org in `seedUser()` first. `tenant-scope-users-companies.spec.ts:223`
   asserts the flag-off NULL rule on purpose and will stay red with the flag on.
4. **Stricter, not leakier — internship surface:** a *public* project
   (`/projects/<id>`) of another organization answers 404 to a signed-in user of
   a different org with the flag on (`cross-tenant-projects.spec.ts:102`
   expects the anonymous stub). Listed only.
5. Super-admin and other deliberately cross-org reads must use `runUnscoped()`;
   anything that does not is narrowed to the caller's org. #3700 was one such
   place; the leak matrix and `check:tenant-queries` cover the known rest.

#### Flip procedure

1. On the target environment, the deploy's `backfill-organization.mjs` line is
   green (it exits non-zero on a leftover NULL) on the deploy you flip on.
2. **Preview first.** Add `MT_ENFORCE_ISOLATION=true` to the preview env file
   (`deploy-prod.sh` passes it through; it is in the env capture list) and run
   the preview deploy. Click through admin dashboard, candidates/leads,
   companies, outbound drafts, post campaigns, affiliate, the demo form, a
   sign-in on each world's host. Watch the logs for 404/500 spikes for a day.
3. Production the same way, on a deploy whose backfill was green.
4. After a day, the NULL-org count per tenant model on that DB should be only
   the writers of risk 1, and the next deploy's backfill should clear them.

#### Rollback

Remove `MT_ENFORCE_ISOLATION` (or set it to anything but `true`) in the env file
and redeploy/restart the container. Nothing was written differently while it
was on except that more rows got an `orgId` stamped from the bound context —
which the flag-off code reads identically — so there is no data step to undo.

#### The settings writer and its history (#1623)

`src/lib/settingsWrite.ts` (server-only) holds the only two writers of a
`Setting` row: `writeSetting(key, value, orgId?, { programId, actor })` and
`revertSetting(key, orgId?, { actor })`. Both resolve the layer as reads do,
**write nothing when nothing changes**, and in one transaction write the row and
one `SettingChange` (tenant model; the actor as an id only, so no address outlives an erasure) whose `oldValue`/`newValue` come from #1699's
`redactedDiff()` under the key's policy — `settingDiffSpec(key)`, i.e.
`SETTING_SCHEMA[key].redact` (today `supportEmail`) stores `[redacted]`. After
the commit they emit `setting.changed`, which the config-audit subscriber turns
into an `AuditLog` row. They live outside `settings.ts` because that module is
client-reachable and the event stream is not.

- **Revert = delete the row at this layer**, never a copy of the parent's value,
  so a later change upstream flows down. `DELETE /api/admin/settings?key=` goes
  through `requirePermission('org.settings.write')`; a deployment-global key is
  a super admin's, as in PUT.
- `GET /api/admin/settings` and the PUT answer carry `sources` (the layer each
  value came from) for the admin form's badges; the form sends only the keys
  that differ from what it loaded, so an untouched field never becomes an org row.
- `GET /api/admin/settings/history?key=&limit=` reads the caller's org only (from
  the session); the global layer's rows are added for a super admin; an actor
  outside the org is shown as "operator", without a name or an address.
