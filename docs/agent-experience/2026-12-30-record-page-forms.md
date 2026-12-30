# Record pages: forms on request (2026-12-30)

- A form that is used rarely belongs behind a button on a record page; the spec that drives it then
  has to open it first. Find every such spec by the inner testids (`grep -rn "<testid>" e2e/*.ts`),
  not only the feature's own file: the advertising-objection step lives in the postal-campaign spec.
- `e2e/tsconfig.tsbuildinfo` is one line of about 1 MB: search `e2e/*.ts`, never `-r e2e`.
- `notes.{en,tr,de}` in a release fragment are arrays. A wrong shape stops `next build` at the end,
  so run `npm run check:release-fragments` before the build.
