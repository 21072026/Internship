## 2026-12-29 — flaky specs, the CI queue, routes without a test (#4276, #4349, #4311, #4312)

- **Count waiting jobs before you optimise one job.** The organization runs 20 hosted jobs at a
  time. With many PRs open, over 100 jobs waited, so a job that is not created helps every PR, and a
  job in a `needs` chain queues again at every link. Measure runner minutes per push
  (`actions/runs/<id>/jobs`), not only the longest path.
- **`next typegen` + `tsc` is not the whole of `next build`'s type check.** It refuses a wrong
  handler signature, but not an extra export in a `route.ts`. `check:route-exports` covers that.
- **`page.waitForFunction(async () => …)` passes at once**: the returned promise is truthy. Use
  `expect.poll`, or await inside `page.evaluate`.
- **A wait added in one place finds specs that passed by luck.** `candidates-mobile` measured the
  link of the closed menu, because the header's button had not rendered yet. If a shared wait turns a
  spec red, read which element it used to match.
- **Under `utf8mb4_unicode_ci` all emoji outside the BMP are equal.** 👍 = 🎉 in a `WHERE`. Compare
  them in code.
- **The full suite fits in this container: three shards, ~45 minutes.** Give each its own database
  and its own network namespace (`unshare -n`), so all can use port 3000, and reach MariaDB by socket.
  There is no DNS inside: put `example.com` and `hooks.example.com` in `/etc/hosts`, or the specs behind
  the SSRF guard fail. A build or `tsc` beside three shards runs out of memory and crashes a page
  somewhere else, which looks like a flake. `visual-regression` fails here because of the fonts.
- **A route-coverage grep by path overcounts gaps.** Specs often build the path from a variable
  (`${base}/invite`). Look for the last segment as well before writing a test.
- **A flaky drag may be a jumping page.** `trial-window-stamp` was read as "native drag is unreliable".
  The failure screenshot showed selected text instead of a moved card: the pointer had pressed an empty
  spot. The board shifted by 148 px when a second request added a strip above it. Delay that request with
  `page.route` and compare `boundingBox()` before and after, then fix the page.
- **A deploy that needs four hosted jobs in a row waits in the queue four times.** Before #4406 a prod
  deploy took 76 minutes for about 15 minutes of work. Only what the swap needs belongs before the swap.
- **One import can put a library on every first page load.** `/portal` grew to 337 KB (budget 320) of
  JavaScript because a client component reached a helper file that also declared a zod field. No spec names
  that link, so no diff-based pick finds it: the budget spec (6 s) is part of the PR gate now. Keep a
  helper that client code reads free of zod.
