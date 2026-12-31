# One mentee, at most one active mentor

**Status:** enforced on every write path, and serialised per mentee
(see [Two assignments at the same moment](#two-assignments-at-the-same-moment-2286)).
Tracking: EPIC F / #419, #2286.

## The rule

A mentee has **at most one `ACTIVE` `MentorshipRelation` at a time.** This is not
up for debate and it is not a stepping stone to multi-mentor support: the whole
product is built on it. `pickMenteeRelation` renders *the* mentorship, the
portal shows *the* mentor, the pipeline board puts a candidate in *one* column,
and the dormant-first-contact nudge counts *the* relation.

It was always the intended rule — `POST /api/mentorship` and the
request-approval path have answered `409` for it since the beginning — but it
was enforced at **two of eight write paths**, by two hand-rolled `findFirst`s
that had drifted apart, and skipped entirely everywhere else.

## The one reader

[`src/lib/activeMentorship.ts`](../src/lib/activeMentorship.ts) owns the
question. `findActiveMentorship(db, menteeId, { exceptRelationId })` and
`hasOtherActiveMentorship(...)` take either the prisma singleton or a
`Prisma.TransactionClient`, so a front door can re-ask **inside** the
transaction that writes. Every refusal uses `ALREADY_MENTORED_ERROR`, whose
`error` string is byte-identical to the one `POST /api/mentorship` has always
returned (`e2e/dup-guard-transliteration.spec.ts` matches on it) and whose
`code: 'already_mentored'` is what the UI translates.

No hand-rolled copy of the filter is left in `src/`. There is exactly one seam:
`scripts/import-csv.mjs` is a `.mjs` file and `tsconfig.json` excludes
`scripts/`, so it carries the filter inline with a comment pointing here.

## The write paths, and what each one does now

| Path | Before | Now |
|---|---|---|
| `POST /api/mentorship` | 409, but read-then-write with the plan gate, an availability count and a stage lookup in between | 409 from a guard **inside** the `$transaction` that creates |
| `src/lib/mentorshipDecision.ts` (approve a request) | 409, guard outside an array `$transaction` | 409 from inside an interactive transaction; the request `update` also matches on `status: 'PENDING'`, so two concurrent approvals of one request cannot both win |
| `POST /api/mentorship/[id]/lifecycle` (reopen, `to: ACTIVE` from an ended state; `PUT` stopped taking `status` in #1770) | **nothing** — a `COMPLETED` relation could go back to `ACTIVE` beside another live one | 409, `exceptRelationId` excluding itself |
| `POST /api/register` (invitation auto-link, #51) | **nothing** — matched the `(mentorId, menteeId)` **pair** with no status filter, so pre-linking an existing mentee created a second `ACTIVE` relation *and notified the mentee* | no relation created, no "connected" notification, a `mentorship.autolink_skipped` ActivityLog entry and an admin notification. The same when the person the invitation names has been deactivated, benched or erased since (`mentorship.autoLinkUnavailable`, #4789) |
| `POST /api/invite` | **nothing** | 409 at invite time, while the admin is still looking at the form |
| `POST /api/mentor/mentees` | no guard (safe only because the mentee row was three statements old) | account + relation in one transaction, with the assertion inside it |
| `src/lib/mergeUsers.ts` | **nothing** — re-pointing `menteeId` carried a duplicate's differently-mentored `ACTIVE` relation over *alongside* the primary's | refused with `active_mentor_conflict` (409), naming both mentors; nothing is written |
| `src/lib/mentorTransfer.ts` (change a mentee's mentor, #2289) | **did not exist** — an admin closed the relation by hand and assigned again, two unlinked writes with the invariant false in between | one transaction, the guard inside it with `exceptRelationId`, and the old pairing closed as `ENDED_REASSIGNED` rather than `COMPLETED` |
| `POST /api/admin/relations/group` and `POST /api/admin/relations/[id]/participants` (group seats, #1804) | **did not exist** | every mentee of a GROUP — the pair's and each seat — is mentored by it; `findActiveMentorship` counts an open MENTEE seat, and both routes ask it per mentee inside the write's transaction (`src/lib/groupRelations.ts`). When the group's first mentee leaves by a re-match or a promotion, the others go on in a new group with the same mentor (`src/lib/groupContinuation.ts`, #4781) |
| `scripts/import-csv.mjs` | owner-scoped, no status filter — importing the same sheet as a second `--owner` added a second `ACTIVE` relation | the row is skipped, listed under `SKIPPED — already has an active mentor`, and the process exits 1 |

Seeders are clean by construction and stay that way: `prisma/seed-demo.mjs`
skips a mentee that already has any relation, and `scripts/seed-dummy.mjs`
truncates first and pairs only freshly created mentees.

### The supported way through the 409

An admin refused with `already_mentored` in the middle of a legitimate task —
*the mentor left the company and this mentee needs a new one* — is not supposed
to close the old relation by hand and then assign. That records a completion
that never happened. There is one operation for it:
**`POST /api/mentorship/<id>/transfer`**, or **Change mentor** on
`/admin/mentorship`, which closes the old pairing as `ENDED_REASSIGNED` and
creates the new one in the SAME transaction — re-asking the guard here with
`exceptRelationId` — so the invariant is never violated and never has a window
where the mentee has no mentor. A pairing with no history recorded under it is
corrected in place instead, with no second row at all. Full rule:
[`docs/mentor-transfer.md`](mentor-transfer.md) (#2289).

The refusal body itself now names the mentor in the way (`activeRelationId`,
`activeMentorName` — ADMIN-facing callers only), which is what lets the assign
dialog offer that path rather than only reporting the block.

### Why the merge refuses instead of closing one relation

Because stamping `completedAt` on the losing relation is not bookkeeping, it is
deciding who the mentee's mentor is — and it does five things the admin merging
two duplicate rows would never predict: it closes the post-mentorship
CV/document window (#854) on that mentor, flips the mentee's portal to an
archive and closes their own write actions, makes them certificate-eligible for
a mentorship that never finished, stops an in-flight dormant-first-contact
episode mid-way, and is irreversible. The losing relation is not a stub: it
carries interactions, goals, meetings, messages, evaluations, offers, questions
and stage history.

The resolution is human and cheap: one mentor closes their mentorship through
"Mark complete" on `/admin/mentorship`, which writes a real `StatusChange` and an
honest `completedAt`; then the merge runs clean. Nothing is lost by waiting — a
merge is never urgent. Same stance as the existing `linked_by_mentorship`
refusal five lines above it.

## What a violation costs

The dormant-first-contact nudge cap (`DORMANT_MAX_NUDGES = 2`) is spent on the
**relation**. A mentee with two `ACTIVE` relations therefore received **four**
"still interested?" e-mails out of two independent budgets — and the second one
already said we would not write again.
[`docs/dormant-first-contacts.md`](dormant-first-contacts.md) declares that
ceiling non-negotiable on sender-reputation grounds. `sendDormantCheckIns` now
also de-duplicates by person within a tick; that is a floor, not the fix. The
fix is the invariant.

## Reading the integrity report

The guards stop *new* violations and touch no existing rows, so the report shows
whether the live data holds an older one. Four read paths, one shared query:

- **`/admin/mentorship`** lists those mentees with their mentors above the list
  (`DoubledMentors.tsx`), and nothing when there are none. Links, no button.
- **`GET /api/admin/relation-integrity`** — ADMIN-only, read-only JSON. Returns
  `clean`, `offendingMentees`, `extraRelations` (the `ACTIVE` relations beyond the
  one each mentee may have) and a group per mentee naming every `ACTIVE`
  relation with its mentor, `startDate`, stage, `dormantSince` and
  `dormantNudgeCount`. There is no `POST` on that route and there never should
  be: remediation is "Mark complete" on `/admin/mentorship`.
- **Every deploy** prints the same numbers:
  `prisma/check-active-mentor-duplicates.mjs` runs in the idempotent-backfill
  block of `infra/deploy-prod.sh`. It is a **detector, not a gate** — it never
  writes and always exits 0, with `|| true` on top, because a detector that can
  red a deploy is one that gets removed the first time it fires.
- **Locally / over SSH:** `npm run check:active-mentors`.

Clean output looks like
`check-active-mentors: OK — no mentee has more than one ACTIVE mentorship (N active relations checked).`

If it ever comes back dirty, which mentor is the real one is a decision only a
person can make: close the other relation with "Mark complete".

## Two assignments at the same moment (#2286)

Asking inside the transaction is not enough on its own. MySQL InnoDB runs
`REPEATABLE READ`, where a plain `SELECT` takes no lock: two transactions could both
read "no active mentor", both insert and both commit.

So every transaction that makes a mentee's relation `ACTIVE`, or seats a mentee in a
group, starts with **`lockMentees(tx, [menteeId])`** (a `SELECT … FOR UPDATE` on the
mentee's own `User` row) and asks `findActiveMentorship()` after it. The second
transaction waits, then sees what the first one wrote and answers 409.

Two rules when you add a write path:

- **The lock is the transaction's first statement.** The first plain read fixes what the
  whole transaction sees; a guard asked after an earlier read would miss the relation it
  had just waited for. A caller that only knows the relation uses
  `lockRelationAndMentee()`, a stage move `lockForStageMove()` (it locks only when the
  move reopens a lost record).
- **Several mentees are locked in one call**, which orders them, so two admins working on
  the same people cannot deadlock.

`scripts/test/active-mentorship.test.mjs` fails when a file asks the guard inside a
transaction without one of these locks.

### Why not a unique index

The first plan was a nullable `activeMenteeKey` column (`menteeId` while `ACTIVE`, `NULL`
otherwise) with `@@unique`. It was dropped for the lock because:

- a mentee can also be mentored from a **seat in a GROUP** (#1804), a row in another
  table that no index on the relation can see;
- every writer that creates, closes, reopens or re-points a relation would have to keep
  the column right, and one that forgets protects the wrong person;
- `prisma db push` refuses the index as long as one violating row exists, which stops the
  deploy.

The lock covers both kinds of mentorship, needs no schema change and cannot fail a
deploy. What it does not cover is SQL written by hand past the application; the report
above finds that.
