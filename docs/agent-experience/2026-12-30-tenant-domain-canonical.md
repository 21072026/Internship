# 2026-12-30: canonical addresses on a tenant's own domain

- `requestSiteUrl()` knows only the hosts from the environment. On a tenant's
  verified domain it answers with our origin, which is right for our product
  pages and wrong for the tenant's own records. `pageSiteUrl()` decides by path.
- When a page is scoped by host, check three things together: what it lists, the
  address it calls canonical, and the sitemap. The list had been fixed alone, so
  the sitemap of the tenant's domain still named URLs that are a 404 on our host.
- A list that reads `status: 'ACTIVE'` relations and calls the rest "waiting" turns
  every graduate into somebody who never started. `pickMenteeRelation()` tells
  "never had one" from "is over"; use it wherever a person's mentorship is summed up.
