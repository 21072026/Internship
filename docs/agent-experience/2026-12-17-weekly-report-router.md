# 2026-12-17 — weekly-report reminder behind the router (#1711)

- A `#1711` site is a good first move only when the call site's gate is exactly
  `emailAllowed(u, <category>) && emailGroupAllowedForCategory(u, <mail category>)`
  AND the catalogue event has that same notification category and e-mail group.
  Otherwise the router changes who gets the mail (e.g. the meeting-request mails
  deliberately ignore the `meetingReminders` category; the router's category
  switch would bring that bug back).
- Sites that read `sendEmail()`'s return value synchronously (`HELD`, `BLOCKED`,
  `SKIPPED` — nudges, support-report updates) or attach files (message mirror)
  do not fit `email: { … }` as it stands: the router's mail is an async job and
  `PrerenderedEmail` carries no attachments or `notAfter`.
- A spec that asserted `EmailLog` right after an in-process sweep needs
  `drainNotificationMail([userId])` (`e2e/helpers/notificationMail.ts`) once the
  site moves.
- Local `next dev` is too slow for the five-context `weekly-reports.spec.ts`
  (sign-in `waitForURL` times out); a throwaway spec with only the sweep part and
  `BASE_URL=http://127.0.0.1:9` verifies the router path in ~3 s.
