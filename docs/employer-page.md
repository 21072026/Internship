# The public employer page (#1867)

Before this page, a role on the job board told a candidate the company's name
and nothing else. Now a company can publish its own page at
`/employers/<slug>`, on the tenant's host. Each role on the board links to it.

## When the page exists

A company is shown when it meets **all** of these. Otherwise the URL is a
**404**, the same answer a slug nobody holds gets:

- `isPublicProfile` is on (it defaults to off; the company switches it on in
  `/company/profile`)
- the company is `VERIFIED` (#1865, `docs/company-verification.md`)
- the company has a slug

The rule lives in `isPublicEmployer()` (`src/lib/employerPage.ts`, pure and
unit-tested). The read is `loadPublicEmployer()` (`src/lib/employerPageStore.ts`).
The page and `GET /api/public/employers/[slug]` share that one read.

## What is public

The page shows:

- name and logo
- `about` (candidate-facing copy, kept separate from the internal `description`)
- industry, size
- `websiteUrl`: https only, no credentials; rendered with `rel="noopener nofollow"`
- open roles: `OPEN` with a seat free (`filled < openings`), each linking to
  its own public page when the company opened its roles, else to `/portal/jobs/<id>`

**Never** shown: `contactEmail`, `address` or any other internal field. The
select in `loadPublicEmployer()` is the whole public surface.

## Where a link to it may stand (#4611)

The page opens only on the host that serves its tenant. A tenant without a
`publicHost` that is not the default organization has no employer pages. The app
asks `employerPagesFor()`: `origin` before it links to a page (`''` on the host that
serves the tenant, the tenant's own domain once it is proven, `null` where no link
works), `anywhere` before it offers to publish one. The company copies a public
role's address from its requisition list.

## A role's own page (#4565)

`/employers/<slug>/jobs/<id>` shows one open role without an account: title,
description, skills, place, start, and the company's name and logo. It exists only
while the company has switched on `publicRoles` (default **off**, a second choice
on `/company/profile`; publishing the employer page never implies it, because a
description in a search engine is hard to take back). Apart from that the rule is
the employer page's for the company and the job board's for the role
(`loadPublicRole()`; `publicRolePath()` is the pure twin that gives the company
the address on its requisition). A filled, paused or closed role is a 404, which
is also how it leaves a search engine. Sample data is never public.

Applying stays on the signed-in board: a signed-out reader signs in or registers
and lands on `/portal/jobs/<id>`.

`jobPostingJsonLd()` (`src/lib/jobPosting.ts`) adds `JobPosting` structured data
only when the description, the country (`Company.country`, set on
`/company/profile`) and a city or a fully remote work mode are all known.

## The list at /employers

`/employers` names the published companies of the host's tenant that also
switched on `publicRoles`, and their open roles (`loadEmployerDirectory()`). The
hint next to that switch says so; publishing only the page is no consent to be
listed. The page is a 404 while there is no such company, and stands in the
sitemap only when there is one. A dead address below `/employers` (a filled role, a withdrawn page)
stays a 404 and offers the list (`src/app/employers/not-found.tsx`). Sample data
is not listed.

The footer of every public page links to the list while it exists (`hasPublicEmployers()`).
From six roles on the page has a search over title, company, place, work mode and skills
(`?q=`, `matchesSearch()`), a plain GET form.

## The share card

`/employers/<slug>/opengraph-image` and `…/jobs/<id>/opengraph-image` draw the picture a
shared link shows: name and industry, or title, company, place and skills (`renderCard()`).
They ask the page's own loader, and anything that page would answer with a 404 gets the
generic brand card.

## The logo

The company uploads a **file** (PNG, JPEG or WebP; the browser makes it at most 800 px wide first, the route takes 2 MB) on `/company/profile`,
or an admin does in the company form: `POST /api/companies/[id]/logo` (#4558).
It is a `CompanyLogo` row, served at `/api/company-logo/<id>`; each upload has a
new id, so the response is cached for good. An external address would never
show, because the page policy allows images from our own host only
(`img-src 'self'`). `shownLogoUrl()` (`src/lib/logoUrl.ts`) therefore treats a
stored external address as "no logo" on every page; use it wherever a tenant's
or a company's logo is rendered.

## How it is found

- `/sitemap.xml` lists every published page of the host's tenant, in all three
  languages (`/tr/employers/<slug>`, `/de/employers/<slug>`).
- The page carries `Organization` structured data built from the public fields
  above, and its share card names the employer.
- Unpublishing removes it from the sitemap and turns the address into a 404.

## The slug

- **Per tenant:** the constraint is `@@unique([orgId, slug])`, never global. A
  global unique would let one tenant's employer block another's name. The
  tenant is resolved from the request host (`resolvePublicInquiryTarget()`,
  internship hosts only).
- **Assigned on first publish:** `ensureEmployerSlug()` runs from
  `PUT /api/companies/[id]`. It transliterates the name (Turkish-safe
  `kebabSlug()`) and tries `name`, then `name-2`, `name-3` and so on. A guarded
  write on `slug: null` handles races.
- **No backfill:** an unpublished company needs no slug.
- **Never moves:** once given, the slug stays, so a shared link stays valid.

## Who edits it

A COMPANY user edits its own company's `about`, `country`, `websiteUrl`,
`isPublicProfile` and `publicRoles` from `/company/profile`. These join the self-editable fields
from #1865 (`COMPANY_SELF_EDITABLE_FIELDS`). The slug itself is server-set.

Only the role **detail** page links the employer. The job card on the board is
already one link, and a second link nested inside it would be invalid HTML.
