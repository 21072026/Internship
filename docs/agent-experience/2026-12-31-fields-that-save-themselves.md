# Fields that save themselves (2026-12-31)

- `<input type="date">` fires `change` for every valid date on the way while a year is typed (0002, 0020, 0202, 2027).
  A handler that writes must wait for blur or Enter: `<SavedDateInput>`. Playwright's `fill()` sets the whole value at
  once and never shows this; type with `page.keyboard.type()`.
- A focused number field counts the mouse wheel as a step as soon as the page has any wheel listener, and React adds one.
- `useUnsavedChanges(boolean)` works for an editor that knows whether it is dirty. Never turn the value into `null`
  while saving: the next value becomes the saved state, so a refused save loses the guard.
- One `next build` plus one browser run fit in 16 GB; a `tsc` beside them does not.
