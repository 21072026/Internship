# 2026-12-30: from a demo request to its lead

- The admin account page lives in `src/app/(unstreamed)/admin/companies/[id]`; a `find` under
  `src/app/admin/companies` does not see it.
- A converted enquiry stores only the company. The lead is looked up through the company's newest
  relation, because a hand-off creates a new row.
- `marketing-postal-campaign.spec.ts` needs the `MARKETING_OPERATOR_*` variables. Without them the
  print page explains why it is blocked and the test is red locally only.
