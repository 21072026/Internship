# Exporting a list that stops at a number of rows (#4980)

- A list route with a `take` cap is no source for its file. Move its `where` into a lib and let the export run its own
  query with it (`inquiryListWhere()`); a route that pages can be read with `everyPage()`.
- A note for a locked export is wider than the button it replaces. Look at the header on a phone in an organization
  **without** the feature: the row must wrap there.
- In a container without DNS, Playwright's `page.request` cannot resolve `marketing.localhost`, the browser can. Use
  `page.evaluate(() => fetch(…))`.
