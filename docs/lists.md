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

**Tabs.** The open tab of a page is `useUrlTab()` (`src/components/ui/UrlTabs.tsx`), for the same reason.

**Order.** People lists offer `<ListSortSelect>` (newest, oldest, name); the orders are in
`src/lib/listSort.ts`. Any paged read ends its `orderBy` in `id`: rows written together share a
timestamp, and without a last tiebreaker a row can show on two pages and another on none.

**Scroll.** `useListScroll(!loading)` puts the reader back where they were when they
return with Back. It does nothing on a normal visit.

**Requests.** A list that reloads on a filter change guards its answers with
`useLatestRequest()`.

**Pickers.** The choices of a filter or picker come from `useOptions(url, key)` (staff:
`useStaffOptions()`), with `<OptionsError of={[…]} />` beside it: an empty picker reads as "there are
none", so a failed read has to say so. Not `fetch(…).catch(() => {})`.

**Past the last page.** `useLastPage()` (`src/lib/useLastPage.ts`) returns to the last page
that has rows when the current one no longer exists (its last row was deleted, an old
link). Every paged list calls it; a list rendered on the server clamps the page there.

**Cut lists.** A list without pages that returns only its first rows reads one more than it shows
(`readListLimit()` + `capRows()`, `src/lib/listLimit.ts`) and renders `<ListCapNote>`: it says that there
are more and loads them. An export is never cut.

**No match.** A filter without a hit renders `<NoMatches onClear={…} />`, never the
first-run empty state.

**Search.** `docs/search.md`. **Saved views.** `docs/saved-views.md`: pass every filter
the page has as `current`, or applying the view silently drops one.

Used by: candidates, users, companies, mentorships, mentors, SLA queue, talent pool,
job board, the mentor directory, a mentor's mentees, activity, audit, relationship health, placements, company
inquiries, mentor applications, notifications, the newsletter archive, requisitions, weekly reports,
programmes, sources. The safeguarding queue stays out on purpose: its search is
for what people wrote, which does not belong in an address. The board, offers, sales and affiliate lists had their own
address state before this hook and keep it.
