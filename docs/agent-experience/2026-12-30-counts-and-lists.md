# 2026-12-30: a number and the list behind it

- The demo data has no archived person, no closed record with an old deadline and nobody in the
  re-engagement pool, so every count matched there. To compare a number with its list, seed those three.
- A number that links somewhere takes its `where` from the list's own filter (`?status=overdue`,
  `?status=unassigned`), not from a second query that looks the same.
