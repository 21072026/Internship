# 2026-12-31: a link is a promise (#4819)

- Checking that a link's page exists is not enough. Compare the query each link carries with what
  the target reads: `/admin/candidates?view=pool` opened the full candidate list, because nothing
  there reads `view`. Same for a "See all (37)" that leads to a list without the 37.
- `docs/lists.md` said the requisition list kept its state in the address. It read one parameter and
  wrote none. `grep -rnE "\[(search|filter|page|tab)\w*, set\w+\] = useState" src/app src/components`
  gives the lists that still forget theirs.
- A list that gets filters in the address also needs `NoMatches`: a shared link with a filter
  otherwise shows the first-run empty state.
