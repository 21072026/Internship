# 2026-12-31 · Names as links (#4829)

- To find plain-text names: grep `{x.fullName}` / `{x.company.name}` in the admin tree and drop the
  lines with `<Link`, `PersonHoverCard`, `href=` or `<option` in the five lines above.
- `PersonHoverCard` needs the person's id AND role: without the role it links to the mentee page until
  its card has loaded. An API that returns only a name needs the id added, not a second lookup.
- A setting whose sweep runs without an org must have `scopes: G`; with `O` a tenant row is saved and ignored.
