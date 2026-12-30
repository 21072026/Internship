# 2026-12-30: company logo upload (#4558)

- A field that asks for an image **address** cannot work in this app: the enforced CSP is
  `img-src 'self' data: blob:`. Next to every `<img src={…Url}>` with a stored value, ask where the
  value comes from. `shownLogoUrl()` is the check; an upload is the feature.
- A broken image is invisible in our tests: a spec that asserts `toBeVisible()` on an `<img>` passes
  for a blocked one. Assert `naturalWidth > 0`.
- A new table that references `Company` needs a decision in `src/lib/mergeCompanyPlan.ts`
  (`merge-coverage.test.mjs`) and a line in `scripts/sanitize-db.mjs` when it holds files.
