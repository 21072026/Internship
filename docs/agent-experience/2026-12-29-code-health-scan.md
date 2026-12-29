## 2026-12-29: Code-health scan (dead and duplicated code)

- **What is left is small.** Block duplication in `src` is about 0.4 % (jscpd, 90 tokens), there is
  no unused file and almost no `any`. Look for repeated *idioms* instead: ten copies of the HMAC
  token code and 34 copies of "load the actor, then `can()`" were invisible to a block finder.
- **Unused i18n keys need the type checker**, not grep: a sub-tree handed to a component as a
  typed prop, `Record<string, string>` parameters and `t.x[code]` all read keys without naming
  them. Everything a text search calls unused has to be confirmed that way first.
- **Pin before you merge copies.** For the signed links the byte-exact spec was written and passed
  against the ten old modules before any of them changed; that is the proof that mail already
  sent keeps working.
- **An endpoint no screen calls is usually an unfinished feature, not dead code.** Of 13 such admin
  and portal routes only three were superseded; for the others the screen was never built.
- A shallow clone turns `schema-push-safety.test.mjs` ("the real #2249 commit") red after a
  `git fetch`, on a clean `main` too. CI checks out with full history and is not affected.
- The PR gate runs only the core of `@smoke`, so a refactor of shared code needs the feature specs
  run locally: production build, MariaDB from apt, one shard per `unshare -n` namespace.
