# Errors of a long form on a phone (2026-12-30)

- An error box above the first field is off the screen when the button below the last
  one is pressed. Put it next to the button, and name a missing box at the box itself.
- A script that submits every public form empty at 390 x 700 and prints which
  `role="alert"` and which focused field are inside the viewport finds these quickly.
- `noValidate` without per-field messages turns an empty field into the server's general
  error. Use it only where the form words every field itself.
