# 2027-01-01: Look at the pages on paper

- `page.pdf({ printBackground: false })` shows what an office printer gives: a filled button with white
  text is an empty gap, and `overflow-x-auto` cuts a table at the paper's edge.
- Print rules for signed-in pages hang on `#main-content`; `<Button>` and `<ButtonLink>` are hidden on
  paper by themselves. An action built from a raw `<button>` needs its own `print:hidden`.
- An element with `w-0 min-w-full` collapses to one letter per line once its siblings are hidden.
