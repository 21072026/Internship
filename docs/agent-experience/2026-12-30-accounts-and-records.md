# Accounts and records (#4751)

- `isActive: true` selects records too: a typed-in or imported person, and every marketing lead, is an active
  MENTEE row with a sentinel password. Ask what the query is for. Sending to members, counting sign-ups or
  two-factor: add `HAS_LOGIN_WHERE` (`src/lib/menteeAccount.ts`). Pipeline, candidates, duplicates: do not.
- `docs/contact-permission.md` said announcements go to signed-in users, the query did not. When a rule is
  written down, test the query against it.
- Left as is on purpose: nudges (a rule may address leads, the outbound approval holds them) and the count of
  sessions an SSO switch ends (it must match what the sweep touches).

## Admin writes without a trace

- 24 admin routes changed templates, forms, surveys, agreements or matching and left no entry. A new write calls
  `logAdminChange()` after it succeeded; the detail is the title of the thing, never text about a person.
- To find such gaps, list the route handlers that write and grep for the logger one import deep. The result is now
  a test (`admin-writes-logged.test.mjs`) with a reason next to every route that logs nothing.

## Shared records (#4754)

- Deleting a company left no trace at all, because the route sits outside `/api/admin`. Check `/api/companies`,
  `/api/cohorts` and their like whenever a rule is made for "admin writes".
- `.delete(…).catch(() => null)` followed by `{ ok: true }` reports a refused delete as done. `deleteMany` is quiet
  about a row that is already gone and still throws on a refusal.
- `seedUser(…, 'ADMIN')` has no organization: it can create a programme and is refused (`cross_tenant`) when it
  deletes it. Use `seedTwoTenants()` for create-then-delete tests.
