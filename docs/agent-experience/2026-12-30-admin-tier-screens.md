# 2026-12-30 — admin screens per tier

- A page is written and tested as an `ORG_ADMIN`. Walk it once as an `OBSERVER` and once as a `PROGRAM_ADMIN` (with and without a grant), and collect the visible buttons and every 403: that list is the work list.
- A new write control in the admin area goes into `<May permission="…">` (`src/lib/adminTierClient.tsx`) with the permission its route asks for; a page whose API reads the whole organization gets `orgWide` in `src/lib/navLinks.ts`.
- A quoted permission such as `'org.invite'` counts as a dictionary use for the i18n scope scan (`'ns.key'`). In shared chrome it pulls the whole `invite` namespace in; ask `pageClosedForTier()` there instead.
