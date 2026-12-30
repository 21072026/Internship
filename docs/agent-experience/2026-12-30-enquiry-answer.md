# 2026-12-30: answering a public enquiry (#4619)

- A text that leaves for a customer is written in the **customer's** language. `useT()` gives the
  reader's; take the other one from the server (`emailDictionary(locale, orgId)`).
- `notify(…, '/mentor')` with a fixed root is a hint that the notice knows its record and does not say
  so. For a sales rep the record is `salesLeadHref(relationId)`; a user id is not a relation id.
- A new `LinkKind` needs `notificationLink.ts`, `scripts/test/notification-catalog.test.mjs` and the
  table in `e2e/notification-link.unit.spec.ts`.
