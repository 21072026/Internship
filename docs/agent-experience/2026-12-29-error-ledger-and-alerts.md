# 2026-12-29: error ledger, new-error mail, uptime probe

- **A schedule that is written is not a schedule that runs.** `uptime.yml` says `*/5`, GitHub
  starts it every 6 hours at the median. Measure with
  `gh api .../actions/workflows/<file>/runs` before promising a detection time.
- **A check that is skipped looks green.** The database half of the uptime probe needed a secret
  that was never set, so it had never run. Prefer a probe that needs no secret (a status code).
- `logger.ts` is loaded by about 17 node unit tests under `--experimental-strip-types`. Everything
  it imports must avoid **parameter properties** (`constructor(private x)`), enums and namespaces;
  `tsc`, lint and `next build` all accept them, only `npm run test:unit` fails.
- Next bundles `instrumentation.ts` apart from the route handlers: state both need (a buffer, a
  sink) belongs on `globalThis`, a module variable exists twice.
- Prisma messages start with an empty line. "First line of the message" is therefore empty;
  take the first non-empty one, and never log the whole message (it holds the call's arguments).
- `infra/deploy-prod.sh` defaults `IMAGE` to a local tag that the server no longer has, because
  images are pulled from ghcr. Every manual command in a runbook has to pass `IMAGE`.
- Raw `console.error` in `src/app/api`, `src/lib`, `src/services`, `src/jobs` is a lint error now:
  `logger.error('What failed', { error: e })`, with the caught value itself.
