# 2026-12-31: a trigger nobody raised

- A picker can offer an event without a producer. `scripts/test/new-relation-announced.test.mjs` compares the list with the `emit()` calls.
- Starting such an event starts mail to real people. Switch the saved rules off in a REQUIRED `once` backfill: it runs before the container swap.
- Do not widen an event that already works (`mentorship.created`): live rules and webhooks would fire more often. Raise the wider event beside it.
- `tsc` beside `next build` runs this container out of memory and the build is what dies ("Killed" in its log).
