# 2026-12-29: notifications and e-mail

- **Run the app through Playwright, not by hand.** A `next start` of your own lacks the env in
  `playwright.config.ts` (`E2E_HEALTH_TOKEN`, `MARKETING_HOSTS`, the CSP mode …), so a spec such as
  `mail-queue-admin` goes red for no reason. `CI=1 npx playwright test …` after `npm run build`.
- **One Playwright invocation at a time.** Two in parallel collide on the mock servers' ports (4599 …).
- **Never lower `ulimit -n` around `npm run build`**: Next spawns enough files to die with `EMFILE`.
- **`User.notificationPrefs` has one writer**, `src/lib/notificationPrefsStore.ts` (row lock, merge).
  A route that writes the whole JSON brings a lost opt-out back.
- **A mail moved behind `notifyEvent()` leaves later**, through a job: assert its `EmailLog` row
  with `expect.poll`, not right after the call.
- `hasText: 'read'` ignores case and matches inside "Unread"; use a regular expression.
