# 2026-12-29: event outbox and one stage-write transaction

- **`test:unit:coverage` pins source text.** `scripts/test/trial-window-writers.test.mjs` recognises stage
  writers by regex. Moving a writer onto `stageMoveData()` / `moveStage()` needs its entry moved from the
  "inline" list to the "delegates" list in the same commit.
- **`check:tenant-queries` fails on a stale baseline too.** Removing a query means running it with `--shrink`.
- **A local `next start` is not the Playwright server.** `playwright.config.ts` sets switches that `.env` lacks:
  `SELF_SERVE_SIGNUP=true`, `E2E_ERROR_ROUTES=1`. Without them `signup-org.spec.ts` fails with 503 (or 201 where
  it injects a failure), and the code is fine.
- **An event emitted inside a transaction must be allowed to fail it.** The emitter swallows a failed write by
  design. `emitInTransaction()` rejects, so stage, history row and event commit together or not at all.
