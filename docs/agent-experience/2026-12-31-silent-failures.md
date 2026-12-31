# 2026-12-31: failures that stayed silent (#4757, #4760)

- `.catch(() => null)` on a delete turns "the database refused" into "deleted". `deleteMany()` is quiet
  about a row that is already gone and throws on a refusal, so it needs no catch.
- Look for the pattern in `src/lib` too: "calendar disconnected" was reported from a helper two calls
  below the route, while the tokens were still stored.
- An `auditLog.create` without `orgId` works everywhere except in the tenant's audit stream, and nothing
  there says a row is missing. `scripts/test/audit-rows-name-their-org.test.mjs` finds it.
- Before a client removes its local copy, check that the server took every entry, not that the request ended.
