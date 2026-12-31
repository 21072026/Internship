# "Select all" against the batch limit (#4900)

- For each bulk route compare its `.max(n)` with what the screen can tick: the page size, or the whole list.
  Two of ten screens could tick more than the route takes, and the answer was one "failed" for all rows.
- A bulk button sits beside harmless ones. If it mails, moves stages or closes accounts, more than one ticked
  row needs a question with the number in it. One row stays one click, like the row's own button.
