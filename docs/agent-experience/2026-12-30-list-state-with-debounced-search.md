# 2026-12-30: list state next to a debounced search box

- `/notifications` keeps the box in local state and commits it to `useListState` after the pause: one
  request per pause. An effect copies the address back into the box, for links to the same page.
- Look for `catch { setItems([]) }`: it turns a failed load into "nothing here yet".
