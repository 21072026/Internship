# 2026-12-30: links to a tenant's pages from another host

- "Does this page open here?" is the wrong question for a link that will be
  copied. `employerPagesFor()` now answers with the origin that serves the page,
  so a tenant with its own domain gets a link on our host too.
- `verifiedTenantHosts()` remembers a "no" for a minute per host. A test that
  proves a domain after asking about it needs a second hostname.
