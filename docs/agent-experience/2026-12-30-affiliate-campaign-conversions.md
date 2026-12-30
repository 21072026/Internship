# 2026-12-30 · Affiliate campaign conversions (#3735)

- `check:erasure-coverage` judges only free-text columns by hand; a `VarChar(32)` is counted
  by itself, and listing it in the reason block fails as "stale entry".
- A table that gains columns needs a look at 1280 px inside its card: the partner portal's
  half-width cards cut the last column off while every locator assertion stayed green.
