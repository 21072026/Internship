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
`src/lib/listSort.ts`. Under a filter about a day (late follow-up, ending, trial ending, notice given, late close) the
list reads by that day unless another order is picked: `dueSort()` in `src/lib/dueOrder.ts`. Any paged read ends its `orderBy` in `id`: rows written together share a
timestamp, and without a last tiebreaker a row can show on two pages and another on none.

**Columns.** A table whose rows are all loaded sorts by its headers: `useTableSort(rows, { key: (row) => value })` and
`<SortTh sort={sort} by="key">` (`src/components/ui/SortTh.tsx`, order in `src/lib/tableSort.ts`). A list page passes
`[sort, set]` from `useListState()`; a report card keeps its own. A list the server pages or cuts sorts there.

**Cards or table.** A card list offers a table with `useListView('<list>')`, `<ListViewSwitch>` and `<ListTable>`
(`src/components/ui/ListView.tsx`). Cards stay the default and the phone's only form; the choice is kept in the
browser, not in the address, so a shared link never changes how somebody else reads the list. Same rows, same order.

**Which columns.** `useListColumns('<list>', COLUMNS)` and `<ColumnPicker>` (`src/components/ui/ListColumns.tsx`) let the
reader choose them, kept in the browser like the view. `null` means nobody chose: the list's own columns, some of them
from a wide screen on. A chosen set shows at every width, so pass `scroll` to `<ListTable>` then (a `<MoreMenu>` in
a row floats over such a table by itself).

**The organisation's own attributes** (`docs/analytics.md`) on a list of people or companies: `useListAttributes(target)`
(`src/components/admin/AttributeFilter.tsx`) feeds the `<AttributeFilter>` (`?attr=<key>:<value>`, fields with options
only), the extra table columns (`attr:<key>`) and nothing else; the exported file adds them with `withAttributeColumns()`.

**Long lists.** A screen that holds every row (for its own search, sums or export) draws them through
`useLongList(rows, { step, keep })` (`src/components/ui/ShortList.tsx`): the first rows, then "Show more"; a print gets all.

**Scroll.** `useListScroll(!loading)` puts the reader back where they were when they
return with Back. It does nothing on a normal visit.

**Walk.** `useListWalk(rows)` keeps the ids on screen for this tab, and `<RecordPager list="/admin/…" id label>`
on the record page turns them into "back to the list" with its filters and arrows to the row before and
after. The arrows stay within the page of the list that was open. The record's address is `<list>/<id>`.

**Requests.** A list that reloads on a filter change guards its answers with
`useLatestRequest()`.

**Pickers.** The choices of a filter or picker come from `useOptions(url, key)` (staff:
`useStaffOptions()`), with `<OptionsError of={[…]} />` beside it: an empty picker reads as "there are
none", so a failed read has to say so. Not `fetch(…).catch(() => {})`.

**Pager.** `<ListPager page pageSize total onPage>` (`src/components/ui/ListPager.tsx`) under a paged list: the
rows shown, previous/next, a page to jump to from three pages on, and the start of the list back in view after
a turn. Place it as a sibling of the rows. Not a hand-written pair of buttons.

**Past the last page.** `useLastPage()` (`src/lib/useLastPage.ts`) returns to the last page
that has rows when the current one no longer exists (its last row was deleted, an old
link). Every paged list calls it; a list rendered on the server clamps the page there.

**Cut lists.** A list without pages that returns only its first rows reads one more than it shows
(`readListLimit()` + `capRows()`, `src/lib/listLimit.ts`) and renders `<ListCapNote>`: it says that there
are more and loads them. An export is never cut.
A sum is not cut either: a total over a list adds up every record, not the rows on screen. The choices of a
select or a checkbox list are complete; a long one gets a filter box (`AnnouncementAudiencePicker`).

**Bulk actions.** With more than one row ticked, an action that sends mail, moves a stage, hands records over or
closes them asks first and names the number (`useConfirm()`). The answer says how many changed. "Select all" on a list
longer than the route's batch sends the ids in parts; what was done before an error is shown, and only the rest
stays ticked.

**Filters.** They sit in `<PhoneFilters label active onClear>`: folded behind one counted button on a phone, with
"Clear filters" beside them while one is in use.

**Periods.** A pair of date fields has `<PeriodSelect from to onChange clearable?>` before it (last 30 days, last quarter …;
`src/lib/periodPresets.ts`). The fields stay for any other range. A report page keeps
its period and other filters in the address with `useReportPeriod(defaultPeriod, extra)` (`src/lib/useReportPeriod.ts`);
the default period is not written, so a link without dates always means "until today".

**Choosing a record.** A filter or field over the organization's own records (companies, mentors, skills) is
`<SearchSelect>`: a plain list below 25 choices, a field to type in from there on. For people out of the whole
organization use `<PersonPicker>`, which asks the server.

**No match.** A filter without a hit renders `<NoMatches onClear={…} />`, never the
first-run empty state.

**Search.** `docs/search.md`. **Saved views.** `docs/saved-views.md`: pass every filter
the page has as `current`, or applying the view silently drops one.

Used by: candidates, users, companies, mentorships, mentors, SLA queue, talent pool,
job board, the mentor directory, a mentor's mentees, activity, audit, relationship health, placements, company
inquiries, mentor applications, notifications, the newsletter archive, requisitions, weekly reports,
programmes, sources, plan requests, organizations, notification templates, skills, document requirements. The
safeguarding queue keeps its tab, kind and page there but not its search: that is for what people wrote, which
does not belong in an address. The board, offers, sales and affiliate lists had their own
address state before this hook and keep it.

## Settings: found by name

`/admin/settings` spreads its fields over tabs, so it has a search box (`SettingsFinder`). It reads the
`label`, `h2` and `h3` of every `[data-settings-tab]` panel, plus the hint beside a label, and opens the
tab of the chosen one. There is no list to maintain: a new field is found as soon as it has a real label
inside a panel.
