# 2026-12-30: mentor directory (#4630)

- `grep -L useListState $(grep -rl "setPage(" src/app)` lists the pages that still keep a list's state
  outside the address.
- Removing a dictionary key also needs a look at `src/i18n/verticalOverlays.ts`; only `tsc` says so.
