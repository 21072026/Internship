# 2026-12-29 — Working on apps/mobile without a device

- **The app runs in Chromium well enough to test flows.** Copy `apps/mobile` to a scratch
  directory, add `react-native-web` and stubs for the native-only modules (web view, keyboard
  controller, notifications), `expo export --platform web`, serve the output and mock the API with
  Playwright's `route()`. This found real bugs (a failed "mark all read", a lost draft) that
  typecheck and unit tests do not see. It says nothing about the web view, push, camera or the
  keyboard: say "not run on a device" in the PR.
- **A mock that answers `{}` crashes screens the server never would.** Answer 404 for what a
  scenario does not cover.
- `getByText('Tekrar dene')` also matches a sentence that contains it; a button is
  `getByRole('button', { name })`.
- **Expo Router: `ErrorBoundary` in the root layout alone unmounts the navigator**, so a retry
  lands on the home tab. Exported per route it stays in place, with the tab bar.
- **An API answer has old readers.** Installed app versions keep calling `/api/app/navigation` and
  friends after a deploy: add fields, never rename or drop them. The other way round, a fix made on
  the server reaches every installed version at once.
- A copy the app keeps of a web rule (`roleHome`, text limits, reactions) is tested against the web
  file itself. `mobile.yml` lists those files under `paths`; add yours when you add such a test.
- `npm install` in the root can rewrite `package-lock.json`; check `git status` before committing.
