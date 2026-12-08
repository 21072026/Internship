## 2026-12-08 — marketing backlog sweep (#4070, #4041, #4061, compaction)

- **A PR opened by `GITHUB_TOKEN` runs no CI, so its required checks never report.** The
  release-compaction PR (`bot/release-compact`) sat `BLOCKED` for two weeks with zero check runs
  while 63 fragments piled up. One empty commit pushed to that branch by a human account
  (`git commit --allow-empty`, push to `bot/release-compact`) triggered the checks; with
  `gh pr merge --auto` it merged within the hour. The branch is force-pushed daily, so do it
  right after a compaction run and turn auto-merge on in the same step.
- **A `*.unit.spec.ts` still boots the web server unless `BASE_URL` is set.** Locally,
  `BASE_URL=http://127.0.0.1:9 npx playwright test e2e/x.unit.spec.ts` runs it in seconds;
  without it Playwright waits 120 s for `next dev` and fails on the missing DB.
- **"Pair buttons by DOM index" is not fixable by stamping the elements.** On `/account` the
  density save re-mounts part of the tree: a `data-*` probe stamped before the switch was gone
  from 3 of 17 buttons after it. Key the elements by what they are (test id → aria-label →
  text, plus occurrence) and compare the intersection, with a floor on how many must match.
- **A missing label is usually a family, not one key.** #4070 reported `security.newDevice` as
  a raw key in the notification filter; ~60 catalog prefixes had no label. Resolving on the
  server (`notificationTypeLabel()`, falling back to the catalog's preference category, whose
  overlay-resolved label the server dictionary already has) fixed all of them without growing
  the client dictionary scope.
- **Cloudflare's injected scripts and a nonce CSP do not mix.** Email Obfuscation and Rocket
  Loader both inject code the CSP refuses. React cannot emit a bare HTML comment; a
  `display: contents` span with `dangerouslySetInnerHTML` carries `<!--email_off-->` without
  adding a flex item or a gap (`src/components/ui/EmailOff.tsx`).
- **Worktrees can share `node_modules` by symlink**, but `src/i18n/scopes.generated.ts` is
  gitignored and generated on postinstall — copy it into a fresh worktree or `tsc` fails on
  `./scopes.generated`. Remove both before committing.
- **Server-side alarms need SSH, which an agent session may not have.** `backup-verify` red
  for days (prod dump root-owned/600 from a stale `/opt/internship-crm/bin/backup-db.sh`,
  preview stale with no timer) is fixed only on the box; `docs/disaster-recovery.md` →
  "When the check fails" has the exact commands. Report them to the maintainer rather than
  routing around a refused SSH through the self-hosted runner.
