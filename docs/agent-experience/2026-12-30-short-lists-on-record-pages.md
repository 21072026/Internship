# 2026-12-30 — long lists inside record pages

- A card on a person's page that lists rows uses `useShortList(items, limit)` (`src/components/ui/ShortList.tsx`). Call `open()` after an add: a new to-do without a date sorts last, so the row the viewer just wrote would be hidden.
- It is a hook: on a page with early returns (loading, not found) call it above them, with `user?.… ?? []`.
