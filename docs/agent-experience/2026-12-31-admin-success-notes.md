# A row that disappears needs a sentence (#4906)

- When a success only removes the row, the reader cannot tell "done" from "lost". Say where it went, and use the toast's
  action for the way back when the step can be reversed.
- "Undo" runs later than the click that made it. Call the current handler through a ref: the closure it was created in
  still holds the old tab and filters.
