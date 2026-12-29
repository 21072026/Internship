## 2026-12-29 — CI watchdog: a red stress run that overlapped a deploy (#4265)

- **Before reading a red load test as a capacity problem, compare its clock with the deploy runs.**
  The stress run started at 10:04:59 UTC, the prod swap job at 10:05:06, and the image pull lasted
  until 10:07:39. The run's `stress-summary` artifact and the swap job's log are enough to see it.
- GitHub fired the 02:30 UTC cron at 10:04, so a quiet hour in `cron:` does not keep a scheduled run
  away from working-hours deploys. `scripts/wait-for-deploys.mjs` does; reuse it for another load test.
- The overlap is a likely contributor, not a proven sole cause: the next undisturbed run decides.
