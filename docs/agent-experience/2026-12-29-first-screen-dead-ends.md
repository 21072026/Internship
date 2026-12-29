# 2026-12-29: dead ends on the first screens

- Deleting a `Source` empties `User.sourceId` (optional relation) and leaves the SOURCE login alive.
  Every route behind `ownSourceId()` then answers 403. Seeding a SOURCE user without a source
  reproduces that state; it is not only a seeding mistake.
- `loadJson()` answers `closed` for 401/403/404. A screen that keeps only `failed` shows its
  "nothing here yet" text for a refusal, so ask what `closed` should look like for that reader.
- When `main` stops compiling after two green PRs merge together, look for an open PR with the fix
  before writing another one.
- `<input type="email">` accepts `name@company`; `z.email()` does not. A public route should say
  which field it refused, otherwise the form blames the server.
