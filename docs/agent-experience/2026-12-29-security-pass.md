# 2026-12-29 — a security pass over routes, library queries and mailed links

- **`orgId ? { orgId } : {}` is a hole, not a guard.** For a row nobody has stamped yet it reads
  every tenant. NULL means the default org: `rowOrgWhere(orgId)`, or `orgId ?? (await defaultOrgId())`
  on a model whose `orgId` is required (Prisma refuses `{ orgId: null }` there at runtime only).
- `check:tenant-queries` looked at `src/app` only, so a report built in `src/lib` was invisible to it.
  In the libraries it now counts whole-table queries alone; listing every id-keyed one gave 626 sites
  and would have buried the few that matter.
- A `select: { orgId: true }` satisfied the old "names the tenant" heuristic. Judge the `where`, not
  the whole argument text.
- Killing `next start` by a saved PID can leave the old server answering, and the tests then judge the
  old build. Find the process by its port (and check its cwd) before restarting.
- Signup specs answer 503 locally until `.env` has `SELF_SERVE_SIGNUP=true`; the error-route spec needs
  `E2E_ERROR_ROUTES=1`. `support-report-integrations` needs its mock on port 4605.
- The app integration cannot read code-scanning or Dependabot alerts (403); `npm audit` and reading the
  code are what is left from a container.
