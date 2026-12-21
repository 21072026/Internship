# 2026-12-19 — meeting reminder mail behind the router (#1711)

- `PrerenderedEmail.notAfter` (ISO string, it is sealed as JSON) now exists:
  a time-bound mail can move behind the router without the quiet-hours hold
  delivering it late. `sendEmail()`'s own `notAfter` only applies to mail that
  ends up on the mail queue — an inline send ignores it — so the check lives in
  `emailJob.ts` itself (`expired`).
- Pinning `channels: ['email']` in a second `notifyEvent()` call is the way to
  add a mail to an event whose bell/push/chat call already exists: pinning
  channels on the first call would switch off the chat ride-along.
- A fresh container has MariaDB stopped: `service mariadb start` before any
  DB-backed spec, or every Prisma call fails with `PrismaClientInitializationError`.
- Locally (no SMTP) `runNotificationEmail` answers `skipped_by_send` and the
  `EmailLog` row says SKIPPED; that still proves subject, locale and category.
