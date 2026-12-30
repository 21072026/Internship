# 2026-12-30: A company's first day

- Walk a role with a fresh account and **without** answering the cookie banner. The e2e storage state
  is pre-consented, so no spec sees what a first-time visitor sees; the banner covered dialog buttons.
- `body:has([aria-modal='true']) [data-testid='cookie-banner']` in `globals.css` covers every dialog,
  because all of them carry `aria-modal`. A new dialog without it gets the banner on top again.
- Company-side reads of applications go through `visibleApplicationsWhere(await seatScopedActor(…))`.
  A route that only filters on `companyId` shows an INTERVIEWER seat every applicant.
- `check:tenant-queries` wants the org written in the query itself; a scope object in `AND` does not count.
