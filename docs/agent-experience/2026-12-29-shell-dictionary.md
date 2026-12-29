# 2026-12-29: whole dictionary blocks shipped for one string (#4445)

- **Ask the scanner who pulls a block in** before moving text: `node scripts/i18n-scopes.mjs --why=<ns> --scope=<scope>`
  names the files. In the shared chrome nearly every large block hung on one string (a count badge, five role names).
  Give such strings a small block of their own instead of trimming by path.
- **A long key path was counted as several blocks.** `t.commandPalette.actions.invite` pulled in `invite`. The scanner
  now follows a path that starts at `t.` / `useT().` and enters a namespace.
- **A component beside a nested area's pages is not chrome.** Only Next's own files (`layout`, `error`, `loading` …) are;
  the rest is found through the imports of whoever renders it.
- **Text a person sees once belongs in a request, not in every page.** The tour copy is server-only (`tourCopy`) and
  `GET /api/guidance/tour` hands it out in the reader's words, as the bell does with `display=1`.
- A new section under `sales` or `affiliate` needs its own `layout.tsx` with `<I18nScope scope="<area>/<section>">`;
  `npm run check:i18n-scopes` names a missing one.
