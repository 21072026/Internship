# 2026-12-31: decided meanwhile (#4765)

- A state check before the write is only half a check. Put the state into the `where` of an `updateMany`;
  zero rows means somebody decided first.
- `updateMany` with an empty `data` returns `count: 0` without touching the row. A PATCH that may carry no
  column of its own (only an image, or nothing) needs `updatedAt: new Date()` in `data`, or it reads as a conflict.
- Such a race can be tested without luck: change the row in an open transaction, send the request, commit two
  seconds later. The route reads the old state, waits for the lock and meets the new one
  (`e2e/decided-meanwhile.spec.ts`).
