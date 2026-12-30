# 2026-12-30: a plan request from a signed-in company

- It is a `CompanyInquiry` born with `convertedCompanyId`, so it needs no table of its own. What
  marks it is `referrer = IN_APP_REQUEST_REFERRER`; a public form never stores a bare path.
- A 403 on a company route has at least two causes, the seat and the plan. Read `code` before
  showing the upgrade prompt.
- `UpgradePrompt` speaks to admins (du/sen) and to companies (Sie/siz): company texts have their own keys.
