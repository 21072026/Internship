# A selection bar needs its own row

- The candidates list's bar shared a row with the result count and had no `flex-wrap`: each new bulk
  action squeezed the others, and on a phone the last ones ran off the screen. It is now a full-width
  wrapping row. Look at German at 1280 px and at a phone after adding a button to such a bar.
- Small presentational parts of a big component (`FollowUpChip`) belong in their own file: a list page
  that imports them from the editor also gets the editor's dictionary namespaces.
