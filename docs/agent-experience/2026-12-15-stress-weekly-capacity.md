## 2026-12-15 — stress (weekly) red again: it is a capacity gate, not a latency regression (#4069)

- **Read the stress p95 through Little's law first.** `scripts/stress-test.mjs` runs a fixed number
  of workers (25) with zero think time, so mean latency ≈ concurrency / throughput. The red run of
  2026-12-14 did 20.2 req/s → 25/20.2 ≈ 1.24 s mean (measured avg 1201 ms), p95 2701 ms; the one
  green run since the migration (2026-11-16) did 23.9 req/s → p95 2118 ms. Throughput has sat at
  20–24 req/s since October with 0 errors, so the gate flips on a few req/s of capacity noise.
- **The red streak starts with the host move.** Green through 2026-08-31 on the old box, red from
  2026-09-07 (first run after the 2026-09-06 migration), every week since but one. Nothing in a
  commit range explains that; one single-threaded Node container does.
- **`/api/health` slow under the hammer = the process is saturated.** Its p50 was ~1.1 s inside
  the run while an unloaded curl answers in ~0.4 s (mostly this container's RTT). A cheap route as
  slow as the pages means queueing in one event loop, not a heavy page. The script now prints and
  stores per-path p50/p95/max so the next red run says this without guesswork.
- **The k6 nightly (think time 1–3 s, per-endpoint budgets) stays green** — the user-facing
  latency budget holds; the flat hammer measures how many back-to-back requests one process serves.
- **Remaining per-request cost worth knowing:** anonymous `/auth/signin` still ships ~90 KB of
  dictionary JSON in its flight payload (shell 26 namespaces incl. analytics/meetings/projects,
  auth scope incl. `notifications` 32 KB). The over-inclusive scope scan picks common property
  names (`.mentor`, `.notifications`); tightening it is the code lever, `REPLICAS=2` the capacity one.

### Follow-up: measure the dictionary's share, then cut it
- **A/B the dictionary on a real production build, no DB needed.** `/auth/signin` renders with a
  dummy `DATABASE_URL`; a temporary env switch in `pick()` (`src/i18n/scope.tsx`) that ships no
  dictionary gave 42 → 64 req/s at 10 workers (one core). That bounded the lever before any edit.
- **A whole-directory scope is the leak, not the token scan.** `--why=notifications --scope=auth`
  pointed at one file, but the cause was `/auth/partner-accept` importing `notificationText.ts`,
  which every `/auth/*` page then paid for. Splitting `auth` per page (`NESTED`) removed it.
  A small throwaway BFS over the script's own `scanFile()` printing the import chain
  (entry → … → file) found each culprit in seconds.
- **Shell false positives come from plain lib files.** `verticals.ts`, `publicRoutes.ts`,
  `analyticsEvents.ts`, `textLimits.ts` … named `projects`, `mentor`, `goals` as capability/event
  identifiers. `// i18n-scopes: no-dictionary` is the tool for that; the script refuses it on a file
  that reads the dictionary. Result: `/auth/signin` 147 → 90 KB, 42 → 59 req/s.
- **Still in the shell by a true read:** `meetings` (MeetingLauncher in providers), the
  FeedbackWidget group, and `analytics` (only via `t.cookies.analytics`, a nested key the scan
  cannot tell from a namespace).
