# The demo form on the marketing landing (#2569) and the default lead owner (#2580)

A prospect who wants to see the tenant's product asks for a demo on the marketing landing
(`/#demo` on a marketing host). The request becomes a `CompanyInquiry` row in the
**MARKETING tenant that explicitly claims that host**, and — if the tenant has a default
lead owner — a funnel record on that owner's pipeline straight away.

## Which tenant receives a public request

The form has no session, so the only signal is the request host. The rule
(`src/lib/publicHostRule.ts`, pure and unit-tested in `scripts/test/public-host-org.test.mjs`):

| Host | Mapping (`Organization.publicHost`) | Result |
| --- | --- | --- |
| any | an org whose `publicHost` is **exactly** this hostname, same product as the host | that org |
| any | an org of the **other** product | **closed** (configuration error) |
| internship host | none | the default org — what the form always did |
| marketing host | none | **closed** — never the internship tenant, never "the first MARKETING org" |

"Closed" means the landing section says *demo requests are closed right now* instead of
showing a form, and `POST /api/company-inquiry` answers `503 { code: 'form_unavailable' }`.

**Why a column, not an env var.** The value mapped to is a database id: an env map would
need a cuid copied by hand into every environment and a redeploy to change, and nothing
would stop one host from naming two tenants. `publicHost` is `@unique`, lowercase, no port,
no wildcard — the `servedHosts.ts` exact-match rule.

**Trust.** Reading the host here is the second permitted authz-adjacent use of the host
signal (see the note in `src/lib/hostVertical.ts`). It only decides which inbox a new,
unauthenticated request is filed into; nothing is read back out. Caddy overwrites
`X-Forwarded-Host` in every environment, and even a forged one can only put the forger's
own request into another tenant's queue.

### Operator step — REQUIRED after merge, once per environment

Nothing in the deploy opens the form: until this runs, the prod and preview marketing hosts
show *demo requests are closed right now*. Every deploy prints
the state in its log (`infra/deploy-prod.sh` runs `set-public-host.mjs --list`, report
only), including a `WARNING:` line with the exact command for each MARKETING org that
claims no host — so the slug to use is the one that line names.

| Environment | Host | Org |
| --- | --- | --- |
| Production | prod's marketing host (`MARKETING_HOSTS`) | the prod MARKETING org (slug from the deploy log's `WARNING:` line) |
| Preview | preview's marketing host (`MARKETING_HOSTS` in `preview.env`) | the preview MARKETING org (same) |
| Topic env (`pr<N>`) | not mapped | the form stays closed there unless a reviewer maps it by hand |

```bash
node prisma/set-public-host.mjs --org <slug|id> --host <prod marketing host>      # prod
node prisma/set-public-host.mjs --org <slug|id> --host <preview marketing host>   # preview
node prisma/set-public-host.mjs --list
node prisma/set-public-host.mjs --org <slug|id> --clear
```

Until this runs, the marketing landing's form is closed — by design.

## What is stored

- The form fields; `marketplaces` instead of `openRoles` on the marketing form.
- **Consent record:** `consentAt` and `consentTextVersion` (= `PRIVACY_POLICY_VERSION`),
  both written by the server. The notice at that version (`2026-09-29.2`) has a section on
  these forms naming every field below, so the stamp points at a text that covers what the
  row keeps. Bump the version whenever what this form stores changes.
- **Product news — a REQUEST, never a send permission.** The separate,
  **unchecked-by-default** box is stored as `marketingOptInRequested` (`NULL` = the form
  never asked, the internship form), with `marketingOptInTextVersion`
  (= `MARKETING_OPT_IN_TEXT_VERSION`, the wording's own version; the language is the row's
  `locale`) and `marketingOptInConfirmedAt`, set only when the address owner clicks the
  link in the confirmation mail (double opt-in, #2577). A single opt-in on a public form
  can be ticked by anyone for anyone's address and proves nothing under UWG §7(2) Nr. 2 —
  **no code, export or person may mail on `marketingOptInRequested`**; only the confirmed
  click becomes a basis, as the account's `DOI_CONFIRMED` contact permission. The admin
  list says so on the row. The whole model: [`docs/contact-permission.md`](../contact-permission.md).
- **Source:** `utmSource/Medium/Campaign/Term/Content` (trimmed, capped at 150) and
  `referrer` — origin + path only; the query string and fragment are dropped, and a
  referrer on our own host is not a source (`src/lib/inquiryAttribution.ts`). Stored raw;
  when the enquiry becomes a lead, its lead person is bound to the org's `Source`
  named by `leadSourceName()` (#2570, `src/lib/leadSourceName.ts`):
  `utm:<source>/<medium>/<campaign>`, created in the org when missing. Without
  `utm_source`, the stored referrer's **host** names it instead (#2578): `ref:<host>`,
  lower-cased, no port, path or query, so every page of one site is one Source. A referrer
  on any host this deployment serves (`servedHosts()`, not only the one the request came
  in on), an empty one or one that does not parse is no Source. Neither = unknown = no
  Source (the attribution report's `unsourced` bucket). The order is affiliate >
  `utm_source` > `ref:<host>` > vendor > `acquisition_source` > unknown. **Rows stored
  before #2578 are not backfilled:** a lead keeps the Source it was given when it was
  created, and only enquiries converted from now on take the referrer into account.
  What the form stores is unchanged; only the mapping is, so the privacy text version
  stays as it is.
- **No IP address** — neither on the row nor in the activity log of an automatic placement.
- `receivedHost`, the hostname the request arrived on.

The notification and the e-mail go to the **target org's** active admins only — decided by
which org it is (`orgWhere()`, `src/lib/tenantFilter.ts`), so the default org's includes
admins with no org exactly as its list does, however the host was resolved.

**The public response is `{ ok: true }` and nothing else**, identical to the honeypot's. It
must not depend on what the tenant already holds: whether the default-owner placement
succeeded is decided by whether the e-mail is a staff member's or somebody's lead and
whether the company is an existing account, so echoing it would be an anonymous lookup of
all three.

## Owner: default, or the unowned list

`defaultLeadOwnerId` (org setting, MARKETING settings form, `src/lib/leadOwner.ts`): an
active ADMIN or MENTOR of the same org. A stale id reads as "none".

- **Web request, default owner set:** placed on that owner's funnel at the org's first
  stage immediately — Company + stand-in lead + `MentorshipRelation`, through the #2562
  one-row import writer; the enquiry is marked converted.
- **Web request, no default owner** (or the writer refused — the account name already
  exists, the contact is already a lead): it stays `NEW` in `/admin/company-inquiries`
  ("Demo requests" in the MARKETING nav), labelled **Unowned**, until an admin presses
  **Add to pipeline**. Never dropped.
- **Hand-typed lead** (`POST /api/admin/marketing-accounts`): `ownerId` in the body, else
  the default owner, else the admin typing it. The last fallback is the one place "no
  default" does not mean "unowned": a funnel record cannot exist without an owner, and
  the typist is working the lead at that moment.
- **Add to pipeline** (`POST /api/admin/company-inquiries/[id]/convert` in a MARKETING org):
  `ownerId` in the body, else the default owner, else the admin pressing it. No COMPANY
  login, no invitation. Idempotent: the enquiry is claimed by a conditional update on
  `convertedAt` before the writer runs, a second click answers `409 already_converted`,
  and a claim older than ten minutes without a company is a crashed attempt that may be
  retaken (`src/lib/inquiryLead.ts`).

## A company that writes again

An enquiry from a company already on file is never a second account
(`src/lib/inquiryAttach.ts`, both products):

- **By itself, MARKETING only:** the sender's address is the contact of exactly one account
  with an active lead. The enquiry is linked to that account, whether or not a default owner
  is set, and closed; the lead's owner gets the in-app notice `company.inquiryAgain`.
- **By hand:** when **Add to pipeline** or **Convert to account** finds the company on file, the
  screen offers to link the enquiry to it (`POST /api/admin/company-inquiries/[id]/attach`,
  `company.write`). It is closed only when somebody looks after the account (the lead's
  owner, else `Company.accountOwnerId`), who is told; otherwise it keeps its status, because
  linking is not answering.
- The contact permission follows only when the sender is the contact on file: it is one row
  per account, for one address.
- The public answer stays `{ ok: true }`. No e-mail is sent.

## Picking a call

`inquiryCallBooking` (org setting, MARKETING, **off by default**, on the settings form's sales
tab): after sending the form the visitor may pick a call from the default lead owner's free
hours (`src/lib/inquiryCall.ts`, `GET|POST /api/company-inquiry/call`).

- **While it is off** the form answers `{ ok: true }` as before: no token, no hours, no
  invitation. It also reads as off without a default lead owner, and under
  `outboundApproval = 'lead_mail_blocked'` (no invitation could leave).
- **The hours** are the owner's availability of the next two weeks, minus their meetings, their
  connected calendar, away days and booking rules, with at least two hours' notice. The admin
  sets them on `/admin/company-inquiries/hours`, the rep on `/sales/calendar/hours`.
- **Booked:** the request is a lead of that owner. The meeting is created on the lead through
  `bookWithoutConflict()`, the visitor gets the guest invitation in the language of the form,
  the owner the in-app notice `company.callBooked`.
- **Asked for:** any other request (a known contact, a name on file, another owner). The hour
  is kept on the enquiry, admins get `company.callAsked`, nothing is mailed, and somebody
  arranges the call by hand.
- **The visitor cannot tell the two apart.** Every accepted submission gets a token, the
  honeypot's included, the answer to a choice is the same, and an hour asked for is no longer
  offered, like a booked one. Otherwise the form would say who is already a contact.
- One call per enquiry: `CompanyInquiry.note` is claimed with a conditional update
  (`call-asked:<ISO>` / `call-booked:<ISO>`, `src/lib/inquiryCallRule.ts`). The token is signed
  and lasts a day.

## Rate limit

The `company-inquiry` bucket (3 per hour per client IP) is unchanged. A ticked
product-news box sends one confirmation (double opt-in) mail, capped at **one per address
per UTC day** whichever tenant's form asked (#2569 § 9, `ContactConfirmationMailCap`) —
see [`docs/contact-permission.md`](../contact-permission.md) § Double opt-in.
