# Records an account cannot open (2026-12-30)

- Open every `[id]` page once with an unknown id per role. The seven found this way had four different
  answers, one of them a blank page (`loadJson` answers `closed`, and the view only knew `failed`).
- Use `<MissingRecord backHref>`; in a server page, call `notFound()` and put it into that segment's
  `not-found.tsx`, which keeps the shell and the 404 status.
- 403 on a record is not a failed load: "try again" can never help. A handed-over mentee is that case.
