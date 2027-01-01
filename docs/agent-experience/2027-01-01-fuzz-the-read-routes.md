# 2027-01-01: Ask every read route an impossible question

- 371 GET routes × odd query values (a 20-digit page, `2026-13-45`, an unknown enum) took two minutes
  against a local production build and found 33 server errors that no reading had found.
- `Math.max(1, parseInt(x) || 1)` has no upper bound: 20 digits become an offset Prisma refuses. Use
  `pageNumber()`; `/^\d{4}-\d{2}-\d{2}$/` is not a date check, use `isDay()` or `dayText`.
- An `<input type="date">` without `max` takes a six-digit year, and `new Date('20266-05-01')` is invalid.
- Concurrent requests also surfaced a deadlock in "seed on first use" code; `withWriteConflictRetry()` fits it.
