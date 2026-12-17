# 2026-12-17 — bell sentences rendered on the server (#4116)

- A shared helper in a module that also reads a namespace drags that namespace into every scope that
  imports the helper (`interpolate` in `notificationText.ts` → `notifications` in 16 scopes). Before
  trimming a component, run `node scripts/i18n-scopes.mjs --why=<ns> --scope=<id>` and look at
  *which file* names the token, not who renders it.
- Backticked words in comments count as tokens (`` `notifications` ``, `` `settings.ts` ``); reword the
  comment or mark the file `// i18n-scopes: no-dictionary` (only if it reads no dictionary).
- Local e2e in the container: apt MariaDB per `docs/security-audit-playbook.md`, `.env`, then
  `set -a; . ./.env; set +a` before `npx playwright test` (the spec helpers' Prisma client reads
  `DATABASE_URL` from the environment, not from `.env`). Playwright 1.66 wants chromium 1259: symlink
  `chromium-1259` and `chromium_headless_shell-1259` to the 1243 builds under `/opt/pw-browsers`.
- Under `next dev`, Fast Refresh can re-evaluate a module-singleton store while a component is
  mounted; a "load on demand" path must not rely on the old snapshot (ask even when it is empty), and
  a spec should wait for `networkidle` before the interaction it measures.
