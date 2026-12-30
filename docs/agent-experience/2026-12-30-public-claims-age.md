# Public claims age like code

- `/trust` was correct when written and wrong three months later: the server moved, an off-site
  backup was added, six integrations shipped. The rule "update the register in the same PR" was
  written down and nobody noticed it being missed. A test that compares the list with
  `.env.example` notices. When a page says "cannot fall behind the code", look for the check first.
- An outdated page can also undersell: it said "nothing filters by organization today" long after
  `check:tenant-queries` and the flag-off leak matrix existed.
- Turkish has no pronoun to grep for. The informal address hides in endings (`-ırsın`, `-diğin`) and
  bare imperatives (`yaz`, `seç`). The unit test catches the endings; read the imperatives.
- `iste` → `isteme` as a noun reads as "do not ask for". Use `isteyin`.
