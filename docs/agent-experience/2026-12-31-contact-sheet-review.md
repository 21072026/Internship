## 2026-12-31 — every admin page side by side (#4850)

- **Look at all pages as thumbnails, twelve to a sheet.** `next start` on the demo data, one
  1280×900 screenshot per page, pasted together with PIL. Reading the pages one at a time had
  missed that the menu did not follow the page on 26 screens: next to each other it is obvious.
- **`aria-current` has more values than `page`.** The menu row of a page behind a tab carries
  `aria-current="true"`, so a selector for `[aria-current="page"]` finds nothing there.
- **A `w-full` note inside a flex group sets the width of the whole group.** `w-0 min-w-full`
  fills the row the buttons make without widening it.
