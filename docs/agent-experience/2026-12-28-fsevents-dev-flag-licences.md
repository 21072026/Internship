# 2026-12-28 — `check:licenses` red on every Dependabot PR: the `fsevents` dev flag

- Two unrelated Dependabot PRs failed with the same new inventory signature. The bumped packages were
  not the cause: both PRs dropped `"dev": true` from `node_modules/fsevents` in `package-lock.json`,
  so the production tree grew from 285 to 286 packages.
- Dependabot is right. `prisma` is a production dependency and lists `fsevents` as an optional one.
  npm 10.9.9 writes the flag back and also strips the `libc` fields; npm 11 does neither.
- If your lockfile diff adds `"dev": true` to `fsevents` or removes `libc` blocks, restore those lines
  before you commit, or regenerate the lockfile with npm 11. Otherwise the inventory flips back and
  the next Dependabot PR is red again.
