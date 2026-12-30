# 2026-12-30: "sent" on a screen

- `sendEmail()` has five answers. `!== 'SKIPPED'` is right for a sweep that stamps its claim and wrong
  for a screen: `HELD` and `BLOCKED` reach nobody. A screen asks `mailIsOnItsWay()`.
- The e2e app server has no SMTP, so every send there answers `SKIPPED` before the approval hook runs.
  `HELD` and `BLOCKED` can only be tested from the spec's own process (`outbound-lead-mail-blocked.spec.ts`).
