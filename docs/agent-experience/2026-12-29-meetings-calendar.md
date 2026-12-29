## 2026-12-29 — meetings and calendar round (#4354, #4362, #4369, #4370, #4378)

- **A click can be lost to a blur.** A chip field commits its draft on blur; the chip pushes the button below it away between press and release, and the click lands on nothing. Let the send button keep the focus (`onMouseDown` → `preventDefault`) and commit in its handler.
- **A response floor has to count people, not answers**, and an exact average next to an exact count gives away the latest answer by subtraction. Round it, drop the count, and move it in steps (`ownMeetingRating()`).
- **Backfilling an external system needs an "older than" line.** Filling a newly connected calendar races with the normal push of a row saved in the same second; only rows created before the connection are filled.
- **Microsoft Graph weeks start on Sunday by default.** An every-other-week rule needs `firstDayOfWeek: 'monday'` to match `seriesRule.ts`.
- **Read the shard's summary line, not only "N passed".** 16 passed of 17 was one failure.
- **Fast local run:** one production build, then three Playwright shards, each in its own network namespace (`unshare -n`) with its own cloned database: ~65 specs in 1.5 minutes.
