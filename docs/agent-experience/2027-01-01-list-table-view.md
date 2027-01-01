# A second form for a card list (2027-01-01)

- Render one form at a time. Two forms side by side, one hidden by CSS, double every test id and name.
- A width query that picks the form in JavaScript also needs `, print`: paper is narrower than `md`, so the
  page would switch back to cards while it prints.
- A table whose rows carry a `MoreMenu` must not sit in an `overflow-x-auto` box: the menu of the last row is
  cut off. Hide secondary columns on narrow screens instead (`hidden lg:table-cell print:table-cell`).
