# List pages

**State.** Filters, order and page live in the address through `useListState()`
(`src/lib/useListState.ts`; the rules are pure in `src/lib/listUrlState.ts`):

```tsx
const { values, set, page, setPage } = useListState({ search: '', status: 'ALL', page: '1' });
const status = knownValue(values.status, STATUSES, 'ALL');
<input value={values.search} onChange={(e) => set({ search: e.target.value })} />
```

- A value equal to its default is left out of the address; parameters the list
  does not own are kept.
- The address is replaced, not pushed: Back leaves the list, and coming back to it
  restores it. A link to the same page (menu, dashboard tile) applies its own state.
- `set()` returns to page 1; only `setPage()` moves the page. No reset effect.
- An address can say anything: check a value with `knownValue()` before using it.

**Order.** People lists offer `<ListSortSelect>` (newest, oldest, name); the orders are in
`src/lib/listSort.ts`. Any paged read ends its `orderBy` in `id`: rows written together share a
timestamp, and without a last tiebreaker a row can show on two pages and another on none.

**Scroll.** `useListScroll(!loading)` puts the reader back where they were when they
return with Back. It does nothing on a normal visit.

**Requests.** A list that reloads on a filter change guards its answers with
`useLatestRequest()`.

**Search.** `docs/search.md`. **Saved views.** `docs/saved-views.md`: pass every filter
the page has as `current`, or applying the view silently drops one.

Used by: candidates, users, companies, mentorships, mentors, SLA queue, talent pool,
job board, a mentor's mentees. The board, offers, requisitions, sales and affiliate lists had their own
address state before this hook and keep it.
