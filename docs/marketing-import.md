# The marketing account import: the column contract (#2404 / story #2391)

The marketing team's customer base still lives in a spreadsheet. This is the written
contract for turning that file into accounts and funnel records: which column is required,
in what format, and which field it lands in. Without it the same file is interpreted
differently on every run.

- **The engine** is the shared one — `runImport({ parse, validate, resolve, apply })` and
  the shared delimited parser in `src/lib/importPreview.ts`, the same ones the roster feed
  runs on ([`roster-feed.md`](roster-feed.md)). There is no second parser and no second
  dry-run engine in this tree.
- **The hooks** are `src/lib/marketingImport.ts` (pure: the contract, the match key, the
  diff) and `src/lib/marketingImportStore.ts` (the only Prisma-aware half).
- **The CLI** is `npm run import:marketing-accounts`.
- **What a row becomes** is [`marketing-vertical/pipeline-record.md`](marketing-vertical/pipeline-record.md):
  account = `Company`, funnel record = `MentorshipRelation`, lead person = a `MENTEE` `User`.
- **A sample file with the edge cases** (VAT id, a Turkish name, a stage without a contact,
  `ß`, a trial with its dates and one without — #2554): `scripts/fixtures/marketing-accounts-sample.csv`.
  A unit test runs it twice and expects six `CREATE`s, then six `UNCHANGED`.
  A lower-case `.csv` or `.tsv` directly in `scripts/fixtures/` is the one exception
  `.gitignore` lets through — a synthetic fixture goes there, a real export goes nowhere
  near the checkout.
- **How to run it against real data** — backup, owner, dry run, reading the report, fixing
  rows, apply: [Running it](#running-it).

## There is no tenant column

**One run imports into exactly one organisation: the one that owns `--owner`.** The
organisation is never a column, and no header spelling of "org", "tenant" or "mandant" is
accepted — a unit test asserts it. A spreadsheet that could name a tenant would be a
cross-tenant write whose only authorisation is a cell someone typed
([`tenant-isolation.md`](tenant-isolation.md)).

For the same reason, `owner_email` is **not** a marketing-specific role. `Role` is frozen
(`ADMIN | MENTOR | MENTEE | COMPANY | SOURCE`, `prisma/schema.prisma`); an owner is any
existing `ADMIN` or `MENTOR` **of that same organisation**.

## File format

Anything the shared parser reads: `,` `;` `\t` or `|` (sniffed from the header line, or
forced with `--delimiter`), CRLF, a UTF-8 BOM, quoted fields with embedded newlines and
`""` as an escaped quote. A German Excel export works unchanged.

Header matching is **case- and whitespace-insensitive**, and each column accepts a few
aliases (below), so `E-Mail`, `email ` and `contact_email` are one column. The table names the common
ones; `marketingImportColumns.ts` has them all, among them those we know from common CRMs and address books
(their exports change with version and language, so the screen always lets the match be corrected).

**The admin panel takes more than the CLI** (#4371). It reads an `.xlsx` workbook (its first
sheet with rows; date cells become ISO dates) and a CSV in UTF-8, UTF-16 or a Turkish/German
Windows code page, and shows which of the file's columns became which field
(`src/lib/importFile.ts`, `src/lib/importColumns.ts`). A wrong or missing match is corrected
there with a select, so the file itself never needs editing. The CLI reads UTF-8 text only.

## The columns

Only `name` is required. Everything else may be blank, and a blank cell means *"this file
has no opinion"* — it never blanks a value that is already stored. `-`, `n/a`, `keine`, `yok` and the like
are blank too (not in `name`).

Every length below comes from `src/lib/textLimits.ts` (the one source of truth, #1433) and is
checked per field: a value past its cap is a row-level `ERROR`, never a silent truncation.

| Column (aliases) | Req. | Format | Lands in |
| --- | --- | --- | --- |
| `name` (`company`, `firma`, `firma adi`) | **yes** | free text, ≤ 191 chars | `Company.name` |
| `legal_name` (`legal name`, `firmenname`) | no | free text, ≤ 191 | *nothing yet* — see "Columns with no home" |
| `country` (`land`, `ulke`) | no | **ISO-3166-1 alpha-2**, e.g. `DE`, `TR`, `AT`, or the country's name in English, German or Turkish (`Deutschland`, `Türkiye`); the code is stored, upper case | `Company.country`, and the lead's `User.country` |
| `city` (`stadt`, `sehir`) | no | free text, ≤ 191 | the lead's `User.city` (there is no `Company.city` column) |
| `vat_id` (`vat`, `ustid`, `vergi no`) | no | as written; matched with separators and case removed (`DE 123.456-789` = `de123456789`); ≥ 4 alphanumerics, ≤ 64 | `Company.vatId` |
| `website` (`url`, `web`) | no | free text, ≤ 191 | *nothing yet* |
| `industry` (`branche`, `sektor`) | no | free text, ≤ 191 | `Company.industry` |
| `locale` (`language`, `sprache`, `dil`) | no | `de`, `en` or `tr`, or the language's name (`Deutsch`, `German`, `Almanca`, `de-DE`) | the lead's `User.preferredLanguage` |
| `stage` (`funnel_stage`, `status`) | no | a stage **key** of this organisation's own pipeline, or the stage's name as the app shows it | `MentorshipRelation.pipelineStatus` |
| `source` (`quelle`, `kaynak`) | no | free text, ≤ 191 | the lead's `User.referralSource` |
| `monthly_transactions` (`transactions`, `bestellungen`) | no | whole number; `.`/`,`/spaces allowed as grouping | *nothing yet* |
| `mrr` (`monthly_revenue`) | no | money; `1.250,00` and `1,250.50` both read, parsed to integer minor units; euros only (`€` or `EUR` may stand beside it, another currency is refused) | *nothing yet* |
| `owner_email` (`owner`, `contact owner`, `betreuer`) | no | e-mail **or full name** of an `ADMIN`/`MENTOR` in this org; a name must belong to exactly one active colleague; blank = `--owner` | `MentorshipRelation.mentorId` |
| `channels` (`kanale`, `kanallar`) | no | `;`-separated list, trimmed and de-duplicated (`Amazon;eBay;OTTO`). Each name must resolve to the vocabulary in `src/lib/salesChannels.ts` (aliases: `Amazon FBA`, `ebay.de`, `Shopware 6` …); an unknown one fails the row with the valid list | `CompanyChannel` rows, status `USING` — **additive**: a re-run adds what is missing and never removes a channel or changes a status set on the account page (#2408) |
| `contact_name` (`ansprechpartner`) | no | free text, ≤ 191 | `Company.contactName` **and** the lead's `User.fullName` |
| `contact_first_name`, `contact_last_name` (`first name`, `vorname`, `ad`; `last name`, `nachname`, `soyad`) | no | joined into `contact_name` when that column is blank | as `contact_name` |
| `contact_email` (`email`, `e-mail`) | no | an address, also as `Ada Lovelace <ada@example.com>` or `mailto:…`; `@import.local` / `@erased.local` refused | `Company.contactEmail`. It is also the lead person's **identity** for matching — but a lead this importer *creates* is stored under a generated stand-in address, never this one (see "What it writes") |
| `contact_phone` (`telefon`, `phone`) | no | free text, ≤ 40; compared by normalised digits, so a re-spelling is not a change | `Company.contactPhone` **and** the lead's `User.phone` |
| `contact_position` (`job title`, `position`, `görev`) | no | free text, ≤ 120 | `Company.contactPosition` |
| `external_id` (`external id`, `externalid`, `externe_id`, `externe id`, `harici_id`, `harici id`, plus the org's own `importExternalIdAliases` setting — a comma/newline list such as the name the tenant's export gives the column, default none) | no | the account's id in the upstream product the tenant sells — its stable key, which never changes for the account; ≤ 191, stored as written; matched trimmed and case-insensitively | `Company.externalId` — what the usage feed and the account-event ingest match on ([`usage-feed.md`](usage-feed.md), [`integrations/account-events.md`](integrations/account-events.md)) |
| `trial_started_at` (`trial_start`, `trial start`, `testbeginn`, `test_beginn`, `deneme_baslangic`, `deneme başlangıç`) | no | ISO date — see [Dates](#dates-2554) | the funnel record's `trialStartedAt` |
| `trial_ends_at` (`trial_end`, `trial end`, `testende`, `test_ende`, `deneme_bitis`, `deneme bitiş`) | no | ISO date; not before `trial_started_at` | the funnel record's `trialEndsAt` — what the trial reminders and the expiry sweep read |
| `customer_since` (`customer since`, `kunde_seit`, `kunde seit`, `musteri_tarihi`, `müşteri tarihi`) | no | ISO date | the funnel record's `startDate` — what the cohort, retention and aging reports read |
| `contract_ends_at` (`contract_end`, `contract end`, `vertragsende`, `vertrag_ende`, `sozlesme_bitis`, `sözleşme bitiş`) | no | ISO date; **only on a `DEAL_WON` row** (an `ERROR` otherwise) | the funnel record's `contractEndsAt` — a won customer who gave notice (#2844); shown as `cancellation_pending` until a human moves the record |
| `follow_up_on` (`follow_up`, `next_follow_up`, `wiedervorlage`, `takip tarihi`) | no | ISO date, 2000–2100; a time is dropped, a follow-up is a day | the funnel record's `nextActionAt`. A day that has passed lands as an overdue step and sends **no** reminder |
| `next_step` (`next action`, `nächster schritt`, `sıradaki adım`) | no | free text, ≤ 280 | the funnel record's `nextActionNote`; both columns write one line into the record's history. A record that has, or ever had, a follow-up keeps it unless the run overwrites: a finished step must not come back |
| `note` (`notes`, `notiz`, `bemerkung`, `kommentar`, `not`, `açıklama`) | no | free text, ≤ 5000, line breaks allowed | one `AccountNote` on the company, written by the person who ran the import. Additive: a text the account already has is not added again, a new text is a further note |

On the screen, a `Name` column beside a `Firma`/`Company` column is read as the person
(`headerElse` in `marketingImportColumns.ts`); the mapping shows it. The CLI reads `name` as the
account, always.

### Dates (#2554)

The date columns take exactly three shapes:

- `2026-05-04` — a calendar **day**, stored as midnight UTC (the same reading as a trial end
  typed into the app, so the reminder ladder, which compares UTC days, sees the same day);
- `04.05.2026` — the same day as a German or Turkish spreadsheet writes it; with dots the day
  always comes first;
- `2026-05-04T10:30:00Z` or `2026-05-04T12:30+02:00` — a date-time **with** a zone, what a
  system export writes.

Anything else is a row `ERROR` naming the column: `04/05/2026` (day-first and month-first
cannot be told apart, and a wrong guess moves a trial end by months without a single error),
a time without a zone (it would mean the importing machine's timezone), an impossible date
(`2026-02-30` is refused, not rolled into March), or a year out of range. The range is
**2000–2100 for the two trial dates** (the bound a trial end typed into the app has) and
**1900–2100 for `customer_since`** — a merchant can have been a customer since 1998. The
error names the range: `customer_since must be an ISO date (…) between 1900-01-01 and
2100-12-31, got "…"`.
`trial_ends_at` before `trial_started_at` is an `ERROR` too — and the check is on the pair
the record **ends up with**, not only on the file's pair: a file that gives only
`trial_started_at` for a record whose stored `trial_ends_at` is earlier would, filling the
gap, leave a trial that ends before it began, so that row is an `ERROR` (`trial_ends_at
would be before trial_started_at (the record keeps its trial_ends_at; …)`). Give both dates,
or run with overwrite.

A row placed in `TRIAL_ACTIVE` whose trial end — from the file, the record, or the default
window counted from `trial_started_at` — is **already in the past** imports, and the preview
warns: `trial_ends_at is in the past (YYYY-MM-DD): the record will move to TRIAL_EXPIRED on
the next sweep`. If that is not what the source system says, the date is wrong, not the
stage.

The dates live on the **funnel record**, so they are written only when the row places one
(a `stage` and a contact with an address or a phone number). A row that carries dates but places no record says so in
its reason — `trial_ends_at, customer_since not stored: the row places no funnel record` —
and the account itself still lands.

### Status words of the list itself

A list kept by hand says "Angebot" or "Kunde" where the pipeline says something else. The
preview on `/admin/import` collects the words no stage has and lets the admin choose the stage
each one means, or "no stage" (the company lands, no funnel record does). The browser puts the
choice into the text it sends (`translateColumn()`, `src/lib/importColumns.ts`), so the engine
and its rule below stay as they are, and a changed choice needs a new preview before it can be
applied. The CLI has no such step: the file names the stages.

### A list without stages

A row that names no stage writes its company and contact and **no lead**. The preview counts the
rows that have a contact address and no lead yet (`metrics.withoutStage`), and the screen offers one
stage for all of them (`defaultStage`). It never moves a record that exists, and an account whose
own contact is somebody else is left alone. It also works after a first run without it.

### The `stage` column takes MARKETING funnel keys only

The value is validated against **this organisation's own `PipelineStage` rows** — for a
marketing tenant those come from the `MARKETING_FUNNEL` preset
(`src/lib/programTemplates.ts`):

```
LEAD_NEW · LEAD_CONTACTED · LEAD_QUALIFIED · TRIAL_ACTIVE · TRIAL_EXPIRED · DEAL_WON · DEAL_LOST

(An org provisioned before #2840 may still have `DEAL_PROPOSAL` / `DEAL_NEGOTIATION`; a
row naming them imports only where the org kept those stages.)
```

(`src/lib/programTemplates.ts:551-570`; the two trial keys since #2518.) `DEAL_LOST` is the
one off-path stage. A row placed at `TRIAL_ACTIVE` is stamped with a trial window — see
"What it writes" below. An organisation provisioned before #2518 may not have the trial
rows yet (nothing backfills them); the error message lists the keys it really has, and
`infra/README.md` § "Go-live checklist for the MARKETING org" (#2579) is how an operator
adds them.

An unknown value is a row-level `ERROR` that names the keys the organisation does have.
Nothing is hardcoded: a tenant that renamed or extended its stages is validated against
what it actually has (`resolvePipelineStages`, and `npm run check:stage-keys` is the guard
against a literal creeping back in).

The **key** is what goes in the cell, never the label. The Turkish/German words on the
board are labels.

### Columns with no home yet

`legal_name`, `website`, `monthly_transactions` and `mrr` are part of the
contract: they are **validated** (a malformed `mrr` fails its row now, not in six months)
and carried into the run report, and the CLI prints the list up front. They are not
persisted, because no column holds them yet — revenue and volume belong with metering.
(Sales channels used to be on this list; since #2408 they land in `CompanyChannel`.)

They are **not** silently dropped: `--report=<path>` writes the complete per-row JSON,
including these fields, and the same file can simply be replayed once the column lands.
Adding a speculative column for each of them would be five schema changes nobody has
designed yet.

## Matching: which existing account is this row? (#2405)

The order is **`external_id` > `vat_id` > name + country** (#2554).

0. **`external_id`**, trimmed and compared case-insensitively (MySQL's collation compares
   the column that way when the usage feed looks it up, so two spellings the database
   calls equal must not be two accounts here). The product's own id for the merchant can
   only **confirm** what the weaker keys say — it is never overruled by them and never
   guessed around. Each of these is a row-level `ERROR`, in the dry run as well as the
   apply, and nothing on the row is written:
   - two accounts of the organisation already carry the id (`Company.externalId` is
     deliberately not unique — see its schema comment): merge them in the app first;
   - the id names one account and the `vat_id` names another;
   - the id is new, and the `vat_id` / name finds an account that carries a **different**
     external id;
   - an earlier row of the same file gives the id to a different account (or to the same
     merchant under a different `vat_id`).

   An id no account carries yet falls through to the keys below, and the account they find
   has it filled in as a gap — which is how the first run over an account master that
   predates the column gives every account its id.
1. **`vat_id`**, normalised (upper case, separators stripped). The strongest identity a
   merchant has across systems, and the reason `Company` now carries
   `@@unique([orgId, vatId])` — org-scoped, never global, because two tenants may each hold
   the same merchant and MySQL allows many NULLs in a unique index.
2. Otherwise **normalised name + country**. The normaliser is the repo's existing
   `normalizeNameKey()` (`src/lib/duplicateDetection.ts`): it transliterates İ/ı/ş/ğ/ü/ö/ç
   and strips accents *before* lowercasing. A plain `toLowerCase()` cannot do this —
   `'İ'.toLowerCase()` is `i` plus a combining dot, two code points — so `İstanbul Tekstil
   A.Ş.` and `ISTANBUL TEKSTIL A.S.` would be two accounts on every run. Country is the
   other half because `address` is free text: two merchants of the same name in two
   countries must stay two accounts.
3. **A country missing on one side falls back to the name alone** — but only when exactly
   one stored account bears that name. `Company.country` and `Company.vatId` arrive with
   this feature, so on the first run every account the tenant already holds has both
   `NULL`: an exact name+country key would compare the stored `acme gmbh␀` against the
   file's `acme gmbh␀DE` and duplicate the whole account master on the one run that
   matters. A loosely matched account has its `country` filled in as a gap, so the next run
   keys exactly. If two stored accounts share the name in **different** countries and the
   row names none, the row is a `SKIP` reading *ambiguous* — add a `country` or `vat_id`
   column. It is never guessed.

**`ß` does not fold to `ss`.** The normaliser transliterates İ/ı/ş/ğ/ü/ö/ç and strips
accents, but leaves `ß` as its own letter, so `Grüße Süßwaren` and `Grüsse Süsswaren` are
two accounts. #2405's criterion names `ß` among the characters that must "match correctly";
the deliberate reading here is that matching correctly means *not* fusing two spellings a
human wrote differently — one is a legal name, the other a transcription — and the run stays
idempotent for either spelling on its own. A file that mixes both needs a `vat_id`.

Resolution is **batched**: one query loads the organisation's accounts, one loads the lead
users the file names, one loads their relations — not three per row. (The name half is
matched in memory because `normalizeNameKey()` is a JavaScript function; a `WHERE` built
from raw names would be a second, weaker normaliser, which is the bug this is here to
prevent.)

Two rows for the same account **in one file**: the first one is the account. A later row that
names **somebody new** (another `contact_email`, or another name when it has no address) is one
more person of it: an `UPDATE` that writes a `CompanyContact` row, plus the row's `note` when it
has one. Nothing else of that row is used, its stage, owner and dates included. This is the
contact export of another CRM, one row per person (`extraContacts` in the diff context, on for the
file import only; a connector's batch keeps one row per account). A later row that names nobody new
is a `SKIP` naming the row it duplicates. The check is on the account a row **resolves to**, not
on the identity it claims — one merchant listed twice with the VAT filled in on only one of
the two lines holds two different claimed keys and is still one account.

A duplicate line that gives the account a **different `external_id`** than the line that
won is not a harmless duplicate, it is the file contradicting itself about who the id
belongs to: an `ERROR` (`external_id "Y2" differs from the external_id row 1 gives the same
account`), in the preview too. That holds whether the account is new or already in the CRM
— including the cutover case, where every row matches an account whose id is still empty.
The same id again (any spelling) or no id at all stays the plain `SKIP`.

## Row outcomes

The engine's own vocabulary, no new states:

| | |
| --- | --- |
| `CREATE` | no existing account matched |
| `UPDATE` | matched, and something would be written (account fields, the lead, or a stage move) |
| `UNCHANGED` | matched and nothing would be written — **what a second run of the same file produces for every row** |
| `SKIP` | the row duplicates an earlier row in the same file |
| `ERROR` | the row is unwritable; `reason` says why. Never thrown — the run continues |

A row carries a `reason` even when it lands, for the two soft cases:

- **a stage but neither `contact_email` nor `contact_phone`** — the `Company` is written, the stage
  is not placed, because a funnel record needs a person (`menteeId` is a required FK). Losing the account
  because nobody typed a contact would be the worse failure. A row with only a number is keyed on
  that number, like a lead typed by hand; once a later file adds the address, it is still that lead.
- **an `owner_email` nobody in the organisation has** — same: account written, stage not
  placed.

A contact whose lead already has an **active** funnel record with a *different* owner is an
`ERROR`, not a silent re-pointing: changing `mentorId` in place would re-attribute somebody
else's work ([`mentor-transfer.md`](mentor-transfer.md), #419).

## What it writes

- `Company` — created or updated (see the table above).
- The **lead person** — a `User` with `role: 'MENTEE'`, `companyId` set to the account, a
  sentinel password (`NO_LOGIN_PASSWORD`) that `bcrypt.compare` can never match, and a
  **generated stand-in address** on `import.local` rather than the merchant's mailbox. The
  sentinel alone would not be enough: `/api/auth/forgot` mails a reset link to any existing
  user and `/api/auth/reset` consumes it, so a real address would make every imported
  contact a claimable login. The real address stays on `Company.contactEmail`. No
  invitation and no "set your password" mail is sent, ever. Rationale and the deviation it
  represents: [`marketing-vertical/pipeline-record.md`](marketing-vertical/pipeline-record.md).
- The **funnel record** — a `MentorshipRelation` (owner, lead, account, stage), created
  through `src/lib/activeMentorship.ts` so "one mentee, at most one active mentor" (#419)
  holds.
- The **funnel record's dates** (#2554) — `trial_started_at`, `trial_ends_at` and
  `customer_since` (→ `startDate`). A record the row **creates** takes every date the row
  carries. On an **existing** record they go through the one overwrite policy
  (`planFieldUpdates`): an empty date is filled, a stored one that disagrees is left alone
  and named in the reason (`left alone: funnelRecord.trialEndsAt`), and only
  `--authoritative` overwrites it. `startDate` is never empty on a stored record (it
  defaults to the insert), so `customer_since` corrects an existing record only under
  `--authoritative`.
- The **trial window** (#2551) — when a row lands in `TRIAL_ACTIVE` (a create at that
  stage, or an update that *moves* a record into it) and **neither the file nor the record
  gives an end**, `funnelRelationCreateData` / `funnelRelationUpdateData` stamp one through
  the same rule every other write into the stage uses (`trialWindowFor`,
  `src/lib/trialReminderRule.ts`): `trialEndsAt` = `trial_started_at` + the organisation's
  `trialLengthDays` (default 30) when the file gives a start, else the run time + that
  length (and `trialStartedAt` = the run time). **A date from the file always wins over the
  stamp**, a re-run that does not move a record stamps nothing, and an existing window is
  never overwritten.

  The dry run says it on the row before it happens:
  `trial_ends_at is blank: the default trial window applies (30 days from the import day)`.
  A record that already sits in `TRIAL_ACTIVE` with **no** end, and a file that gives none,
  is reported as `… no trial reminder will be sent until one is set` — fill `trial_ends_at`
  for it (a gap, so no `--authoritative` needed) rather than accepting a silent trial.
- **Stage history** — a `StatusChange` on the relation when an existing record *moves*
  (`src/lib/stageChange.ts`, which refuses a no-op row by construction). A relation
  **created** at a stage gets no `StatusChange`: `stageEnteredAt()` already answers from
  `startDate`, and a `from → to` row would record a move that never happened.

One database transaction per **row**: a refused row leaves none of its four tables
half-written, and the rest of the file still lands.

## Running it

This is the runbook: what to do, in order, when you have the real customer file in hand.
It does not restate a rule another page owns — each warning below links the page that
does. For a tenant's first production import of its existing customer table, follow the
[cutover checklist](#cutover-checklist-2555) at the end; it points back into these steps.

There are two doors to the **same** engine (`runMarketingAccountImport()` in
`src/lib/marketingImportStore.ts`) — same parser, validator, match key, diff and writer,
same row outcomes, same activity-log row:

| | Where | Use it for |
| --- | --- | --- |
| **The admin panel** (#2552) | `/admin/import` → **Companies** | **production and the shared preview.** Runs inside the app, in the signed-in admin's own organisation; nobody connects to the database from outside |
| **The CLI** | `npm run import:marketing-accounts` | a local database — rehearsals on synthetic data, development |

### The admin panel (#2552)

- **Who:** an `ADMIN` of a **MARKETING** organisation. The mode is not shown anywhere else,
  and `POST /api/admin/import/marketing-accounts` answers an INTERNSHIP organisation
  `403 vertical_mismatch` (a code of its own: INTERNSHIP carries every capability, so the
  capability gate — `capability_unavailable` — could never be the one to refuse it) and a
  `MENTOR` `403`.
- **What it takes:** the file (picked, or pasted), the **default owner** — an active
  admin/rep of the organisation picked in the list (the CLI's `--owner`; same rule: pick one
  and keep it for every re-run), or, left on *Organization default (else me)*, the
  organisation's **default lead owner** from the same settings page (#2562 — the fallback the
  manual lead form and the demo-request conversion use), else the signed-in admin. The report
  names the owner the run used; the preview and the apply resolve it the same way — and **Overwrite values the file disagrees with**
  (the CLI's `--authoritative`, off by default). The organisation is always the admin's own;
  there is nothing to choose.
- **Preview (dry run)** is `--apply` left off; **Apply** is the same request with it on, and
  is offered only after a preview of exactly that input (file, owner, overwrite flag). The
  report shows the counts — New (`CREATE`), Update, Unchanged, Skipped, Error — and every row
  needing attention (all `ERROR`/`SKIP` rows and every row carrying a reason); **All rows**
  lists the rest. Row numbers and reasons are the CLI's, so steps 4 and 5 below read the
  same.
- **The numbers line** (#2555) — counts only, read off the run's own report by
  `marketingImportMetrics()`: accounts that land (`CREATE` + `UPDATE` + `UNCHANGED`), how many
  of them matched an existing account, how many carry an `external_id`, and for the rows placed
  in `TRIAL_ACTIVE` where the trial end comes from — written from the file this run, `kept`
  (the record already has one), the `default` window, or `missing` (a trial nobody will be
  reminded about). These are the numbers the cutover posts; nothing in them can carry a name.
- **Bounds:** at most `TEXT_LIMITS.marketingImportFile` characters (2 000 000) and
  `MARKETING_IMPORT_MAX_ROWS` (5 000) data rows per run — split a larger table into files and
  run them one after another (each is idempotent); 30 runs per admin per 10 minutes. The
  request body is read through a byte-bounded reader, so an oversized upload is refused
  (`413 file_too_large`) while it streams rather than after it was buffered.
- **One apply at a time per organisation.** An apply takes the `JobLease`
  `marketing-import:<orgId>` (`src/lib/jobs/lease.ts`, TTL 30 minutes, freed on completion
  and by expiry after a crash) for its whole run; a second apply meanwhile — another admin,
  another tab, the CLI — is refused with `409 import_running`. Without it two applies of one
  file would each plan against a snapshot from before the other wrote and create every
  account without a VAT id twice. A preview writes nothing and takes no lease.
- **What the panel does not have:** the CLI's `--report` JSON and `--delimiter` (the
  delimiter is sniffed; the API takes `delimiter` if a caller needs it). The report stays in
  the browser tab — nothing about the rows is stored server-side; the activity log gets
  `marketing.accounts.imported` with counts only, on apply.

### The CLI

```bash
# Dry run — the default. Nothing is written.
npm run import:marketing-accounts -- --file=$HOME/import/accounts.csv --owner=sales.lead@example.com

# Write.
npm run import:marketing-accounts -- --file=$HOME/import/accounts.csv --owner=sales.lead@example.com --apply
```

| Flag | |
| --- | --- |
| `--file=<path>` | required |
| `--owner=<email>` | required; an `ADMIN` or `MENTOR`. Their organisation is the run's organisation — see step 2 |
| `--apply` | write. Without it the run reports and touches nothing |
| `--authoritative` | let the file overwrite a value it disagrees with. **Off by default**: the file only fills gaps, so a value somebody corrected in the app survives a re-run (`planFieldUpdates`, the one policy shared with SSO sync and the roster feed) |
| `--delimiter=<c>` | force `,` `;` `\t` or `\|` |
| `--report=<path>` | write the full per-row JSON report, including the columns with no home yet |
| `--rows=<n>` | how many per-row lines to print (default 20) |

**A dry run is the same call with a writer that does not write.** There is no `if (dryRun)`
branch anywhere in the planning path — the preview is produced by the code that applies,
which is the property [`roster-feed.md`](roster-feed.md) spells out and #1432 lacked. The
one thing a dry run cannot show is a refusal only the write itself can make (step 5, "Only
under `--apply`").

### Before the first run

- **Where it runs.** Against production or the shared preview: **the admin panel**, and
  only the panel. The CLI runs from a checkout of the commit the target database is
  deployed at, after `npm install` (which also runs `prisma generate`), on **Node ≥ 22.6** —
  it loads the TypeScript engine under `src/lib` through `--experimental-strip-types`. It
  cannot run inside the app container: the runtime image is `node:20-slim` and ships
  neither `scripts/` nor `src/` (`Dockerfile`), and pointing a checkout at the production
  database from outside is what [`DATA_ACCESS_POLICY.md`](DATA_ACCESS_POLICY.md) rules out.
  The steps below name the CLI flags; the panel's controls are the same options (see the
  table above).
- **Which database.** The one `DATABASE_URL` names: the shell's value when it is set,
  otherwise the checkout's `.env`, which Prisma reads by itself. The CLI prints the
  organisation it writes to, but not the database host — know which one you are pointed at
  before you start.
- **Rehearse on synthetic data.** `npm run seed:demo` against a local database adds a
  MARKETING tenant (`prisma/seed-demo-marketing.mjs`) whose admin is
  `admin.marketing@demo.example.com`, and `scripts/fixtures/marketing-accounts-sample.csv`
  runs against it. That is as far as a contributor ever goes: a run against production or
  the shared preview is an operator action ([`DATA_ACCESS_POLICY.md`](DATA_ACCESS_POLICY.md),
  rules 1, 2 and 5).
- **Take a backup first.** Only what an import ADDED can be taken back: for a day, the screen's
  "Undo this import" removes the new companies and their leads that nobody has worked with since
  (`src/lib/marketingImportUndo.ts`). What it changed on an existing company, and a CLI run, have
  no undo. An `--apply` writes ordinary `Company`,
  `User`, `MentorshipRelation` and `StatusChange` rows, and the only complete way back is a
  restore — which also throws away everything else written since the dump. So take a fresh
  dump right before the first `--apply` against a shared database and write down which one
  it is. Where the dumps live, how one is taken and how it is restored:
  [`disaster-recovery.md`](disaster-recovery.md).
- **The file is personal data, and so is everything the run prints.** The export names real
  people with their e-mail addresses and phone numbers; the console output quotes account
  names and, in several reasons, contact addresses; the `--report` JSON carries every input
  field of every row. Keep all three in a directory of your own **outside** the checkout
  (`mkdir -m 700 ~/import`), never paste them into an issue, a PR or a chat, and delete them
  when you are done (step 7). What may be seen by whom, and for how long:
  [`DATA_ACCESS_POLICY.md`](DATA_ACCESS_POLICY.md) and
  [`pii-access-lifecycle.md`](pii-access-lifecycle.md).
  Two things make "outside the checkout" matter: `npm run` executes from the checkout root,
  so a *relative* `--file` or `--report` path resolves **inside** the repository; and
  `.gitignore` keeps `.csv`, `.tsv`, `.xlsx`, `.xls` and `.ods` files, in any letter case,
  away from `git add`, but not a JSON report.

### 1. Export the spreadsheet

- One header row first (a title above it is skipped: lines with one filled cell, then the column
  names, at least three of them or two below a blank line; a `sep=;` line is read as the separator); the headers are the column names or any alias from the table
  above, in any order and any case. Blank rows are ignored.
- Save it as **CSV UTF-8** ("CSV UTF-8 (durch Trennzeichen getrennt)" in a German Excel).
  The delimiter is sniffed, so `;` is fine — the *encoding* is not: Excel's plain "CSV"
  writes the machine's Windows code page (Windows-1252 on a German or Western machine,
  Windows-1254 on a Turkish one), the CLI reads UTF-8 only, and `Grüße Süßwaren GmbH`
  arrives as `Gr��e S��waren GmbH`. The broken encoding on its own produces **no
  `ERROR`**: the file validates, the broken names are stored, and a later, correctly
  encoded run creates a twin of every such account that has no `vat_id` (the name no longer
  matches) while leaving the broken name standing on those that have one (the file only
  fills gaps — `left alone: name`). Check before you run:

  ```bash
  iconv -f UTF-8 -t UTF-8 ~/import/accounts.csv > /dev/null && echo "UTF-8: ok"
  ```

- **Not UTF-8? Export it again as CSV UTF-8** from the workbook. Do not convert the file
  you have, for two reasons:
  - A conversion needs the code page the file was saved in, and a wrong guess does not
    fail. A Turkish (Windows-1254) file converted as Windows-1252 comes out as
    `Ýstanbul Tekstil A.Þ.` and `Yýldýz Aðaç Sanayi`: valid UTF-8 with no `�`, so it
    passes the check above, the CLI stores it without an `ERROR`, and the names no longer
    match anything (`normalizeNameKey` reads `ystanbul tekstil a` instead of
    `istanbul tekstil a s`).
  - A code page loses what it cannot hold before any conversion runs. Windows-1252 has no
    `İ`, `ı`, `ş` or `ğ`, and Excel writes `?` in their place. For a list that mixes German
    and Turkish merchants, the workbook is the only copy that still has every name.

### 2. Choose `--owner`

`--owner` decides three things at once:

1. **The organisation.** The run imports into the owner's organisation and nowhere else
   ([There is no tenant column](#there-is-no-tenant-column)).
2. **The default owner** of every funnel record whose row leaves `owner_email` blank. A
   row's own `owner_email` wins, and must be an `ADMIN` or `MENTOR` of the same
   organisation.
3. **Who the activity log names** as having run the import
   (`marketing.accounts.imported`, written on `--apply` only).

So pick the person who should own the unassigned leads in the right organisation — not
whoever happens to type the command — and use the **same** `--owner` on every re-run. A
different one does not re-point the records an earlier run created: each of those rows is
refused as `already_mentored` (step 5), because moving a funnel record is a transfer
([`mentor-transfer.md`](mentor-transfer.md)), never an import side effect.

### 3. Dry run

```bash
npm run import:marketing-accounts -- --file=$HOME/import/accounts.csv \
  --owner=sales.lead@example.com --report=$HOME/import/dry-run.json
```

Nothing is written, however many times you run it.

### 4. Read the output

Every run starts with a header block:

```text
=== Marketing account import (DRY-RUN — no writes) ===    ← (APPLY) when it writes
File            : /home/you/import/accounts.csv
Owner           : sales.lead@example.com (ADMIN)          ← owns every row without owner_email
Organization    : <org id>                                ← the tenant it writes to
Pipeline stages : LEAD_NEW, LEAD_CONTACTED, …             ← what the `stage` column may hold
Field policy    : fill gaps only                          ← "authoritative (overwrites)" with the flag
Columns known   : name, legal_name, country, …
Not stored yet  : legal_name, website, monthly_transactions, mrr — …
```

and then the rows. This is the real output for a four-line synthetic file:

```text
name;country;vat_id;contact_email
Acme Handel GmbH;DE;DE 811.234-567;
İstanbul Tekstil A.Ş.;TR;;
Acme Handel GmbH;DE;;
Beispiel AG;Deutschland;;
```

```text
Rows: 4
  CREATE: 2
  UPDATE: 0
  UNCHANGED: 0
  SKIP: 1
  ERROR: 1

Rows needing attention (2):
  row 3 [SKIP] name:acme handel gmbh DE — duplicate account in file (first seen at row 1)
  row 4 [ERROR] Beispiel AG — country must be an ISO-3166-1 alpha-2 code, got "Deutschlnd"

Sample of what would be written:
  row 1 [CREATE] Acme Handel GmbH → name, vatId, country
  row 2 [CREATE] İstanbul Tekstil A.Ş. → name, country

(Dry-run only. Re-run with --apply to write.)
```

Row 3 is a `SKIP` although it names no VAT id: it resolves onto the account row 1 is about
to create (same name, same country), and the duplicate check is on the account a row
*resolves to* ([Matching](#matching-which-existing-account-is-this-row-2405)). The run
exits `1` because of row 4.

- **Check the header block first.** `Organization` and `Pipeline stages` are the two lines
  that say whether this is the right tenant. If the stages read `APPLICATION_100,
  APPROVAL_PENDING_220, …`, the owner belongs to an *internship* organisation: every row
  with a stage comes back `ERROR`, each naming its own stage — e.g. `stage
  "LEAD_QUALIFIED" is not one of this organization's pipeline stages (APPLICATION_100, …)`.
  That is the wrong `--owner`, not a wrong file — it is exactly what the sample file
  produces when it is run as the internship demo admin.
- **The counts** mean what [Row outcomes](#row-outcomes) says.
- **Rows needing attention** lists every `ERROR` and `SKIP`, and every row that lands but
  carries a reason — at most `--rows` of them (default 20); the rest are in the `--report`
  file. `row N` is the N-th **data** row, so it is spreadsheet row N + 1 (the header is row
  1) as long as the sheet has no blank rows. The next column is the row's match key —
  `vat:<VAT id, normalised>` or `name:<name, normalised> <country>` — or, for a row that
  failed validation, simply its name.
- **Sample of what would be written** shows the first five `CREATE`/`UPDATE` rows and the
  fields each would write: account fields (`vatId`, `contactPhone`, …), `lead` (a new lead
  person) or `lead.<field>`, `funnelRecord` (a new funnel record) and `pipelineStatus` (a
  stage move). It is a sample, not the file: to look for a broken encoding, search the whole
  report — `grep -c '�' ~/import/dry-run.json` must print `0` (step 1), and
  `grep -nE 'Ý|Þ|Ð|ý|þ|ð' ~/import/dry-run.json` must find nothing (the letters a Turkish
  file read as Windows-1252 turns into; spelled as alternatives because a `[…]` class of
  them matches `ü` and `ß` too under a non-UTF-8 locale). A `?` Excel wrote for a letter
  its code page lacks looks like any other `?`, so read a few of the Turkish names as well.
- **The exit code:** `0` — no row errored; `1` — at least one `ERROR` row, in a dry run
  too, so a wrapper script can stop on it; `2` — the run was refused before it read a row
  (a missing `--file`/`--owner`, `owner_not_found`, `owner_role`). A Node stack trace
  instead of the banner means the run stopped before it produced a report — a file that
  does not exist, an unreachable database.

### 5. Fix the file, not the database

Every `ERROR` and `SKIP` is fixed **in the file, or in the app** — never by editing rows in
the database — and then you dry-run again, until the run shows `ERROR: 0` and every
remaining reason is one you accept.

| The reason says | What to do |
| --- | --- |
| `name is required` | the row has no account name: fill it in, or delete the row |
| `country must be an ISO-3166-1 alpha-2 code, got "Deutschlnd"` | two letters (`DE`, `AT`, `TR`, `CH`) or the country's name, spelled correctly |
| `vat_id is too short to be an identity` | usually a placeholder (`-`, `n/a`): correct it or blank the cell |
| `locale must be one of en/tr/de, got "…"` | one of those three, or blank |
| `stage "…" is not one of this organization's pipeline stages (…)` | use a **key** from the list in the message, never the label on the board. If *every* staged row says this, see step 4: the owner is in the wrong organisation |
| `monthly_transactions must be a whole number` · `mrr is not a number` · `mrr must not be negative` | fix the number; a currency sign and `.`/`,` grouping are fine |
| `contact_email is not an address` · `owner_email is not an address` | a typo, or two addresses in one cell — keep one |
| `contact_email is on a reserved stand-in domain` | `@import.local` / `@erased.local` are addresses the CRM generated, not mailboxes — usually the file was exported from the CRM itself. Use the real address or blank it |
| `<field> is longer than <n> characters` | shorten it. Nothing is truncated for you |
| `trial_started_at` / `trial_ends_at` / `customer_since must be an ISO date …` | write `YYYY-MM-DD` (or a date-time with `Z`/`±HH:MM`). In Excel: format the column as text `JJJJ-MM-TT` / `yyyy-mm-dd` before saving |
| `trial_ends_at is before trial_started_at` · `trial_ends_at would be before trial_started_at (the record keeps its …)` | one of the two is wrong in the source; fix it there. The second form means the file's date clashes with the one the record already has — give both dates, or run with overwrite |
| `external_id "…" differs from the external_id row N gives the same account` | two lines of the file are one merchant but carry two ids — one of them is wrong |
| `external_id "…" is carried by N accounts of this organization` | the CRM already holds duplicates under that id: merge them in the app, then dry-run again |
| `external_id "…" and vat_id name two different accounts` · `… differs from the external id "…" of the account this row matches` | the file and the CRM disagree about who this merchant is. Check the id against the source system; never "fix" it by blanking the CRM's value |
| `external_id "…" is already given to a different account by row N` · `… is given to row N with a different vat_id` | the file itself hands one id to two merchants — one of the two lines has the wrong id |
| `duplicate account in file (first seen at row N)` · `(matches N earlier rows by name; …)` | `SKIP`: one merchant, two lines. The first line won; move what the other one knows into it and delete it |
| `ambiguous: N existing accounts are named "…" — add a country or vat_id column` | `SKIP`: the CRM holds several accounts of that name. If they carry different countries, fill `country` or `vat_id` on that row. If they carry **no** country and no VAT id — the state every account is in before its first import — the file cannot tell them apart, whatever the row says: fix it in the app (set their country/VAT id, or merge the duplicates), then dry-run again |

Reasons on a row that **still lands** — nothing is lost, but something was not done:

| The reason says | What to do |
| --- | --- |
| `left alone: industry, contactPhone` | the CRM holds a different value and the file only fills gaps. If the file is right, correct the value in the app — or re-run with `--authoritative`, which overwrites **every** disagreeing field on **every** row, so dry-run that too and read all of it |
| `stage "…" not placed: the row has no contact e-mail and no phone number` | a funnel record needs a person. Add `contact_email` or `contact_phone`; the next run fills the account's gap and places the stage as an `UPDATE` |
| `stage "…" not placed: the account has a contact with an e-mail address, and the row names none` | the account's lead may stand under that address, so a number alone opens no second one. Add the address to the row |
| `stage "…" not placed: the row has no primary contact e-mail` | the same, from a connector's batch, which places a stage only with an address |
| `stage "…" not placed: owner_email "…" is not a user of this organization` | not an `ADMIN`/`MENTOR` of this organisation: correct it, or blank it to fall back to `--owner` |
| `stage "…" not placed: contact … is already the lead of row N` | two accounts share one contact, and one person leads one funnel record. Give the second account its own contact |
| `trial_ends_at is blank: the default trial window applies (N days from …)` | the trial end is being made up from `trialLengthDays`. For a customer whose trial is already running, put the real `trial_ends_at` in the file |
| `the record is in TRIAL_ACTIVE with no trial end and trial_ends_at is blank …` | a trial nobody will be reminded about. Add `trial_ends_at` to the row |
| `… not stored: the row places no funnel record` | the row has dates but no `stage` or no contact with an address or a number; the dates have nowhere to go until it does |
| `left alone: funnelRecord.trialEndsAt` (or `.trialStartedAt`, `.startDate`) | the record already has a different date. Correct it in the app, or `--authoritative` |

**Only under `--apply`.** Two kinds of refusal come from the write itself, so a dry run
shows those rows as the `CREATE`/`UPDATE` they were planned as, and they turn into `ERROR`
only when you write:

| The reason says | What to do |
| --- | --- |
| `… already has an active owner in this organization — transfer the record instead of importing it (already_mentored)` | the lead's funnel record belongs to somebody else (or to a different `--owner` from an earlier run). Put that person in the row's `owner_email`, or move the record with the transfer in the app ([`mentor-transfer.md`](mentor-transfer.md)) and re-run. Never change the owner in the database by hand |
| any other message — usually a database error with its Prisma code (`P2002: …`) | a constraint the plan could not see. `--apply` plans afresh from the database when it starts, so a change made in the app *before* it is already in its plan; this is somebody changing the same account *while* the apply runs. Dry-run again to see the current plan, fix what it names, re-run `--apply` |

### 6. Apply

```bash
npm run import:marketing-accounts -- --file=$HOME/import/accounts.csv \
  --owner=sales.lead@example.com --apply --report=$HOME/import/apply.json
```

Same file, same `--owner`, same flags as the last clean dry run. The first `--apply` is the
one that creates people, so read the dry run's `CREATE` count and believe it.

The output has the same shape, with `(APPLY)` in the banner. Each row is its own
transaction, so exit code `1` means *those* rows did not land and the rest did. Fix them
(step 5) and re-run `--apply` with the **whole** file — there is no need to cut it down to
the failed rows: `--apply` twice is safe by design, and everything already written comes
back `UNCHANGED`.

### 7. Check, then clean up

- **Dry-run the same file once more.** Every row that landed must now read `UNCHANGED`
  (`SKIP` rows and the rows that failed validation stay what they were). A row the apply
  refused — the "Only under `--apply`" table in step 5 — wrote nothing at all, because each
  row is one transaction, so it comes back as the `CREATE` or `UPDATE` it was planned as:
  match those against the `ERROR` rows in `apply.json` first. Any *other* `CREATE` or
  `UPDATE` means the file and the database disagree about who an account is: an encoding
  problem, or a `name`, `country` or `vat_id` that changed between runs. Stop and find out
  before applying again.
- **Spot-check** a few of the created accounts and their stage in the app.
- **Delete** the export, the `--report` files and every copy of them (downloads folder, a
  mail attachment). The dump from "Take a backup first" stays where it is and expires on its
  own schedule — [`disaster-recovery.md`](disaster-recovery.md) says how long, and it is
  not to be copied anywhere either.

## Cutover checklist (#2555)

The one-off move of a tenant's existing customer table into its production MARKETING
organisation. **An operator action** — a contributor never runs it, never sees the file and
never touches production ([`DATA_ACCESS_POLICY.md`](DATA_ACCESS_POLICY.md)). Everything
below happens in the admin panel ([The admin panel](#the-admin-panel-2552)); the numbered
steps of [Running it](#running-it) explain each reason and each fix. Tick every box, in
order; stop at the first one that does not hold.

**Before — preconditions (all must be true, none is done here)**

- [ ] The production MARKETING organisation exists and its pipeline has the trial stages
      (`TRIAL_ACTIVE`, `TRIAL_EXPIRED`) — verified by #2579.
- [ ] #2542 (the cross-tenant fixes) is closed and deployed.
- [ ] The **stage of the current paying customers** is decided (#2572, item 7), so every row's
      `stage` cell holds a key from [the MARKETING funnel](#the-stage-column-takes-marketing-funnel-keys-only),
      never a label.
- [ ] The **external id** is the account's id in the upstream product for every row — one key
      for the whole file, and the same one the usage feed and the account-event ingest use.
- [ ] A **freeze date** for the source table is agreed and announced: nobody edits the source
      system after the export is taken.
- [ ] The **default owner** is chosen (the person who owns unassigned leads) — and written down,
      because every re-run uses the same one.

**The file**

- [ ] Exported on the freeze date as **CSV UTF-8** ([step 1](#1-export-the-spreadsheet)), dates
      as `YYYY-MM-DD`, and the UTF-8 check passes.
- [ ] Stored **outside** any checkout, in a `0700` directory of your own. `.gitignore` refuses
      `.csv`/`.tsv`/`.xls`/`.xlsx`/`.ods` in any letter case everywhere except
      `scripts/fixtures/*.csv|tsv` (pinned by `scripts/test/gitignore-exports.test.mjs`), but the
      safe place is still nowhere near a repository. Never attach it to an issue, a PR or a chat.

**Backup**

- [ ] A **fresh dump taken right before the first Apply** and its path written down — on the
      app server, `infra/backup-db.sh --env prod` with the production `DATABASE_URL`, then
      `cat /var/backups/internship-crm/.last-prod` ([`disaster-recovery.md`](disaster-recovery.md)).
      For changes to existing companies that dump is the only way back. Dumps are pruned after `KEEP_DAYS`
      (default 7), so if the cutover might need undoing later than that, say so to whoever owns
      the server before starting.

**Dry run, until clean**

- [ ] Signed in as an ADMIN of the MARKETING organisation → `/admin/import` →
      **Companies** → file → the chosen owner → overwrite **off** → **Preview**.
- [ ] `ERROR` is **0**. Every `ERROR` and `SKIP` was fixed **in the source** (or in the app), a new
      export taken, and the preview repeated ([step 5](#5-fix-the-file-not-the-database)) — never
      by editing the database.
- [ ] Every remaining reason on a row that lands was read and accepted, in particular every
      `trial_ends_at is blank: the default trial window applies …` (a real running trial should
      carry its real `trial_ends_at`) and any `… no trial reminder will be sent …`.
- [ ] The numbers line reads as expected: `external id on` ≥ 95 % of the accounts; `missing` = 0
      under trials.

**Apply**

- [ ] **Apply** (confirm once) with the same file, owner and overwrite flag as the last clean
      preview. Any `ERROR` rows now come only from the write itself (step 5, "Only under
      `--apply`"): fix them and apply the **whole** file again.
- [ ] **Preview the same file again, then Apply it again: every row that landed reads
      `Unchanged`** (`UPDATE: 0`, `CREATE: 0`). Anything else: stop and find out why
      ([step 7](#7-check-then-clean-up)) before touching anything.
- [ ] Spot-check a few accounts, their board card and stage, and one imported trial's end date.
- [ ] No imported trial shows the "date missing" badge on its board card or an attention item
      `trial_no_end_date` for its owner (#2553) — the numbers line's `missing` = 0 says the same.

**Report and clean up**

- [ ] Post the counts — and only counts — as a comment on story #2391: total rows, New, matched,
      Error, external-id fill rate (`external id on` ÷ accounts), trial-end fill rate (trials
      minus `missing`, ÷ trials). The panel's numbers line and count chips are those numbers; no
      name, address or row goes in the comment.
- [ ] Delete the export and every copy of it (downloads folder, mail attachment). The report
      lives only in the browser tab — close it. The dump stays where it is, untouched, and
      expires on its own schedule.

## One lead typed in by hand (#2562)

The **"New lead / company"** dialog on `/admin/companies` (MARKETING orgs, ADMIN only) is
this importer with a file of one row — not a second lead writer.
`POST /api/admin/marketing-accounts` builds the row with `manualAccountTable()` under the
canonical headers, so the same validator, match key and diff decide it, and runs it through
`runImport` in **create-only** mode (`createMarketingAccount()` in
`src/lib/marketingImportStore.ts`, sharing `runMarketingRows()` with the CLI run):

| Plan | Written? | Answer |
|---|---|---|
| `CREATE` | yes — `Company` + stand-in lead + funnel record, via the import's database writer | `201`, with `companyId` and `leadId` |
| `UPDATE` / `UNCHANGED` (the match key found an account) | **no** (`createOnlyWriter` never updates) | `409 account_exists` + `companyId` — the dialog opens that account |
| `CREATE` whose contact already has an ACTIVE funnel record | no (`createOnlyPlan` turns it into a `SKIP`) | `409 contact_in_funnel` + `leadId` — the import would re-point that record at the new account; a form should not |
| the contact address is a staff user (ADMIN/MENTOR/COMPANY) of the org — typically the admin's own | no (checked before planning) | `409 contact_is_user` — staff is never a lead; the file import instead creates a separate stand-in lead, because the lead lookup matches `MENTEE` users only |
| the contact is another owner's lead (#419) | no (the writer's guard, transaction rolled back) | `409 already_mentored` |
| `SKIP` for an ambiguous name | no | `409 account_ambiguous` |

Differences from a file row, all deliberate: the contact e-mail is **required** (without it
the import places no funnel record, and a hand-typed lead that is not on the board is not
what the form promises); the owner is the acting admin; the stage defaults to the org's
first on-path stage and an off-path stage is refused (it would need a drop-off reason the
form has no field for). No marketing-consent record is written (#2577). INTERNSHIP orgs
never see the dialog, and the route answers them `403 vertical_unavailable`.

### The sales rep's own door (#2958)

The same dialog sits on `/sales` and `/sales/accounts` as **"New lead"** for whoever works
the sales surface (`hasSalesSurface`: a MENTOR, or an ADMIN in sales mode, of a MARKETING
org). It posts to `POST /api/sales/leads`, which calls the same `createMarketingAccount()`
with `origin: 'manual'` and the rep as the actor — so the activity log line is
`marketing.account.created` / `manual stage=…` with the rep's id. Three differences from
the admin route, none in the writer:

- **The owner is always the caller.** The body has no `ownerId`; one sent anyway (or an
  `orgId`) is stripped by the schema. The caller is re-read as a lead owner of their own org
  (`findLeadOwner`), so a deactivated account with a live session gets `403`.
- **Ids only for the caller's own records.** `409 account_exists` carries
  `{ mine: true, companyId }` only when the account has a record of the rep's (what
  `/sales/accounts/[id]` would open); a colleague's account answers `{ mine: false }` and
  nothing else. `contact_in_funnel` likewise returns the rep's own **active** `relationId`
  or no id — an older closed record of the rep's never answers for a colleague's open one.
- **A colleague's closed lead is not picked up.** The create-only plan only refuses a
  contact while it has an ACTIVE record; on this door, a contact whose lead person has no
  open record but at least one owned by someone else is refused as
  `409 { code: 'contact_in_funnel', mine: false }` before the writer runs — otherwise the
  rep would get a record on the existing person and see the colleague's data on it.
  Re-opening such a lead is an admin's transfer. A lead only the rep ever held may be
  re-opened by the rep.
  `account_ambiguous` does not echo the matcher's reason (it can name accounts).
- **Who:** MENTEE, COMPANY and SOURCE get `403`; an INTERNSHIP mentor or admin
  `403 vertical_unavailable`. The match key is the org's, so the same VAT id in another
  MARKETING org is a different account there.

Creating a lead mails nobody, on either door. The probes live in
`e2e/fixtures/authz-matrix.ts` (`SALES_LEAD_CREATE`), run by
`e2e/marketing-rep-new-lead.spec.ts`.

## Tests

`scripts/test/marketing-import.test.mjs` (`npm run test:marketing-import`) pins the four
properties that typecheck while being wrong: the match key (VAT beats name; İ/ı/ü/ß), a
second run being all `UNCHANGED`, the dry run planning exactly what the apply plans, and a
bad row being reported rather than thrown. Dependency-free, with an in-memory writer whose
funnel records are built by the same `funnelRelationCreateData` / `funnelRelationUpdateData`
the Prisma writer spreads — so the #2554 cases (external-id conflicts, ISO dates, the file
date winning over the default window, an imported trial showing up in
`selectDueTrialReminders`) are asserted against the data production writes.
