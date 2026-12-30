# 2026-12-29: Dead ends for somebody who is signed in

- `NotFoundScreen` gets `header.dashboardHref` from `publicHeaderFacts()`. It is set exactly when
  somebody is signed in, so a public client component can branch on it without a session call.
- Before writing a "what is missing in the profile" rule, read `src/lib/profileCompleteness.ts`:
  it has the rule and `profileFieldAnchor()`, and `ProfileForm` scrolls to and focuses the field.
- A changed preference rule can redden a spec nobody touched. `document-requirements.spec.ts` expected
  a bell row for a mentor with `documents: false`; since #4516 that switch covers the bell too.
  The PR gate only runs specs near the diff, so it surfaced on an unrelated PR. After changing
  `notify()` or the router, grep `e2e/` for `notificationPrefs`.
