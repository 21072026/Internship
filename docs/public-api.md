# The public API (`/api/v1`)

The key-authenticated, read-mostly API integrators build on (epic #1977). The
machine-readable description is `GET /api/v1/openapi.json`; this page is the
contract behind it and the rules for adding to it.

## The door

Every `/api/v1` route goes through `withApiKey(request, scope, handler)`
(`src/lib/apiKey.ts`, #1546): rate limit → key → scope → organisation binding →
product module (MKT-6b) → plan (`INTEGRATIONS_API`) → period quota, then the
handler runs inside the key's tenant context. `npm run check:api-key-routes` fails a route that skips it,
asks for an unknown scope, or is missing from the OpenAPI document. A handler
still scopes its own query by `key.orgId` — a cross-tenant read must not wait
for `MT_ENFORCE_ISOLATION`.

**A key without an organisation is refused, on purpose (#2311).** A key carries
the `orgId` of the admin who minted it (`resolveOrgId(session)` in
`POST /api/admin/api-keys`). If that is `null`, `withApiKey()` answers
`403 org_unbound` before any handler runs. This is the decision, not a gap:
the handler scopes by `key.orgId`, so an org-less key would either read every
tenant (an unscoped query) or need a guessed fallback — and "fall back to the
default org" is exactly the silent widening the door exists to prevent. No real
account is org-less: registration, invitation acceptance and the seeder all
assign one (`defaultOrgId()`, `src/lib/defaultOrg.ts`). The only org-less admins
are test fixtures made with `seedUser()`; a spec that exercises `/api/v1` gives
its admin an org first (`e2e/integrations.spec.ts`, `e2e/api-explorer.spec.ts`).
Do not "fix" a red spec by relaxing this check.

## The contract (#1988, `src/lib/api/v1.ts`)

One module, so the eighth endpoint does not invent its own shape.

| Piece | Helper | Rule |
|---|---|---|
| List envelope | `apiOk(data, page)` | `{ data, page: { nextCursor, hasMore } }`; a single resource is `{ data }` |
| Errors | `apiError(status, type, title, detail?, extra?)` | RFC 9457, `application/problem+json`, a stable `type` slug from `API_ERROR_TYPES`; clients switch on `type`, never on `title`/`detail`. `error` repeats the message for pre-#1988 clients |
| Query | `parseListQuery(request, resource)` | `limit` (default 50, **clamped** to 200), `cursor`, `updatedSince` (strict ISO-8601 with a zone, inclusive) |
| Cursor | `encodeCursor` / `decodeCursor` | opaque base64url of `(updatedAt, id)` + an HMAC that also binds the resource |
| Keyset | `keysetWhere(query)`, `KEYSET_ORDER`, `paginate(resource, rows, limit)` | ascending `(updatedAt, id)`, fetch `limit + 1` |

Error types: `invalid_api_key` (401 — unknown, expired and revoked look the
same on purpose), `insufficient_scope`, `org_unbound`, `feature_locked` (403),
`capability_unavailable` (403, MKT-6b — see below), `rate_limited`,
`quota_exceeded` (429, with `Retry-After`), `validation_failed` (400, with
`fields[]`), `not_found` (404), `internal_error` (500, with `requestId`).

The door answers an exception too (#4275): `withApiKey()` catches it, logs it, reports it to
the error tracker and returns `500 internal_error`; the body never says what failed. A path
that does not exist under `/api/v1` is a `404 not_found` problem document from the catch-all
`src/app/api/v1/[[...path]]/route.ts`, for every method and without a key (the paths are
public in the OpenAPI document). A `401` carries `WWW-Authenticate: Bearer`.

## Scopes follow the product (MKT-6b, `src/lib/apiScopes.ts`)

Every scope belongs to one vertical capability (`SCOPE_CAPABILITY`), and so does
every top-level `/api/v1` segment (`V1_PREFIX_CAPABILITY`; `null` for `me`,
`openapi.json`, `exports`, `imports`, whose scope is decided per request). A
MARKETING org has no internship hiring module, so `hiring:read`
(`/requisitions`, `/offers`, `/interview-requests`) is:

- **not offered** — `GET /api/admin/api-keys` lists `availableScopes` for the
  org's product, and the admin screen renders the same list;
- **not granted** — creating a key with it answers `400 scope_unavailable`
  naming the scopes (admin and SOURCE self-service paths). The request is refused
  whole, never silently narrowed;
- **not honoured** — a key that already stores it (minted before this rule, or
  in an org whose vertical changed) keeps the row untouched, but the door answers
  the hiring routes `403 capability_unavailable`, and the scope is dropped from
  what the handler sees (`/me`, exports). The admin key list shows it as
  `ignoredScopes`, struck through. Deleting it was rejected on purpose: a write
  to someone's credential by a read path, irreversible if the vertical is ever
  corrected, for no security gain — the door already refuses.

**Webhook events** follow the same rule (`WEBHOOK_EVENT_CAPABILITY`,
`src/lib/webhookEventCapability.ts`): offer, requisition, application, interview
and company-interest events are `placements`; evaluations and weekly reports
`evaluations`; the mentor application, goals and a pairing's end date
`mentorship`. A MARKETING org is not offered them (`eventTypes` of
`GET /api/admin/webhooks`), cannot subscribe to them (`400 event_unavailable` on
the admin and SOURCE forms, `422 validation_failed` / `event_unavailable` on
`POST /api/v1/hooks`), and the fan-out never delivers one. A stored subscription
that names one keeps its row; the admin list shows the event as `ignoredEvents`.
Relationship, stage, hand-off, interaction, meeting and `user.created` events stay
`pipeline`: the MARKETING sales flow runs on the same rows.

INTERNSHIP carries every capability, so nothing changes there.
`npm run check:api-scope-capabilities` (CI) also fails a public webhook event with
no capability or a stale entry, and fails a scope or a `/api/v1` prefix
with no capability, a stale entry, and a route whose `withApiKey` scope disagrees
with its prefix.

Three rules are load-bearing:

- **A bad cursor is a 400, never page one.** A tampered cursor, a cursor that
  is not one, and a cursor minted by another list are all `validation_failed`.
  Falling back to the first page would hand a broken client the whole set again
  while looking healthy (the #831 "allowlist by omission" lesson).
- **The walk is ascending.** A row edited while a client pages moves to the end
  of the walk and is met again, rather than slipping behind the cursor. Clients
  dedupe on `id`.
- **Every paged model has the index.** A resource paged by `(updatedAt, id)`
  carries `@@index([orgId, updatedAt, id])` (additive only, never a re-key).

## Resources (#1990)

| Path | Scope | Tenant anchor | Filters |
|---|---|---|---|
| `/candidates` | `candidates:read` | `User.orgId` | `email` (exact; matched, never returned) |
| `/relationships` | `relationships:read` | `MentorshipRelation.orgId` | `status`, `stage`, `mentorId`, `companyId` |
| `/interactions` | `interactions:read` (+ `interactions:read_notes` for the note body) | the relationship's org | `relationId` |
| `/meetings` | `meetings:read` | the relationship's or project's org | — |
| `/companies` | `companies:read` | `Company.orgId` | — |
| `/requisitions` | `hiring:read` | `Requisition.orgId` | `status`, `companyId` |
| `/offers` | `hiring:read` | the relationship's org (`Offer.orgId` is nullable) | `relationId`, `companyId` |
| `/interview-requests` | `hiring:read` | `InterviewRequest.orgId` | `requisitionId`, `companyId` |
| `/support/reports` | `support:read` (+ `support:read_screenshots` for `/{id}/screenshot`) | `SupportReport.orgId` | `status`, `type`; `since` = `updatedSince` |

Every list has a `/{id}` twin returning the same object (`src/lib/api/v1Resources.ts`
holds the one `select` + serializer per resource); another org's id is a `404
not_found`, exactly like a missing one. Filters go through `parseFilters()` — an
unknown value is a `400`, never an empty page.

**The PII line:** no resource carries an e-mail address or phone number; an
interaction's note body is returned only to a key that also holds
`interactions:read_notes`; an offer never carries compensation; a meeting's
external guests are a count, never names. A meeting with neither a relationship
nor a project (a group-conversation call) has no org anchor and is not exposed.

`updatedAt` on `MentorshipRelation`, `InteractionLog`, `Meeting` and
`Requisition` was added for the keyset (#1990) with `@default(now())`, so
existing rows start at the deploy instant. A delta walk does not see everything: deletions
are not reported, and a candidate's `stage`, a company's `openRequisitionCount` and the `attributes` and `tags` of both change
without moving that row (the spec says so per field). It is stamped by Prisma; a raw SQL
`UPDATE` does not move it.

The async bulk export is #3002.

### Support reports (read only, `src/lib/api/v1Support.ts`)

`GET /api/v1/support/reports[/{id}]` returns the org's in-app bug reports and feedback
(`SupportReport`, #3130) to a key holding `support:read` — never a default, never in the
sandbox, granted by an admin to the one key that triages. A page holds at most **50** (a
larger `limit` is clamped). What leaves: id, type, status, rating, the reporter's **name and
role** (no e-mail, no user agent), the page, the build, the description, the request ids and the
console / failed-request context — every free-text and URL field re-masked on the way out by the
**one** masking path, `src/lib/feedbackContext.ts` (no second masking code). The screenshot is
`GET …/{id}/screenshot` and needs `support:read` **plus** one of two scopes:
`support:read_screenshots` (any report's) or `support:read_shared_screenshots` (#3936: only a
report whose screenshot an admin shared for the feedback review, `screenshotShared: true` in the
report; any other answers 404, like a report without one). The replay and attachments are not
exposed. **One write** (#3937): `PATCH …/{id}` with `support:triage` sets `status` (NEW, TRIAGED,
IN_PROGRESS, WONT_FIX, and — since #3972 — RESOLVED, only when the report then has at least one PR
link and a reporter note, else 422 `resolve_needs_pr_and_note`), `issueUrl` (an issue of this repository, stored as
`reviewIssueUrl`; null takes it off), `prUrl` (#3972: a pull request of this repository, added to
`prLinks` — the same rule as the admin's card, #3928; removing one stays the admin's) and
`reporterNote` (#3972: the answer the reporter reads in their own list, null takes it off); nobody is
mailed, and the only signal is the reporter's in-app bell when the report becomes RESOLVED; any other key is 422, and each change writes one
`API_SUPPORT_REPORT_TRIAGE` AuditLog row (old → new; the note's text is not copied into it). The row
is guarded on the version read: an admin's edit in between answers 409 `conflict`. The report object
carries `prLinks` (number + URL) and `reporterNote` / `reporterNoteAt`. Every read writes one `AuditLog` row
(`API_SUPPORT_REPORT_LIST` / `_READ` / `_SCREENSHOT`, actor `api_key:<id>`, detail = key + report
**ids only** — never the text). There is no write: status changes and replies are a later
`support:write`. Support tickets (`SupportTicket`, a conversation without an `orgId` of its own)
are a separate follow-up.
## Writes (#1994, `src/lib/api/v1Write.ts`)

A write route is `withApiKey(request, '<resource>:write', (key) => apiWrite(request, key, schema, handler))`.
`withApiKey` stays the one door (the static guards look for it); `apiWrite` adds:

| Step | Rule |
|---|---|
| Write bucket | 30 writes a minute per key (`WRITE_RATE_LIMIT`), on top of the shared 120/min window → `429 rate_limited` |
| Body | JSON, ≤ 64 KB, the route's zod schema → `422 validation_failed` with `errors: [{ path, code, message }]` |
| `Idempotency-Key` | optional, 1–200 printable ASCII. Same key + same request → the stored 2xx replayed with `Idempotent-Replayed: true`, handler not run. Same key + different request → `409 idempotency_key_reused`. Still running → `409 idempotency_in_progress` + `Retry-After` |
| Record | every 2xx leaves a `logActivity` row whose detail names `api key <id>`; the handler names the action and target with `writeOk(response, { action, targetType, targetId })` |

Only successes are remembered (`ApiIdempotencyKey`, a tenant model): a refused
or failed write frees its key, so a caller that fixes its body can retry with
it. So does a request whose process died before it answered: after 10 minutes a retry
of the same request takes the key over (#4315). Rows are replayed for 24 hours and swept nightly at 03:40 (the count is
logged every night). A stored body over 32 KB is replayed as its status alone.
Domain events are emitted by the domain writer the handler calls, never by
`apiWrite`, so an API write and a UI write of the same thing emit the same event.

Query-parameter problems stay `400` with `fields[]`; body problems are `422` with
`errors[]`.

**Demo:** the demo instance refuses `/api/admin/api-keys` (`src/lib/demoMode.ts`),
so no key can exist there and the write API is unreachable — no entry of its own.

## Write endpoints (#1996)

| Operation | Scope | Domain path | Domain refusals |
|---|---|---|---|
| `POST /candidates` | `candidates:write` | `prisma.user.create` as MENTEE in the key's org, password nobody knows (claimed by reset) — like the CSV import | `409 duplicate_candidate` (`matches[]`): e-mail in use in this world (id only if in the key's org); a look-alike by `findPossibleDuplicates` unless `allowPossibleDuplicate: true` |
| `PATCH /candidates/{id}` | `candidates:write` | `planFieldUpdates(…, { authoritative: true })` (`src/lib/externalSyncPolicy.ts`) — a blank value is no opinion; `attributes` (the organisation's own fields by key) through `saveRecordAttributes()`, all or none, `""` takes a value off | `.strict()`: `role`, `orgId`, `email`, credentials → `422 unrecognized_keys` |
| `PATCH /relationships/{id}/stage` | `relationships:write` | `stageMoveData()` + guarded `updateMany` + `recordStageMove()` (actor null, cause `api key <id>`) — history, notification, webhook, SLA | `422 unknown_stage` (keys, not labels), `422` drop-off reason, `409 invalid_transition` (not ACTIVE), `409 stage_gate_blocked` (the stage's entry gate is not met; `gate` names what is missing — #1589), `409 stage_conflict` (moved meanwhile) |
| `POST /interactions` | `interactions:write` | `createInteraction()` (`src/lib/interactionWrite.ts`), shared with `POST /api/interactions` — one `interaction.logged` | `404` for another org's relationship |

The free-core rule holds: the scopes gate *programmatic* access only; a mentor
logging the same interaction in the app never meets a gate. The queued bulk
import is #3015.

## Connector handshake and REST hooks (#2002)

- **`GET /me`** — the one route any live key may call (`withApiKey(request,
  ANY_LIVE_KEY, …)`; `check:api-key-routes` allows it only for the files in
  `ANY_SCOPE_ROUTES`). It answers the key's id, org, scopes, expiry, minute
  window and period quota — no user or candidate data. Plan gating still applies.
- **`POST /hooks`** `{ targetUrl, event }` → `201 { data: { id, …, secret } }`
  (scope `hooks:write`, on the write floor). Same SSRF guard as the admin form
  (`422 unreachable_target`), at most `MAX_HOOKS_PER_KEY` (25) per key
  (`409 limit_reached`), the secret returned once.
- **`GET /hooks`** — the calling key's own subscriptions, no secrets.
- **`GET /hooks/{id}`** — one of them. `active` says whether it receives anything:
  it is false once the hook was auto-disabled, with `disabledAt` / `disabledReason`
  (#4304; before, a disabled hook still read as active). There is no re-enable for a
  key: an admin does it, or the connector deletes it and subscribes again.
- **`GET /hooks/{id}/deliveries?limit=`** — its last attempts, newest first (25,
  at most 100), without a cursor and without the receiver's response body.
- **`DELETE /hooks/{id}`** — ownership is in the delete's own `where`
  (`apiKeyId` AND `orgId`); any other id (another key's, an admin's, another
  org's) is the same `404`.

`Webhook.apiKeyId` / `source` are nullable and additive; admin-created rows keep
`null`. Delivery uses `liveSubscriptionsWhere()` (`src/lib/webhooks.ts`): a
key-owned subscription stops receiving the moment its key is revoked or expires.
`/api/v1/hooks` is on the demo blocklist for the same reason as
`/api/admin/webhooks`.

## Company-owned keys (#2006, `src/lib/companyApiKeyRule.ts`)

A COMPANY owner mints keys for their own data at
`POST/GET/DELETE /api/company/integrations/api-keys` — no ADMIN involved. Such a
key carries `ApiKey.companyId` and three rules hold for it:

- **Ceiling.** Its scopes never exceed `COMPANY_KEY_SCOPE_CEILING` (`hiring:read`
  today). A request above it is `403 scope_above_ceiling` naming the scopes, never
  a narrowed grant. Self-served keys always expire (≤ 12 months).
- **Fail-closed door.** `withApiKey(request, scope, handler, { companyScoped: true })`
  is how a route says "I narrow every read to `key.companyId`" (via
  `companyOnly(key)`). A company key on any other route — exports included, though
  its scope would match — answers `403 company_key_not_allowed`. A new route is
  therefore closed to company keys until it opts in **and** filters.
- **Oversight.** The admin key list (`/api/admin/api-keys`) shows the company a
  key belongs to and who issued it; the admin can revoke it like any other. The
  company list and revoke only ever match the caller's own company (another
  company's id is a 404). Mint and revoke write `apikey.created` /
  `apikey.revoked` at `warning`, like the admin path.

Today's company-scoped routes: `/requisitions`, `/offers`, `/interview-requests`
(list and item) and `/me`.

### Source-owned keys (`src/lib/sourceApiKeyRule.ts`)

A SOURCE owner (a referring institution) gets the same surface with the same
three rules, over the candidates it referred:
`POST/GET/DELETE /api/source/integrations/api-keys` and the `/source/integrations`
page (the shared `OwnerApiKeys` screen). The key carries `ApiKey.sourceId`; the
ceiling is `SOURCE_KEY_SCOPE_CEILING` (`candidates:read`); a route opts in with
`{ sourceScoped: true }` and filters with `sourceOnly(key)` (`User.sourceId`);
anything else answers `403 source_key_not_allowed`. Which source is the caller's
is `ownSource()` (`src/lib/sourceIntegrations.ts`, through `sourceIdForUser`), and a
SOURCE account without one gets `403 source_not_assigned`. Source-scoped routes:
`GET /candidates` (list and item) and `/me`.

### Source-owned webhooks (`src/lib/sourceWebhookRule.ts`, `sourceWebhookScope.ts`)

`POST/GET/DELETE /api/source/integrations/webhooks` registers a hook with
`Webhook.sourceId` (`source: 'source'`, at most 10 per source) — the company
hook's twin. Its events must be in `SOURCE_WEBHOOK_EVENTS`, the events whose
subject is one candidate: `user.created` (a MENTEE account) and the mentorship
events (`mentorship.created`, `pipeline.stage_change`, `mentorship.lifecycle_changed`,
`mentorship.transferred`, `mentorship.ending_soon`, `mentorship.extended`). Hiring
records stay the company's. At delivery `sourceReceiverCheck(event)` resolves the
candidate (the account, or the relation's mentee) in the event's org and delivers
only when its `sourceId` is the hook's; anything unresolvable is not delivered.
Fan-out and `replayRecentEvents()` apply both owner checks through one
`ownerReceiverCheck()` in `src/lib/webhookDelivery.ts`. The `/source/integrations`
page uses the shared `OwnerWebhooks` screen.

### Company-owned webhooks (`src/lib/companyWebhookRule.ts`, `companyWebhookScope.ts`)

`POST/GET/DELETE /api/company/integrations/webhooks` registers a hook with
`Webhook.companyId` (`source: 'company'`, at most 10 per company). Its events must
be in `COMPANY_WEBHOOK_EVENTS` — the hiring events whose subject is one company's
(applications, interview requests, panel outcomes, offers, a filled requisition,
the company's own interest flags); anything else is `403 event_above_ceiling`.
Same SSRF guard, plan gate, one-time secret and warning-level audit as the admin form.
`PATCH ?id=` with `{ "enabled": true }` resumes a hook that was switched off after a
failure streak (#4351, the SOURCE route too); it never lifts an admin's own pause (`active`).

**The check is at delivery, not only at registration.** `fanOutWebhookEvent()`
asks `companyReceiverCheck(event)` per company hook: the event must be in the list
**and** its subject record (looked up by the payload's id, in the event's org) must
belong to the hook's company. An event that cannot be resolved is not delivered.
So an admin widening a company hook's event list later still sends it nothing of the
programme's, and `replayRecentEvents()` applies the same filter. Org-wide hooks are
untouched.

## Bulk candidate import (#3015, `src/lib/api/v1Imports.ts`)

- **`POST /imports/candidates`** `{ candidates: [...≤500], dryRun? }` →
  `202 { data: { id, status: 'PENDING' } }` with `Location`. Requires the scope
  `candidates:write` and goes through the write floor (Idempotency-Key, 30/min).
  The body limit is raised to 1 MB through `apiWrite(…, { maxBodyBytes })`, and
  that is the only difference. A key can have at most
  `MAX_OPEN_IMPORTS_PER_KEY` (2) imports queued or running
  (`409 limit_reached`).
- The **`api.import.candidates` job** runs the rows through THE import engine,
  `runImport` (`src/lib/importPreview.ts`). `parse` hands it the submitted rows
  as a one-column table, so there is no second parser. A dry run is the same
  call with an `apply` that writes nothing. Each row is judged by the rules of
  the single `POST /candidates`:
  - `createCandidateSchema` and the skill limits apply; a failure is ERROR with
    the field;
  - an e-mail already used in this product's world is SKIP `duplicate_email`.
    The match is named only when it is in the key's own org, and the lookup is
    one batched query (`findUsersInWorldByEmails`);
  - a repeat within the batch is SKIP `duplicate_in_batch`;
  - a look-alike, ranked against a pool loaded once, is SKIP
    `possible_duplicate` with the matches, unless the row sets
    `allowPossibleDuplicate`.

  The chunk size is 1, so a row is one `user.create`: created whole or not at
  all. The key is checked again (live, `candidates:write`, entitled) before the
  run. The submitted rows (`ApiImport.input`) are cleared when the run ends. On
  a retry after a dead attempt, rows already created are found by e-mail and
  skipped.
- **`GET /imports/{id}`** is visible only to the key that queued the import (any
  other id is 404). It returns the status and, once DONE, `counts` plus one
  report line per row (`row`, `key`, `status`, `reason`, `id`, `matches`).
  Imports are deleted 7 days after they were queued (nightly purge).
## Async exports (#3002, `src/lib/api/v1Exports.ts`)

A full snapshot of one resource without walking the cursor:

- **`POST /exports`** `{ resource }` → `202 { data: { id, status: 'PENDING' } }`
  with `Location`. On the write floor (Idempotency-Key, 30/min). The door is
  `ANY_LIVE_KEY` because the scope depends on the body. The handler calls
  `requireApiScope()` with that resource's read scope (`EXPORT_RESOURCES`)
  before it writes anything; a key without it gets the same 403 its list gives.
  A key can have at most `MAX_OPEN_EXPORTS_PER_KEY` (3) exports queued or
  running (`409 limit_reached`).
- The **`api.export` job** writes the file on the worker, never in the request.
  It reads every row of the key's org and builds them with the list route's own
  `select`, tenant filter and serializer, so there is no field and no row the
  list would not give. Note bodies follow the same rule: an interactions export
  carries them only when the key held `interactions:read_notes`, and that is
  recorded on the row as `withNotes`. The output is NDJSON, gzipped and stored
  in `ApiExport.content`, in the database like `CvFile`, because a file on one
  replica's disk is not on the other's. More than `EXPORT_ROW_CAP` (100 000)
  rows or more than 32 MB compressed makes the export `FAILED` with a code.
  The job is at-least-once: a READY or FAILED row is left alone, and the file is
  stored in one guarded update.
- **`GET /exports/{id}`**: only the key that made the export can read it; any
  other id is 404. A READY export carries a `downloadUrl` that is newly signed
  on each call. The signature is an HMAC over the id and an expiry 15 minutes
  out (never later than the file's own `expiresAt`, 24 hours after it was
  written).
- **`GET /api/exports/{id}/download?expires=&sig=`** is outside `/api/v1`,
  because every v1 route takes a key. It is listed in
  `scripts/route-auth-baseline.json`. The link is checked again on every use
  (`keyMayRead`): the making key must still be live, still hold the scopes, and
  its org must still be entitled to the API. Revoking a key kills every link it
  was given. A tampered, expired or orphaned link answers `403 invalid_link`.
- Expired exports are deleted in the nightly 03:40 slot
  (`purgeExpiredExports`); they stop being served at `expiresAt`.

## Sandbox key (#1992, `src/lib/api/sandboxKeyRule.ts`)

`POST /api/developers/sandbox-key` (no session — the `/developers` button) mints a key **only on
the public demo**: `DEMO_MODE=true` **and** a database whose name ends in `_demo` (the guard
`prisma/reset-demo.mjs` uses). Everywhere else it answers 404, so it cannot mint against a real
organisation even with the flag set by mistake. The key holds every `*:read` scope except
`support:read` (the demo's feedback button is used by real visitors) and nothing
that writes (`interactions:read_notes` is not a `:read` scope), is bound to the deployment's
default org (the synthetic seed), expires after 24 h and carries a daily allowance of 1000; minting
is limited to 3 an hour per address and 200 live keys. The demo seed grants the default org
`INTEGRATIONS_API` so those reads are not `feature_locked`.

## Deprecations

The policy (6-month window, `Deprecation`/`Sunset` headers, what counts as breaking) is
[`api-lifecycle.md`](api-lifecycle.md); the list below is `API_DEPRECATIONS` in
`src/lib/api/v1Lifecycle.ts` — add a row there and here together. The public portal is
`/developers` (#1992), rendered from this API's own OpenAPI document, never the admin one.

| What | Since | Removed on |
|---|---|---|
| `candidates` key on `GET /api/v1/candidates` (alias of `data`) | #1988 | 2027-01-31 |

## Published contracts (#1611)

Two tests stop a field rename from shipping green and silently breaking an integrator:

- **Responses** — `e2e/api-v1-response-contract.spec.ts` (`@smoke`) fetches EVERY GET operation
  in the served `/api/v1/openapi.json` with a key holding exactly the scopes those operations
  declare, and validates each body against that operation's own 200 schema with a strict
  validator (`e2e/helpers/strictSchema.ts`): every `required` key present and typed, and **no
  key the schema does not list**. A new GET path fails it until a row is seeded for it.
- **Webhooks** — each public event's payload is published under `x-webhooks.payloads`
  (`name@version` → JSON Schema of `data`, from the catalogue's zod schema via
  `src/lib/events/payloadSchema.ts`). `scripts/test/webhook-contract.test.mjs` compares them
  with the committed `scripts/test/fixtures/webhook-payloads.json` and checks the delivery
  itself: body `{ event, data, sentAt }`, `X-Signature` = hex HMAC-SHA256 of exactly that body
  under the hook secret, `X-Event`, `X-Delivery-Id` (and `X-Signature-Previous` for 24 h after a
  secret rotation).

When one of them goes red, the fix is never to edit the test until it agrees with the code:

- a **new** field in a response is documented in the schema in the same PR (additive);
- a **renamed or removed** field, or any webhook payload change, is a breaking change: add a
  new version (`version: 2` in `src/lib/events/catalog.ts`; a new field next to the old one with
  an entry under § Deprecations), and record a new event version in the fixture with
  `UPDATE_WEBHOOK_CONTRACT=1 npm run test:unit`.

## Adding an endpoint

1. A scope in `API_SCOPES` with its `SCOPE_ENTITLEMENT` and `SCOPE_CAPABILITY` entries, and
   a new top-level segment in `V1_PREFIX_CAPABILITY` (`src/lib/apiScopes.ts`).
2. The route: `withApiKey` → `parseListQuery` → a query filtered by `key.orgId`
   and `keysetWhere` → `paginate` → `apiOk`. No raw `NextResponse.json` for an
   error.
3. The path in `src/app/api/v1/openapi.json/route.ts`, reusing the
   `Limit`/`Cursor`/`UpdatedSince` parameters and the shared error responses, and its
   `operationId` and tag in `src/lib/api/v1Operations.ts` (#4320; an id is never renamed).
4. An e2e spec; a security boundary (scope, tenant) is tagged `@smoke`. A new GET is picked up
   by the response-contract spec automatically. Seed it a row there (§ Published contracts).
5. Never add `/api/v1/*` to a k6 scenario (rate-limited, one shared runner IP).
