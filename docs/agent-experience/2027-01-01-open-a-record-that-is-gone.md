# Open every record page with an id nobody has

- Twelve record pages, five different answers: "try again" on a 404, a bare "Not found", an empty page, a list error. Opening each `[id]` page once with a made-up id shows them in a minute.
- `loadJson()` already tells `closed` (401/403/404) from `failed`. `closed` on the page of one record is `<RecordMissing list="…" />`, never `LoadErrorCard`.
- An editor whose first read failed must not draw its defaults: they look like the stored value and can be saved over it.
