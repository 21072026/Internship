# 2026-12-17 — mentor/portal dictionary split (#4116)

- Measuring a scope's weight is a two-line `tsx` script: import `getDictionary('tr')` and
  `SCOPE_NAMESPACES`, sum `JSON.stringify(dict[ns]).length`. Put the script under `src/`
  temporarily (so `@/` resolves) and delete it; `npx tsx` works after `npm install`.
- `node scripts/i18n-scopes.mjs --why=<ns> --scope=<id>` names the file that pulls a namespace
  in. Look for false positives first: `tenantAmbient.ts` put `settings` (23 KB) on seven scopes
  through a backticked file name in a comment (`` `settings.ts` ``).
- Adding a directory to `NESTED` makes `--check` list every missing section layout — generate
  them with a script, but keep existing layouts (`gatePage()` ones) and wrap their `children`.
  A dashboard page with no directory of its own mounts `<area>/index` in a small default-export
  wrapper (same as `admin/page.tsx`).
- The k6-auth p95 numbers live only in the `k6-auth-summary` artifact JSON
  (`metrics["http_req_duration{ep:…}"].values["p(95)"]`), not in the run log.
