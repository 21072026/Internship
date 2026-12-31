# A sweep belongs to a product (2026-12-31)

- A job that closes records or writes to people names the organizations it works for in its own query:
  `worldUserWhere('INTERNSHIP')` / `worldOrgWhere('INTERNSHIP')` (`src/lib/userWorld.ts`). The maintainer's rule:
  no automatic mail to a marketing lead; a person decides there. A mail somebody asked for by name still goes
  through the outbound approval.
- Test it with approval **off** (the default) and both products side by side, through the registered handler:
  `e2e/scheduled-sweeps-world.spec.ts`. With approval on, a missing filter hides behind a draft.
- `Offer.orgId` can be empty on an old row, so the offer sweep also asks the person's organization.
- Scoping a query can shrink `scripts/tenant-queries-baseline.json`: run the check with `-- --shrink`.
