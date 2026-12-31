# Lists, pagers and shared helpers (2026-12-31)

- A menu link's accessible name includes its badge. `getByRole('link', { name: 'Mentors', exact: true })` stops
  matching as soon as one mentor application waits, and an earlier spec on the same shard can leave one. Use
  `nav-family-<key>`, and delete what a rate-limit test managed to create.
- `signInAndSettle(page, …, path)` waits for exactly that pathname. For a page with a query, sign in to `/admin`
  and `goto` the address.
- The affected-specs step runs with the shard's order, so a leftover that never mattered in the full suite can fail a PR.
- Two shards at once on one machine: run the second in `unshare -n` with its own database over the MySQL socket.
  After stopping a run, the mock servers it started (ports 4599-4608) and `next start` keep their ports.
