# 2026-12-29: public records need a next step

- A public page about one record (employer, project, story) is where a visitor lands from a shared link.
  Check three things there: what a signed-out reader can do, whether sign-in returns to the record, and
  what `og:description` says. `JoinHint` and `snippet()` cover them.
- `metadata` without `socialMetadata()` inherits the root share card: the link then shows the product,
  not the record.
