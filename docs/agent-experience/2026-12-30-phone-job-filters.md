# 2026-12-30: filters on a phone (job board, applicant board)

- `PhoneFilters` is the fold for list filters. In a grid form keep `sm:grid` on the form: the
  component becomes `sm:contents`, so its children stay grid cells on a wide screen.
- A list has three different empty screens: failed (`LoadErrorLine`), no match (`NoMatches`), nothing
  yet (`EmptyState`). Setting the data to `[]` in a `catch` silently picks the wrong one.
