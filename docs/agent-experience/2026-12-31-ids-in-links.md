# 2026-12-31: the id in a link (#4823)

- `/mentor/mentees/<id>` and `/sales/leads/<id>` take the **relation** id, `/admin/candidates/<id>` the
  **account** id. Both are cuids, so a swapped one type-checks and opens "not found". List every
  `` /<area>/${…} `` in `src` and read what is inside the braces.
- A test that counts a notification does not notice its link. Assert `link` too.
- Build a mentor's record link with `ownedRecordLink()` (`src/lib/ownedRecordLink.ts`): in MARKETING
  the same record lives under `/sales/leads`.
