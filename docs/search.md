# Search

What a typed text matches is decided in one file, `src/lib/searchText.ts`:

- `matchesSearch(query, fields)` narrows rows the browser already holds;
- `searchWhere(query, (text) => [...])` builds the Prisma `where` for a paged list;
- `searchRank(query, title)` orders results that are not in a column order.

The rule: **every word of the query must be found, in any order and in any of the
fields**. Accents and case do not count. `utf8mb4_unicode_ci` already reads ü as u
and ş as s, but not ı as i, nor ß as ss inside a `LIKE`, and it does not know that
"Mueller" is "Müller"; `searchSpellings()` asks for those spellings. A typed `%` or
`_` is text, never a wildcard.

A new search field uses these functions instead of `toLowerCase().includes()` or a
bare `{ contains: q }`. Pass `searchWhere()` as its own `AND` conjunct. A screen that
narrows the server's rows again in the browser must check the same fields as the
route, or it hides rows the server found.

Not covered on purpose: ids and references (audit action, payment reference on its
own screen filters), and the skill filter, which has its own aliases
(`src/lib/skillFilter.ts`).

## Recently opened

An empty search box lists the last records this browser opened. `src/lib/recentRecords.ts` keeps
their kind and id in `localStorage` (never a name) and says which pages are a record;
`GET /api/search/recent` names the ones the caller may open now, by the same scoping as
`GET /api/search`, and leaves out the rest. `signOutEverywhere()` empties the list.
