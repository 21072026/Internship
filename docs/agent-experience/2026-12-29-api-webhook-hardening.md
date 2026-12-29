# 2026-12-29 — API v1 and webhook hardening

- `check:tenant-queries` reads the query text: an ownership filter returned by a helper
  (`where: ownHooksWhere(key)`) fails it. Write `apiKeyId` / `orgId` inside each query and
  share only the `select` and the serializer.
- `node --test` runs TypeScript by stripping types, so a constructor parameter property
  (`constructor(readonly x: number)`) in a file it imports is a syntax error. Declare the field.
- A webhook has two "off" switches: `active` (a person paused it) and `disabledAt` (the failure
  streak did). Anything that shows or resumes a hook has to look at both. An owner may clear only
  the second one.
- `support-report-integrations.spec.ts` needs the mock server that Playwright starts itself, so it
  fails with ECONNREFUSED when `BASE_URL` points at an already running app. That is not a regression.
- When the CI queue is long, keep finished work on a local stack and open it as one PR. Every push
  costs close to an hour of runner time.
