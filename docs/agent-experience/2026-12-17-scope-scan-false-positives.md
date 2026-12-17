# 2026-12-17 — i18n scope scan: bare literals and comment periods (#4116)

- Before trimming the scan, measure what a rule change drops: generate `scopes.generated.ts` with
  the old and the new regex, diff the (scope, namespace) pairs, then grep every dropped namespace's
  bare literal (`'ns'`) — here all 36 were capabilities, e-mail groups, route/tab keys, form fields.
- `.\s*ident` crosses newlines, so a comment sentence ending right before an object key
  (`… records.\n  sales: …`) reads as `.sales`. A file that never reads the dictionary is simplest
  marked `// i18n-scopes: no-dictionary`.
- Moving keys between namespaces: all three locale blocks in `dictionaries.ts` must change in one
  edit (the `tr`/`de` objects are typed from `en`); check `verticalOverlays.ts` for the same keys
  first, then `check:i18n`.
- Local e2e under `next dev`: a first-compile timeout is common; rerun the single test before
  calling it a regression, and compare with a stash of the change.
