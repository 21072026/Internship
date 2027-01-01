# 2027-01-01: Old links, asked in the browser and by every role

- A `<select>` whose value is not among its options shows the first one. A filter on a deleted record
  therefore reads "All" above an empty list; `SearchSelect` now adds the missing entry itself.
- Navigating one tab through 100 pages reports React error #419 on every other page: the next navigation
  cuts the stream of the previous document. A fresh tab per page shows none. Check that before chasing it.
- `await request.json()` throws on a request that broke off half-way; `.catch(() => null)` lets the
  schema answer 400.
