## 2026-12-29 — what a page render really costs (#4310, #4353, #4368)

- **Profile the signed-in pages, not only `/`.** `node --cpu-prof` on `next start` put a third of `/mentor` in one Prisma function: `prisma.user.findUnique` rebuilds the model's field map on every property read, quadratic in the field count. `src/lib/prismaDelegates.ts` pins the operations.
- **Serve the same `.next` with another Node before you tune code.** `npm i node@20` and `npm i node@24` in two scratch folders give real binaries. Node 24 answered 2 to 2.7 times the requests of Node 20, more than any code change of the day. The local container and CI ran 22, so nobody had seen what the image did.
- **The root `not-found.tsx` is in every route's payload.** Anything server-rendered there is paid for on every page. Return one small client component.
- **Count queries with MariaDB's `general_log` (`log_output='TABLE'`)** and group by table. Forty of `/mentor`'s 76 queries were the same user and organization rows, read by independent `getServerSession()` and `getLocale()` calls.
- **A new client file can grow every page.** `titles.privacy` in a component reachable from `not-found.tsx` pulled the `privacy` dictionary into the shell, and the page got bigger although the tests were green. Compare `SHELL_NAMESPACES` in `scopes.generated.ts` before and after.
- **The scope scan follows `const n = t.ns` now**, so `n.privacy` is a key and not a namespace. It is deliberately cautious: a name bound any other way in the file (a prop, a destructured name, even `nav={n}` in JSX) is scanned as before. If a scope still ships a namespace it does not use, look for that first.
- `git stash -u` in a worktree while Playwright runs there swaps the specs under it. Use a second worktree.
