# Export a paged list

- `/api/admin/export/[dataset]` calls the list's own route in-process. A route without `all=1` is read with `everyPage()`: filters and order come from the caller's query, page and page size are overridden.
- `<ExportCsvLink>` asks for the entitlement first. A bare `<a href>` to a gated file route opens the refusal as a page of JSON.
