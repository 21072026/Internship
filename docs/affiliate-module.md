# Affiliate module

Status: **first release** (Story #3111: #3112–#3119). Supersedes the first draft,
which hard-coded one customer's contract terms and was dropped.

An organisation runs a partner (affiliate) programme inside the CRM: partners bring
paying customers, the organisation records the customers' payments, the module
computes the partners' commissions from the organisation's own commission plan, and
the organisation pays them out by bank transfer. The module is generic. **No
organisation's rates, tiers, contract text or previous tooling appear in this
repository** (CLAUDE.md, "Tenant names never enter this repo"): they are data, entered
per organisation, and every number in tests and examples here is synthetic.

## Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Where it runs | A module of the CRM, gated by the `affiliate` capability (MARKETING vertical). Every row carries `orgId`. |
| 2 | Commission rules | **A per-organisation commission plan (data)**, evaluated by one pure engine. The engine has no defaults that mirror a real contract. |
| 3 | Payment source | **Manual entry by an ADMIN** (`source` = `MANUAL`) and the account event `payment_received` from the source system (`API`, [#3355](#payments-from-the-source-system-3355)) both go through the one payment writer, `recordAffiliatePayment()`. Since #3846 the monthly invoice CSV (`INVOICE`, [Monthly invoice import](#monthly-invoice-import-3846)) is a third entry path. All of them carry the [commission base](#commission-base-35513552): the paid gross amount, with the month's list price beside it when known — the one-off commission is chosen by the list price, the percent earns on what was paid. No commission is written anywhere else — except the workbook import (`IMPORT`, below), which takes a previous system's history as recorded. A customer's [refund](#refunds-3475) has its own writer, `recordAffiliateRefund()`. |
| 4 | Attribution | A customer (the customer's id on the product side, opaque here) is linked to a partner **automatically** when an account event carries a matching `referral_code` ([Automatic attribution](#automatic-attribution-3354)), or by an ADMIN on the first manual payment entry. One partner per customer, first link wins. |
| 5 | Identity | Existing CRM sign-in, new `AFFILIATE` role. Partners moved from a previous system are **invited** (invitation / sign-in link); no password hash from another system is ever imported. |
| 6 | Referral codes | Fixed once the partner's account exists or the code has been used (a click, a customer, a commission) — until then the invited partner may choose its own on the registration form (#3961, [§ The partner's account](#the-partners-account)). Unique per organisation. A migrated partner keeps the exact code the previous system used (a number, a custom slug, or a user name with `.` and `@`, #3550). One rule: `src/lib/affiliateCodeRule.ts` — a letter or digit, then letters, digits, `.`, `@`, `-`, `_`, at most 100. A code with a space is refused by the import; that partner needs a new code. `/r/ada%40example` and `/r/ada@example` are one code; links carry `@` as `%40`. |
| 7 | Payouts | Recorded and approved in the CRM; the bank transfer itself stays manual. |
| 8 | Contract | Each organisation writes its programme copy and partner contract (per locale). A changed contract bumps its version, and every partner must accept the current version before the portal or its API answers. |
| 9 | Clicks | Not migrated. New clicks are counted through the tracked link `/r/<code>` as **per-partner, per-day counters only** — no IP, user-agent or cookie is stored ([Link clicks](#link-clicks-3541)). |

## The commission plan

One plan per organisation, stored on `AffiliateProgramSettings` and edited at
`/admin/affiliates/settings` (`src/lib/affiliateProgramSettings.ts`, the one writer;
`PUT /api/admin/affiliate/settings/plan`). Reading takes `affiliate.read`
(ORG_ADMIN and OBSERVER), changing `affiliate.write` (ORG_ADMIN only, never while
impersonating). A PROGRAM_ADMIN has no access at all: its reach is its cohort and
company grants, and affiliate data belongs to neither — opening it would open the
whole organisation. The screens tell such an admin so instead of failing. **The currency is EUR only for now** — a product
decision for the first release; the engine is currency-agnostic and widening is
the one list `AFFILIATE_CURRENCIES`. A real plan change bumps `planVersion`, stamps
`planEffectiveAt`, is audited (`affiliate.plan.update`) and re-evaluates every
partner on the queue (see "Re-evaluation after a plan change"); an unchanged save is a no-op. Money is **integer minor units** with an ISO currency
(same rule as `Offer` / `ProgramCost`). Shape:

| Field | Meaning |
|---|---|
| `currency` | ISO 4217 code all amounts of the plan are in. |
| `tiers` | Ordered bands `{ upToMinor, commissionMinor }`. A customer's **first payment** picks the band: the first band whose `upToMinor` is ≥ the payment. `topCommissionMinor` applies above the last band. Bounds are inclusive and in minor units, so there is no gap between bands. |
| `percentBps` | Percent phase rate in basis points (100 = 1 %). `0` disables the percent phase. |
| `switchAtCustomer` | The Nth paying customer of a partner that switches the partner to the percent phase. Null = never switches. |
| `boundaryCustomer` | `TIER` or `PERCENT`: what the Nth customer's own first payment earns. |
| `windowMonths` | A customer's payments earn percent commission for this many months from that customer's first payment. Null = no limit. |
| `payoutDays` | Days after a payment by which its commission is due (shown to the admin, not enforced). |
| `afterNotice` | `STOP_ALL` (nothing accrues once a termination takes effect) or `RUN_OUT` (customers referred before it keep earning inside their window; nothing for customers referred after). |
| `monthAligned` | (#3845) `true`: the percent phase starts at the **beginning of the calendar month** in which the switch customer first paid, and a customer's window runs `windowMonths` calendar months from the beginning of its first paying month. `false` (and every plan stored before #3845, which has no such key): both start at the payment itself. A new plan in the form starts as `true`. |
| `timeZone` | (#3845) IANA zone whose calendar months `monthAligned` counts in; default `Europe/Berlin`. Refused if the runtime does not know it. |

**Engine semantics** (fixed, documented here, not configurable):

- Before the switch, each paying customer earns **one** tier commission, on its
  first payment. Later payments of that customer earn nothing before the switch.
- The switch instant is the first payment of the partner's `switchAtCustomer`-th
  paying customer. From then on, every payment received **at or after** that
  instant earns `percentBps` — for all of the partner's customers, the earlier ones
  included — inside each customer's window. Nothing is recomputed retroactively.
- **Month-aligned plans** (#3845): the switch instant is moved back to the
  beginning of that payment's month (`monthStartInZone()`, Intl only, DST-safe),
  so the month's earlier payments of earlier customers earn the percent too. A
  first payment of a customer **before** the Nth still earns only its tier, even
  inside that month. The window end is `customerWindowEndsAt()` — month-aligned,
  the 1st of the month `windowMonths` after the first paying month.
- **Which amount** (#3845): a first payment's tier band is picked by the payment's
  `listAmountMinor` (the price list's price for the month's transactions) when it
  has one, else by `amountMinor`; the percent phase always earns on `amountMinor`
  (what was paid). A count priced by the list (#3844) stores the same value in both.
- **Billing month** (#4864): a payment may name the month it is for
  (`AffiliatePayment.servicePeriod`, the 1st of that month; written from the data
  import's `billing_month`, the monthly invoice CSV's "billing period" column and the
  manual entry's "month billed"). When it does, every rule above reads that month —
  through `serviceInstant()`, noon UTC of the 1st, so a zone west of UTC still reads
  the right month — never the day the money arrived: the customer's order, its first
  month and so its window, the percent switch, its term period and the termination.
  The window is therefore "the first `windowMonths` billing months": a month inside
  it earns however late it is paid (no cutoff), the month after it never does, and a
  month before the switch paid after it stays before it (the percent never reaches
  back). Only the due date (`receivedAt + payoutDays`) and `accruedAt` stay on the day
  received. Without the column (every row recorded before it) the payment is placed
  by `receivedAt`, exactly as before. Every commission list, statement and export
  names the month (`payment.servicePeriod`, falling back to the month received).
- **Directly-paid customers started mid-month** (#4863,
  `src/lib/affiliateManualTierRule.ts`): no free period (its end — `freeUntil` + 1
  day, else registration + `freeMonths` — falls on or before the day after
  registration) and registered on a day other than the 1st. Such a customer's first
  invoice covers a few days only, so its one-off commission is **set by hand** for
  now: the engine holds the first payment's TIER commission (`MANUAL_TIER_PENDING`,
  no row) until an admin enters `AffiliateCustomer.manualTierBaseMinor` — the list
  price of the first 30 days, as an amount or a transaction count priced by the list
  — and then picks the band by it. The customer still counts as a paying customer
  (ordinal, window); a first payment in the percent phase is unaffected. The writer
  is `setManualTierBase()` (partner lock + re-evaluation + AuditLog
  `affiliate.customer.manual_tier`, `POST /api/admin/affiliate/customers/[id]/manual-tier`,
  409 `not_required` for anyone else); the admin's customer list shows a badge and
  the number waiting, and warns when the 30 days are not over yet. **The partner
  never sees the state** — no partner-facing reader loads it. The rule needs the
  registration day and the free period: a customer created by a payment entry
  (registration = entry day) with no `freeUntil` is judged by `freeMonths` only.
- A customer's ordinal is decided by **first-payment date** (its billing month when
  known, #4864), not by entry order.
  The engine therefore judges a partner's **whole** history in one pass, and a
  back-dated entry is answered by running it again.
- A first payment of zero does not make a paying customer.
- Each commission records the plan version it was computed under.

### Partner term periods (#4075)

Some partners work on terms of their own. A partner can carry **dated term
periods** (`AffiliatePartnerTerms`, admin: Partners → "…" → Commission terms;
API `GET/POST /api/admin/affiliate/partners/[id]/terms`, `DELETE …/terms/[termsId]`).

- A period starts at `effectiveFrom` — the UTC midnight of a calendar day, the
  same convention as a payment's date (`parseCalendarDay`), so "from 1 December"
  holds every payment dated 1 December whatever the plan's zone — and lasts until
  the next one starts. Before the first period, and for every
  partner without periods, the plan applies — unchanged.
- `SPECIAL` overrides up to three values: `percentBps`, `switchAtCustomer`,
  `windowMonths` (empty = the plan's). `STANDARD` is the plan as it stands.
  Currency, tiers, payout days, notice behaviour and month alignment are always
  the plan's.
- **A customer keeps the terms of the period in which it first paid**, for its
  whole window — later periods never change it. Its later payments earn percent
  from ITS switch instant, in ITS terms.
- `counter`: `CONTINUE` keeps counting earlier customers towards the threshold
  (a partner already in the percent phase stays there); `RESTART` counts the
  period's customers from zero (the partner first earns one-off commissions again).
  The customers since the last `RESTART` form a *segment*; ordinals and switch
  instants are per segment (`evaluatePartner()`). Consequence, by design: the
  customers before a `RESTART` stay in their own count — if it had not reached its
  threshold, it no longer will (the dialog says so).
- `RESUME` (#4239, STANDARD periods only) is the campaign case: it carries on the
  count of the nearest STANDARD period before it (or the plan before the first
  period) and leaves out the customers of every period in between. Those customers
  keep their own count and special terms for their whole window; they never bring
  the standard count to its threshold, and the standard customers before the
  campaign switch with the resumed count. Example, plan threshold 10: customer A
  under the plan, B and C in a 25 %-from-customer-1 campaign, then a RESUME period —
  the next customer D is no. 2 (one-off commission), A keeps the plan's 24 months,
  B and C keep 25 % for 60 months. `CONTINUE` would make D no. 4 (B and C
  count, so the plan's threshold comes two customers earlier); `RESTART` would
  make D no. 1 and drop A from the count. Because RESUME also changes how customers
  BEFORE it are counted, it is the one period that can move an earned outcome:
  `addPartnerTerms()` evaluates the partner with and without it
  (`changedPaymentIds()`, src/lib/affiliatePartnerTermsRule.ts) and refuses it with
  `changes_past` if any existing payment's outcome would differ — typically when
  the campaign customers had already brought a standard customer to its threshold.
  Set the campaign up with its end and RESUME from the start (the import's
  `after_counter = RESUME`) and the question never arises.
- A threshold into a 0 % phase switches nothing: the engine reads a merged
  `switchAtCustomer` only with a rate above 0, and the writer refuses a period that
  would merge into that pair (a special threshold on a tier-only plan).
- **Past commissions cannot change**: a period may not start on or before the
  partner's latest payment (`checkNewPeriod()`), and may be removed only while no
  payment falls on or after its start (`canRemovePeriod()`). So adding or removing
  one re-evaluates nothing. Before the first payment a period may start in the past —
  the workbook import sets a partner's history terms up that way (#4076).
- The rule is pure (`src/lib/affiliateCommissionRule.ts` for what a period
  changes, `src/lib/affiliatePartnerTermsRule.ts` for the write-time gate); the
  only reader-and-writer of the table is `src/lib/affiliatePartnerTerms.ts`, under
  the partner's row lock. Every add/remove leaves an AuditLog row
  (`affiliate.partner_terms.add|remove`).
- The portal shows the terms in effect today and, when the partner has periods,
  the list with which terms each period's customers keep; the funnel's
  "N / target" counts towards the terms a new customer gets now. The window
  notice reads each customer's own terms. `evaluatePartner()` takes `now` to pick
  the period in effect (a period may be dated ahead). Known limits: a programme
  whose plan has no percent phase shows no windows in the portal even if a special
  period has one; and a payment back-dated before a customer's first payment moves
  that customer to the period of the new date — the same re-ordering a back-dated
  entry always caused; PAID/APPROVED rows never change, only PENDING ones and drift.

## The writer and the reconciliation

`src/lib/affiliatePaymentWriter.ts` is the only code that creates a payment, or
creates, changes the amount of, or removes a commission (`recordAffiliatePayment`,
and `resyncPartnerCommissions` after a plan or termination change). **The one
exception is the workbook import** (`src/lib/affiliateDataImport.ts`, "Unified data
import"): it writes a previous system's payments and commissions up to the cut-off
day, as recorded (source `IMPORT`, kind `IMPORTED`), and the
writer never touches them afterwards. After a termination takes effect a partner
brings no new customer (`partner_terminated`); its known customers keep paying in. It locks the
partner row first (`SELECT … FOR UPDATE`), reads the customer again under the lock,
runs the engine over the partner's whole history, and lets the pure
`src/lib/affiliateCommissionSync.ts` decide the changes. Status changes (approve,
reject, pay) must take the same partner lock, so they never interleave with a
reconciliation.

- A commission that is `PENDING` **and** of the current plan version is a
  projection: it is created, updated or removed to match the engine.
- Everything else is **frozen**: `APPROVED`, `PAID`, `REJECTED`, and a `PENDING`
  row of an older plan version (so a plan change applies to what comes after it).
  A frozen row is never changed; when the engine disagrees, the writer returns the
  difference as **drift** for the admin to look at. There is no correction action
  in this release: a rejection is final (the screen confirms it with the count and
  the sum first), and an APPROVED row goes back to PENDING only by un-approving.
- A PENDING row of an older plan version whose payment was recorded AFTER the
  current plan took effect (a payment that raced a plan change) is live too: the
  next reconciliation recomputes it under the current plan.
- **A plan change is not retroactive.** `AffiliateProgramSettings.planEffectiveAt`
  stamps when the current version took effect. A payment *recorded* before it never
  gets a commission created by the new plan (what it would give is drift); a
  payment recorded after it is judged by the new plan, whatever its `receivedAt`.
- A payment must be in the plan's currency (`currency_mismatch` otherwise), so a
  mistyped currency never shifts a customer's first payment.
- A `SUSPENDED` partner gets no new payments; a terminated one is judged by
  `noticeEffectiveAt` and the plan's `afterNotice`.
- External references are stored trimmed and compared **case-insensitively** (the
  database collation): `INV-1` and `inv-1` are the same payment. Revisit before an
  API import whose ids differ only by case.
- Every guarded write must hit exactly the rows it planned, or the transaction is
  undone (`conflict`). Waiting too long for the lock, or a deadlock, answers `busy`
  (retry). Amounts are capped at the signed 32-bit column (`MAX_AMOUNT_MINOR`).

The engine is pure and dependency-free (`src/lib/affiliateCommissionRule.ts`) and
unit-tested with synthetic plans.

### One invoice, several payments (#4238)

An invoice can be paid in parts. The billing side sends the invoice number and the
**total paid on it so far**; when that total has grown, the difference to what is
recorded is written as one more payment. The rule is `invoiceDifference()`, pure in
`src/lib/affiliateInvoiceTotalRule.ts`; the previews ask it, and the writer asks it
again under the partner lock (`recordAffiliatePayment({ invoiceTotal: true })`).
All three entry paths set the flag: the [unified data import](#unified-data-import-4080),
the [monthly invoice import](#monthly-invoice-import-3846) and `payment_received`
with an `invoice_no` and an `amount_minor`. A payment typed by hand does not: its
reference names one payment, once.

- **The difference is an ordinary later payment.** In the percent phase it earns the
  percent of the difference; before it, nothing, and the customer order does not
  move. It carries no transaction count or list price — the invoice's first
  payment already chose the one-off commission by them.
- **Its day** is the day given with the new total, but never before the payments of
  that invoice recorded so far (a file that only knows the invoice date repeats
  the first one's).
- **Its reference** is `<invoice>#2`, `#3`, …; `invoiceRef` holds the invoice number,
  and the payments and commissions screens show it.
- **The same total** writes nothing, so a delivery can be repeated. **A smaller
  total** is never a negative payment: the imports record a [refund](#refunds-3475),
  except for a payment typed by hand (`total_decreased`, a person decides); the
  payment event refuses it (`invoice_total_decreased`), it has `payment_refunded`.
- An invoice typed by hand as a **transaction count** is stored at its list price,
  which is not a paid total: a later delivery leaves it alone. So does one that
  names another customer.
- The hand-entered month (`month_recorded`) still wins: a difference dated in a month
  the admin already typed for that customer is skipped, because the rest may have
  been entered by hand under another reference.

### Refunds (#3475)

When a customer gets money back, the commission goes back with it by the same share —
one-off and percent commissions alike: 40 of 100 € refunded takes 40 % of that
payment's commission. The rule is pure in `src/lib/affiliateRefundRule.ts`; the one
writer is `recordAffiliateRefund()` (`src/lib/affiliateRefundWriter.ts`), under the
partner lock, one `AffiliateRefund` row and one `affiliate.refund.record` audit row
per refund.

| The commission is | What happens (`effect`) |
|---|---|
| PENDING or APPROVED | `REDUCED`: it goes down by the share; `grossAmountMinor` keeps what it was. Nothing of the payment left → REJECTED. |
| PAID | `CLAWBACK`: that row stays frozen. An `AffiliateClawback` says what the partner owes. |
| none, or REJECTED | `REDUCED` with nothing to take; it counts if the payment earns a commission later. |
| any, with "leave the commission with the partner" | `KEPT`: only the refund is recorded. The reason is required and audited. |

- **Shares use the running total** of the refunds, so ten small refunds take exactly
  what one big one takes. A payment is never refunded beyond its amount
  (`refund_exceeds_payment`).
- **Written once:** the refund reference is unique per payment (`duplicate_refund`).
  Left empty on the screen it is `<payment reference>#R-<day>`.
- **The reconciliation agrees:** `planCommissionChanges({ refunded })` shrinks the
  engine's answer by the `REDUCED` refunds, so a later payment or plan change neither
  undoes a refund nor reports it as drift.
- **Only the refunded payment's commission changes.** The customer keeps its place in
  the order, its window and its status: a refund never moves another commission.
- **The debt is deducted from the next payouts.** `createPayout()` takes the open
  debt, oldest first, off the selected commissions (`AffiliatePayout.deductedMinor`,
  one `AffiliateClawbackSettlement` per debt). The transfer (`amountMinor`) is never
  below zero; what does not fit stays open. A payout that only settles debt has the
  amount 0 and sends no notice. The screens send the deduction they showed: when a
  refund arrives after the transfer was made, the payout is recorded as it was
  transferred and the new debt waits for the next one.
- **Every partner state** accepts a refund, suspended and terminated ones too.
- **Where:** "Record a refund" on a payment (`POST
  /api/admin/affiliate/payments/[id]/refunds`, `affiliate.write`); the dialog says what
  will happen before it is saved. The open debt shows on the programme overview, before
  a payout, and in the portal (home and Payouts, `src/lib/affiliateDebt.ts`), never with
  the admin's reason.
- **Asking for it back:** when no payout will come, "Debt from refunds" on the Payouts tab
  (`GET /api/admin/affiliate/debts`, `POST …/debts/[partnerId]`, `affiliate.write`) opens an
  `AffiliateRepaymentRequest`: amount, last day, where to transfer it. At most one is open
  per partner. The partner sees it in the portal, and it is mailed (category
  `affiliate-repayment`, `src/lib/affiliateRepaymentNotice.ts`): the admin reads that very
  mail before confirming. There is no bulk send and no reminder mail.
- **An ended partnership** opens the request by itself, 30 days ahead, for what its approved
  commissions do not cover (`requestFromEndedPartner()`): on termination, and on a later
  refund. This one mails nobody. A request past its day shows on the overview.
- **Settling:** a payout, a repayment (`AffiliateRepayment`: amount, day, bank reference;
  part of the debt is fine) and "uncollectable" (`WRITE_OFF`, reason in the audit row) all
  go through `settleDebts()` (`src/lib/affiliateDebtLedger.ts`), oldest debt first, and the
  open request follows. A debt row is never deleted.
- **Refunds that name an invoice** go through `recordInvoiceRefund()`, which finds the
  payments of that invoice (one or several, #4238), splits the refund by what each has
  left (`allocateRefund()`) and calls the one writer for each, in one transaction:

  | Way in | Read as a refund |
  |---|---|
  | Account event `payment_refunded` | `refund.id` names it; no amount = all that is left ([account-events.md](integrations/account-events.md#refunds-3475)) |
  | Monthly invoice file | a negative amount with the invoice's own number, dated that day; a smaller total than recorded |
  | Data workbook | `REFUNDED` = all that is left; a smaller `paid_amount`; dated the day of the import |

  Sent twice it is written once. A payment typed by hand is not reduced by a smaller
  total: that may correct a typo, so the row is skipped and a person decides.
- **Invoices:** after a refund, an import that repeats what was paid, or what is left of
  it, adds nothing (`invoiceDifference()`).

### Commission base (#3551/#3552)

**Two bases, decided by the programme owner on 2026-11-17 (#3842)** — this
replaces the earlier single rule "always the undiscounted list price" (#3551):

- **The one-off (tier) commission** of a customer's first payment is chosen by the
  **list price of that month's transactions**, gross (VAT included): the
  price list (shape (c) below) turns the count into an
  amount (`listAmountMinor`). A month at or below the free limit is not a payment
  and does not make a paying customer. In a partial month (a free period ending
  mid-month) the free and the paid transactions are added up.
- **Every percent commission** earns on what the customer **actually paid**, gross
  — `amountMinor`, from the paid invoice ([Monthly invoice
  import](#monthly-invoice-import-3846)) or a typed entry. A discount on the
  invoice therefore lowers the percent, never the one-off commission.

A payment without a list price (a bare amount, the earlier shapes below) uses
`amountMinor` for both. The engine reads `listAmountMinor ?? amountMinor` for the
tier and `amountMinor` for the percent (#3845).

A payment may arrive in two shapes, and the writer accepts both:

- **(a) breakdown** — `transactionCount` × `unitPriceMinor` (the undiscounted gross
  price per transaction). The base is their product, and both are stored on the
  payment so the partner can see where the amount came from.
- **(b) base** — `amountMinor`, already computed by the sender. The breakdown
  columns stay null.

Both together are accepted only when they agree. `resolvePaymentBase()`
(`src/lib/affiliatePaymentBaseRule.ts`, pure, unit-tested) is the ONE place that
decides; `recordAffiliatePayment()` calls it before the shape checks, and no
caller multiplies. Refusals come back as `invalid_input` with one issue:
`amount_required` (neither shape), `incomplete_breakdown` (only one of the two),
`transaction_count` (not a whole number ≥ 1), `unit_price` (not whole minor units
≥ 0), `amount_range` (a product of zero, or past `MAX_AMOUNT_MINOR`) and
`amount_mismatch` (both shapes, different amounts). The engine keeps reading
`amountMinor` only, so existing payments and their commissions do not change.
Every entry path takes both shapes (#3553) and leaves the decision to the rule:

- **Admin form** (`/admin/affiliates/payments`): since #3844 "Number of
  transactions" (priced by the price list, shown live) or "Base amount"; the
  earlier "Transactions × price" fields are gone from the form (the API still
  takes them). A refusal names its issue.
- **Admin API** (`POST /api/admin/affiliate/payments`): `amountMinor`,
  `transactionCount` + `unitPriceMinor`, or all three; a refusal is
  `400 { code: 'invalid_input', issues: [<issue>] }`. A client sending only
  `amountMinor` is unchanged.
- **Account event** `payment_received`: `amount_minor` and/or `transaction_count` +
  `unit_price_minor` ([account-events.md](integrations/account-events.md#customer-payments-3355)).
- **Workbook import**: `paid_amount` and optionally `transaction_count`
  (see [Unified data import](#unified-data-import-4080)) and, for a partial month,
  `free_transaction_count` (#4738): the month's free transactions. The list price —
  and so the one-off band — is priced from paid + free together; `paid_amount` stays
  the percent base. The payment stores the total in `transactionCount` and the free
  part in `freeTransactionCount`, shown as "… of them free" under the base.

**Shown** (#3554): a payment with a breakdown carries it under the base as a
small line — `340 transactions × €0.15` — in the admin's payment list and on the
partner portal's commissions page (the partner's own customers only, through the
existing scope; no personal data beyond the customer reference). A payment
without one shows the amount alone.

**(c) a count alone, priced by the price list** (#3843/#3844). The programme's
transaction price list (`AffiliateProgramSettings.priceList`, set on the settings
page; the rule is `src/lib/affiliatePriceListRule.ts`) turns a month's count into
its gross list price: free up to a limit, a base fee covering the first
transactions, per-transaction steps (fractions of a cent allowed), VAT on top —
summed exactly and rounded to the cent once. A customer marked reverse charge
(`AffiliateCustomer.reverseCharge`) gets VAT only when the list's
`reverseChargeAddsVat` says so. A `transactionCount` with neither a unit price nor
an amount takes this shape (`wantsListPrice()` / `priceByList()` in the base rule;
the writer reads the list and the customer's flag). It is stored with the count
and a null unit price — shown as `20 transactions · price list` — and refused as
`no_price_list` without a list or `free_month` within the free limit. The price
list prices an entry when it is made: changing it never reprices a stored payment.

The **admin form** now offers "Number of transactions" (the default once a price
list exists, with the list price shown live) or "Base amount"; without a price
list only the amount can be entered. A **reference left empty** becomes
`<customer number>-YYYY-MM` (`defaultPaymentRef()`), the month of the received
day, so a second entry for the same customer and month is caught as a duplicate;
the API answers with the reference it used.

### The partner contract and the two bases (#3847)

The contract text is organisation data (`AffiliateProgramSettings.contract`,
edited on the settings page) — it is never written in this repository. A
contract that defines the commission base as the amounts **actually paid** only
matches the percent half of the rule above. When the two bases are adopted, the
admin updates the text so that it says both:

- the one-off commission of a customer's first paying month is measured on the
  **list price of that month's transactions** (gross, VAT included, on the
  published price list, regardless of any discount);
- the percent commission is measured on the amounts the customer **actually
  paid** (gross), for the agreed number of months from its first paying month.

Saving the text bumps `contractVersion`, so every partner accepts the new version
before the portal opens again ([The partner's account](#the-partners-account)).

### Re-evaluation after a plan change (#3170)

A plan save returns as soon as the plan is committed, whatever the number of
partners. In the same transaction it writes `AffiliateProgramSettings.planResync`
(QUEUED, for the new version), and after the commit it enqueues the job
`affiliate.planResync` (keyed on the organisation and the version, 5 attempts).
The job (`src/lib/affiliatePlanResync.ts`; the state rules are pure in
`affiliatePlanResyncRule.ts`) walks the partners in id order, 100 at a time, each
through `resyncPartnerCommissions()`. The writer is still the only code that
touches a commission.

- **Checkpoint.** After every batch the state stores the last partner done
  (`cursor`), the counts (`total`, `done`, `failed`, `drift`), and the partners whose
  lock was busy (`retry`, at most 500; past that, `overflow` makes the next attempt
  walk everyone again). A rerun after a crash, a timeout or a redeploy resumes after
  the cursor.
- **Retries.** Partners still outstanding at the end of a pass mean the attempt
  throws, and the worker backs off. The next attempt judges exactly the retry list.
  On the last attempt the state ends INCOMPLETE: those partners are re-evaluated by
  their next payment write, as the writer always does.
- **Newer plan wins.** Every state write is guarded on the plan version. A job for an
  older version stops at its first write after a newer plan is saved.
- **At-least-once.** A second run over a partner changes nothing and reports the
  same drift.
- **Visible to the admin.** The settings API returns `planResync`, and the plan card
  follows it every 3 s while it is QUEUED, RUNNING or RETRYING. It shows the
  progress, then the result: re-evaluated, still failing, and the drift.

## Data model

All models carry `orgId` and are registered in `TENANT_MODELS`.

- **AffiliatePartner** — `userId` (1:1, null until the invitation is accepted),
  `code`, `displayName`, `contactEmail`, `status` (ACTIVE / SUSPENDED / TERMINATED),
  `noticeEffectiveAt`, sealed payout details (IBAN, holder).
- **AffiliateCustomer** — `partnerId`, `externalRef` (unique per org; shown to the
  partner, so a customer number — never a name or an address). Ordinals are not
  stored: the engine derives them from the payments every time.
  `partnerLabel` (#3352, nullable, ≤ 80) is what the partner sees next to that
  reference: a trade name the admin writes (`PATCH /api/admin/affiliate/customers/[id]`,
  `affiliate.write`, from the Payments screen; audited as `affiliate.customer.label`
  without the text). It is never filled automatically, and `externalRef` stays the
  matching key — account events and API payments find a customer by the reference,
  so a readable name never goes there. The form's hint asks for a trade name, not
  a person's name. The rule is `src/lib/affiliateCustomerLabelRule.ts`, the one
  writer `src/lib/affiliateCustomerLabel.ts`.
  `sourceName` (#4079, nullable, ≤ 160) is the company name the upstream source
  system sends (`contact.company_name` of an account event — never the contact
  person's name), refreshed by every event that carries one, the kept-first ones
  included. What every screen and the window-notice mail show next to the
  reference is `customerLabel()` (`src/lib/affiliateCustomerNameRule.ts`): the
  admin's `partnerLabel` if set, else `sourceName`. The label dialog edits
  `partnerLabel` only; emptying it brings the source's name back. The admin's
  payment search matches both.
  `createdAt` is the registration (the linking event's time); `endedAt` is the
  account's cancellation, null while live (#3542, [Customer status](#customer-status-3542)).
- **AffiliatePayment** — `amountMinor` (the [commission base](#commission-base-35513552)),
  `transactionCount` + `unitPriceMinor` (the breakdown when it arrived as one, both
  or neither), `listAmountMinor` (the month's list price, #3845 — the tier is chosen by it),
  `currency`, `receivedAt` (never in the future), `source` (MANUAL / API / IMPORT / INVOICE), `externalPaymentRef` (**required,
  unique per organisation**, so a double entry is caught even under a mistyped customer),
  `invoiceRef` (#4238, null on almost every row: the invoice a later payment belongs to).
- **AffiliateCommission** — one per payment at most: `kind` (TIER / PERCENT, or
  IMPORTED for a migrated one),
  `amountMinor`, `accruedAt`, `dueAt`, `windowEndsAt`, `planVersion`, `status`
  (PENDING / APPROVED / PAID / REJECTED), `payoutId`.
- **AffiliateRefund**, **AffiliateClawback**, **AffiliateClawbackSettlement** — money a
  customer got back, what the partner owes for it, and what settled that debt
  ([Refunds](#refunds-3475)). Refunds are never changed or deleted; a clawback's
  `amountMinor` is fixed and `openMinor` goes down.
- **AffiliatePayout** — a batch that marks commissions PAID; all-or-nothing; its
  day is never before a commission it pays accrued (`payout_before_accrual`).
- **AffiliateProgramSettings** — one per organisation: the commission plan (JSON,
  validated by `parseCommissionPlan`) and its `planVersion`, the referral base URL
  (`referralUrl`), landing copy, contract text and `contractVersion`. Without a
  valid plan the writer refuses payments. `freeMonths` / `passiveAfterDays` (defaults 2
  and 45) are the customer-status thresholds — not part of the plan.
- **InvitationToken.partnerId** — the partner an AFFILIATE invitation links to.
- **AffiliateContractAcceptance** — one row per partner and contract version.
- **AffiliateClickDaily** — one row per partner and UTC day: `clicks` and `uniqueClicks`
  (`@@unique([partnerId, day])`). Counters only ([Link clicks](#link-clicks-3541)).

## Admin screens

`/admin/affiliates` has one sidebar entry and its own tabs, in two groups (#3538)
so the two money flows are not mistaken for each other: **Customers** (the customer
list, and the customer payments — what customers pay the product) and **Partners**
(partners, applications, funnel, commissions, and the partner payouts — what the
partners earn and are paid). Overview, Import and Settings stand alone;
Settings has its own tabs (`?tab=`). A group
opens its first screen; the open group shows its screens in a second row, the group
carries `aria-current="true"` and the screen `aria-current="page"`. The URLs did not
change. The applications badge sits on the open sub-tab, or on the Partners group
while it is closed — never twice.

**Filters and sort** (#3539): commissions, customer payments, partner payouts and
partners share one filter bar and sortable column headers
(`src/components/affiliate/AffiliateListControls.tsx`). The lists are paged, so
both happen on the **server**: every route reads its query through
`parseListQuery()` in `src/lib/affiliateListQueryRule.ts` (pure, unit-tested in
`scripts/test/affiliate-list-query-rule.test.mjs`) — the same allowlist pattern as
the funnel. A `sort`, `dir`, `status`, `kind`, day or partner id outside the
allowlist is a **400** (`invalid_query` + the field), never passed on; an order is
built from a constant table and always ends with the row id, so a request string
never reaches Prisma as a field name and equal rows keep their place across pages.
Every query carries the session's `orgId`, so another organisation's `partnerId`
simply matches nothing. The URL is the state — the screen parses it with the same
function (dropping only a value the server would refuse) and writes every change
back, so a link opens the same view; any change but the page goes back to page 1.

| List | Filters | Sort (default first) |
|------|---------|----------------------|
| Commissions | partner, status, type (TIER/PERCENT/IMPORTED), due days | due ↑, amount, partner |
| Customer payments | partner, `q` (customer number, label or payment reference), received days | received ↓, amount |
| Partner payouts | partner, `q` (transfer reference), paid days | paid ↓, amount |
| Partners | status, `q` (name, code or contact e-mail), `account` (`linked` / `invited` / `none`), `payout` (`set` / `none`) | added ↓, name, e-mail, status, customers, open commission, pending, approved, paid |

Days are `from`/`to` calendar days, **both inclusive** (`listDateRange()`: a
half-open UTC interval). The commission totals per status follow every filter but
the status itself, so the chips count the filtered list. A changed filter, sort or
page reloads the commission list and clears its selection, so a bulk action never
acts on rows that are no longer shown. The partner list is not paged, so its sort
(on sums such as the open commission, pending + approved) runs after the SQL sums,
over every matching partner. The payout history got its pager here too.

**The partners table (#4020/#4016).** The partner list is a table: each column
sorts from its header, the status, account and payout-account columns filter from
theirs (`filterPartnerRows()`, after the sums — the list is not paged), and a row's
actions sit at its right end, pinned while the columns scroll: the invitation is a
visible button, suspend / reactivate / show IBAN / terminate are behind "…", and a
termination asks its date in a dialog. "Invite a partner" is the toolbar's primary
button and opens a dialog with the address-only invitation; the code form stays
under Advanced inside it. The header menus sit on the viewport (`position: fixed`)
so the table's scroll box cannot clip them.

- **CSV export (#4363, `src/lib/affiliateAdminExport.ts`)** — commissions, customer
  payments and partner payouts as `/api/admin/export/affiliate-commissions` /
  `affiliate-payments` / `affiliate-payouts`, with the list's own query parameters:
  the whole filtered list, not one page (cut at 10 000 rows, `X-Export-Truncated`).
  Gates: `audit.export`, the `REPORT_EXPORT` entitlement, `affiliate.read` and the
  `affiliate` capability. The format is the partner export's
  (`affiliateExportRule.ts`); no file carries an IBAN.
- **Customer list** (`/admin/affiliates/customers`, `/api/admin/affiliate/customers`,
  `src/lib/affiliateCustomerList.ts`, #3538) — one row per referred customer, newest
  first, paged: its partner, first and last payment day, number of payments, the end
  of its commission window and the commission it earned (everything but REJECTED).
  The window is the engine's, through `customerWindowsByPartner()`
  (`src/lib/affiliateCustomerWindows.ts`) — the reading the partner portal shares, so
  admin and partner see the same date; the column is hidden when the plan has no
  percent phase. `affiliate.read` (OBSERVER included). `?partnerId=` of
  another organisation answers 404. Five queries per page whatever its size.
  The partner filter and the search (`q`: reference, label, source name) are
  `CUSTOMER_LIST` in `affiliateListQueryRule.ts`, kept in the URL like the other lists.
  **Delete or archive (#4013, `src/lib/affiliateCustomerRemoval.ts`):** a customer
  with no payment and no commission is deleted (`DELETE
  /api/admin/affiliate/customers/[id]`, under the customer's row lock with the
  count, so a payment recorded meanwhile wins; 409 `has_payments` otherwise). One
  with money on it is only archived (`PATCH … { archived: true|false }`,
  `AffiliateCustomer.archivedAt`): off the list — `?archived=1` lists the archived
  ones, from where they are restored — with its payments, commissions, window and
  partner view unchanged; a later payment still lands on it. Both `affiliate.write`,
  confirmed in a dialog, audited (`affiliate.customer.delete|archive|unarchive`).

- **Overview** (`src/lib/affiliateOverview.ts`, `/api/admin/affiliate/overview`,
  #3173) — partners per state, referred customers, commission totals per status,
  payouts and the latest one, with shortcuts to the commissions waiting for approval
  (`/admin/affiliates/commissions?status=PENDING`) and to the approved ones to pay.
  The totals are the Commissions tab's own query and the latest payout is the Payouts
  tab's first row, so the screens cannot disagree. Six aggregate queries whatever the
  programme's size (an e2e counts them at 1 and 25 partners). While the plan, the
  contract or the first partner is missing it shows those setup steps.
  `affiliate.read` (OBSERVER included).
- **Funnel** (`/admin/affiliates/funnel`, `/api/admin/affiliate/funnel`, #3544) — one
  row per partner: clicks, unique clicks, registrations, paying, active, passive,
  the two conversion rates and the customers left to the plan's switch, with warning
  badges; a period selector and sortable columns, all three in the URL. The overview
  shows the org total of the same funnel over the whole programme. See
  [Admin funnel board](#admin-funnel-board-3544). `affiliate.read` (OBSERVER included).
- **Settings** — the plan and the contract (above), the referral base URL, and the
  **public programme page's content** (#3359): `AffiliateProgramSettings.landing`,
  written only by `saveLanding()` through `PUT /api/admin/affiliate/settings/landing`.
  The rule is pure in `src/lib/affiliateLandingRule.ts`: copy per locale (EN/TR/DE,
  plain text, bounded; up to 6 steps and 6 closing points), plus a contact phone, a
  contact e-mail and the product's https sign-up URL, shared by every locale. Every
  field is optional and the page falls back field by field (visitor's locale →
  English → the rest), so a programme can launch in one language. Stored values are
  compared in a fixed key order, so an unchanged save writes nothing; a change is
  audited (`affiliate.landing.update`) with the names of the parts that changed,
  never a value (#3535). The wording — and the page's look, `theme` (§ The page's
  look) — is the organisation's data; the code carries only generic labels.
  The **customer-status thresholds** (#3542) sit on the same tab: `freeMonths` and
  `passiveAfterDays`, written only by `saveCustomerStatusSettings()` through
  `PUT /api/admin/affiliate/settings/customer-status` (`affiliate.write`), whole
  numbers in 0…36 and 1…730. They are not part of the commission plan: a change
  never bumps `planVersion` and re-evaluates nothing. Audited
  (`affiliate.customer_status.update`) with the old and new values.
- **Partners** (`src/lib/affiliatePartners.ts`, `/api/admin/affiliate/partners`) —
  the list with customer counts and PENDING / APPROVED / PAID totals summed in SQL,
  a new partner (referral code: letters, digits, `.`, `@`, `-`, `_` — `src/lib/affiliateCodeRule.ts`, #3550 — unique per organisation
  case-insensitively, permanent), and the state changes. Suspend / reactivate /
  terminate go through `changePartnerState()` in the payment writer: under the
  partner lock, re-evaluating the partner's commissions, audited
  (`affiliate.partner.state`). ACTIVE ↔ SUSPENDED freely; a termination needs its
  effective date (a calendar day, UTC midnight). **TERMINATED is final** (decided):
  no change leaves it, because clearing the date would pay the termination
  period's payments retroactively — a partner who returns gets a new record and
  code. Every calendar day the API takes (payment, payout, termination) goes
  through `parseCalendarDay()`, which refuses an impossible day (31 February)
  instead of rolling it into the next month. The full IBAN is revealed to an
  `affiliate.write` admin only, and every reveal is audited
  (`affiliate.payout_details.read`).
- **Customer payments** (`/api/admin/affiliate/payments`, list in `src/lib/affiliatePayments.ts`) —
  a manual entry goes straight to `recordAffiliatePayment()`; the currency is the
  plan's, the amount is typed as people write it (`19,99`) and sent as minor
  units, the received date is a calendar day (UTC midnight, up to +14 h ahead of
  UTC is still "today"). A new customer number needs its partner; a known one
  keeps its own. The list is newest first, paged, with the commission each
  payment got.
- **Commissions** (`/api/admin/affiliate/commissions`, list in
  `src/lib/affiliateCommissions.ts`) — by status, oldest due first, totals per
  status in SQL. `transitionCommissions()` (payment writer) approves
  (PENDING → APPROVED), rejects (PENDING → REJECTED) or un-approves
  (APPROVED → PENDING), at most 200 at a time, each partner's rows under that
  partner's lock by a guarded update on the expected status; anything else — a
  PAID row above all, another organisation's id — comes back as `skipped`. Each
  partner is its own transaction: one that fails (its lock busy) is reported in
  `failedPartners` and does not undo the others. One
  audit row per partner (`affiliate.commission.approve|reject|unapprove`).
  Every move is confirmed with its row count and sum; a rejection says it is
  final. `driftReport()` lists the frozen rows the current plan would calculate
  differently — read only, nothing written, the whole programme in three queries,
  and run only when the admin asks for it ("Check for differences").
- **Partner payouts** (`/api/admin/affiliate/payouts`, list in `src/lib/affiliatePayouts.ts`) —
  recorded after the manual bank transfer. The screen lists a partner's approved
  commissions unpaged (`/payouts/candidates`, up to the 200 a payout can take) and
  says when there are more, so the sum shown is always the rows selected. `createPayout()` (payment writer)
  takes ONE partner's selected commissions under its lock: all APPROVED, all that
  partner's, one currency — or nothing is written (`payout_mismatch`). The payout
  row carries their sum (minus the partner's open debt from [refunds](#refunds-3475)), the transfer day (a calendar day, not in the future) and
  an optional bank reference; the commissions become PAID with `payoutId` and
  `paidAt`, and stay frozen for good. Audited (`affiliate.payout.create`).
  **A partner without payout details can be paid** (#3351): a payout is a
  record, not a payment order — the transfer happens outside the CRM and may
  already have gone another way, so refusing it would make the CRM disagree with
  the bank and leave the commissions "unpaid". The screen asks first ("No payout
  details — record anyway?"); the server does not refuse. If the CRM ever
  triggers the transfer itself, this turns into a server-side refusal.

## The public programme page

`/partner` (#3360) is the first page someone who wants to become a partner sees:
signed out, on the marketing host. The organisation is the one an operator mapped
the host to (`resolvePublicInquiryTarget`, `src/lib/publicHostOrg.ts` — the same
resolver and trust note as the public company-inquiry form: the page only shows
what that org chose to publish). It exists only for a MARKETING org with the
`affiliate` capability, a valid plan and some copy; anything less is a 404, which
is also why it is not in `PUBLIC_ROUTES`.

Order: hero (apply · partner portal · the product's sign-up page), introduction,
commission table, steps, a call button, the closing call to action (apply ·
e-mail) and the legal footer. The words are the org's
landing copy (above), with generic dictionary fallbacks (`affiliateLanding`).
The table is **built from the plan on every render** (`commissionTableRows()`),
never typed, so the page cannot promise what the engine does not pay; the
percent phase is one sentence that says what the engine does — from the first
payment of customer no. N on, every customer's payment earns the rate, each
within its own window. Without a theme of its own (below), colours and mark
follow the host's brand.
`src/lib/affiliatePublicPage.ts` loads it; `e2e/affiliate-public-page.spec.ts`
pins it.

### The page's look (#3535)

An organisation can make `/partner` and `/partner/apply` look like its own site.
The look is **data**, like the copy — `landing.theme` in the same JSON column,
edited under *Look of the page* on `/admin/affiliates/settings` next to a live
preview, saved by the same `PUT …/settings/landing` through `saveLanding()` — and
never code: no organisation's colour, font, logo or picture is in this
repository. `theme: null` (the default) is the page exactly as above.

What a theme may hold is deliberately narrow (`parseTheme()` in
`src/lib/affiliateLandingRule.ts`, unit-tested):

- **Six colours**, `#rrggbb` only (`primary`, `secondary`, `heading`, `text`,
  `background`, `surface`) — no names, functions, variables or anything else a
  stylesheet would read. **Contrast is judged on save (WCAG AA)**, and only for
  pairs the page renders: body text 4.5:1 on the page and on the cards; headings
  3:1 (they are large text); the hero's and a `band` call to action's gradient
  must carry *some* text colour (3:1 for the hero's large text, 4.5:1 for the
  band's body text). Text on a fill is never chosen by hand: `onFill()` picks
  white, else black. Themed buttons are rendered as large text (19px bold), so
  a brand's saturated button colour can keep its white label at 3:1. Small
  accents fall back to the heading colour where the primary is too light
  (`themePalette()`: `accentText`, `accentLarge`). A refusal is
  `theme.colors.<key>` `contrast`, on the colour to change.
- **Two fonts** from `FONT_KEYS`, self-hosted by `next/font`
  (`src/lib/partnerThemeFonts.ts`): fetched at build time, served from
  `/_next/static`, so the visitor's browser never calls a font CDN (CSP
  `font-src 'self'`). Adding a font is a line in both files.
- **Named variants** (`THEME_OPTIONS`): hero alignment and height, the scrim over
  a hero picture/video (`brand` tint, `dark`, `none` — with no scrim the text
  carries a shadow; a picture cannot be measured, the preview shows the result),
  centred logo, corners, card style, a band in the heading colour behind the
  steps, a `band` or `plain` closing call, and the entrance effect.
- **Media by id, never by address.** The logo (image), the hero and the
  showcase beside the closing call (image or video) are rows of
  `AffiliateLandingAsset` (tenant model), uploaded by
  `POST /api/admin/affiliate/settings/landing/assets` (`affiliate.write`):
  PNG/JPEG/WebP ≤ 5 MB or MP4/WebM ≤ 15 MB, bytes checked against the declared
  type (`contentMatchesType`, #888; no SVG — it can carry script; at most 30 per
  org). The theme stores the id; the save checks each one is this org's and of a
  kind the slot takes (`theme.media.<slot>` `invalid`). They are served by
  `GET /api/public/partner-media/<id>` — public, because the page is and because
  the editor previews an upload before the save; `nosniff`, a sandboxing CSP,
  `immutable`, and single byte ranges (Safari plays no video without them).
  Uploads no saved theme points at are swept by the next save after 24 hours.
- **Motion.** The entrance effect (`fade`, `rise`, `zoom`;
  `src/components/partnerTheme/Reveal.tsx` + `.pt-reveal` in `globals.css`) is
  armed only after hydration and only without `prefers-reduced-motion: reduce`;
  the server renders every section visible. A video plays muted, looped and
  inline, never under reduced motion, and always has a pause button (WCAG
  2.2.2; `ThemeVideo.tsx`).

Rendering: `src/app/partner/ThemedPartnerPage.tsx` — the same sections, words,
doors and test ids as the standard page — and the editor's
`ThemePreview.tsx` both draw through `themeLook()`
(`src/lib/partnerThemeLook.ts`). Every colour is an inline style, never a
Tailwind colour class, so the flat dark-mode overrides cannot repaint part of a
palette that was checked as one set: **a themed page looks the same in dark
mode** (`color-scheme: light`). The application form keeps its fields in the
app's own dark mode, so there the theme's page colours apply in light mode
only; its logo sits on the theme's gradient, where a logo made for the hero
stays visible.

**Not the org's WHITE_LABEL branding.** `brandColor` and the brand mark need
the ENTERPRISE WHITE_LABEL feature, which only a super admin can switch on; the
partner page is the programme's own marketing page, edited by the programme's
admin with its copy, so its look does not depend on that feature. Without a
logo in the theme the host's brand mark is still shown.

The audit row of a landing save (`affiliate.landing.update`) names the parts
that changed and never a value: `{ changed: ['copy.de', 'phone', 'imprintUrl',
'stats', 'theme.colors', 'theme.media', …] }` (`changedLandingFields()`); an unchanged
save writes nothing. `e2e/affiliate-landing-theme.spec.ts` pins uploads,
refusals, the drawn page and reduced motion.

### The legal footer and the public partner terms (#3363)

The page, the form and the terms page share one footer (`src/app/partner/PartnerFooter.tsx`).
Its Imprint / Privacy / Terms links are the **organisation's own pages** when it set them
(`landing.imprintUrl` / `privacyUrl` / `termsUrl`, https only, in the admin's landing
settings) and this host's own `/imprint`, `/privacy`, `/terms` otherwise
(`legalLinks()`). The texts stay where the organisation publishes them: we link, we do
not host them (hosting a versioned AGB would be its own task). The form's privacy link
follows the same rule.

`/partner/terms` shows the **partner contract** — the same text a partner accepts in the
portal (`AffiliateProgramSettings.contract`), in its current version, read-only and
signed out; it is a 404 where the host serves no programme or the programme has no
contract, and the footer links it only when there is one. With a contract, the
application form asks the applicant to accept it: the body carries the version the form
was rendered with, the route accepts only the **current** one (else `400` with field
`contract`, so a form opened before a new version was published asks again) and stores
it on `AffiliateApplication.contractVersion`.

### The figure cards (#3364)

Up to three cards under the introduction, configured in the same `landing`
value (`stats`, edited on `/admin/affiliates/settings`): **active partners**,
**customers referred** and **partner satisfaction**. Each is `live`, `manual`
(a figure the admin types, ≤ 20 characters) or `hidden` (the default when absent).

- **Live means the overview's own numbers.** `liveStatCounts()`
  (`src/lib/affiliatePublicStats.ts`) reads `affiliateOverview()`: active
  partners and linked customers, so the page cannot disagree with the admin
  screen. Nothing counts them a second way.
- **Cached for an hour per organisation** (`makeTtlCache`,
  `src/lib/affiliatePublicStatsCache.ts`, unit-tested). The page is public, so a
  stream of visitors costs one overview read an hour. A failed read is cached as
  "no live card" for the same window. The page reads the counts only when a
  card asks for them.
- **Below `STAT_LIVE_MIN_PARTNERS` (10) active partners every live card is
  hidden.** Advertising "3 partners" says the opposite of what the card is for.
- **Satisfaction has no source in the product**, so it can be typed or hidden,
  never `live`; the route refuses `live` there (`stats.satisfaction.mode`
  `invalid`). The figure is the admin's own, and the editor says so.
- The rule (`statCards()`, `needsLiveStats()`, the parse) is pure in
  `src/lib/affiliateLandingRule.ts`, and the stats take part in
  `canonicalLanding()`, so an unchanged save is still "nothing changed".

### Partner links that land on this page (#3365)

When `/partner` is the programme's referral address, links already in
circulation (`…/partner?ref=<code>`) bring would-be **customers**, not would-be
partners. The page then redirects to the landing's `productSignupUrl` with
`ref=<code>` set — and nothing else from the request is carried (no open
redirect: the target is the settings value). A value that is not a partner code
(`REFERRAL_CODE_RE`, the same shape as `PARTNER_CODE_RE`, pinned by the unit
test) or a programme without a sign-up page shows the page instead. Whether the
code belongs to an active partner is deliberately not asked, so the redirect
reveals nothing; the link itself is judged when the account event arrives
(automatic attribution, #3354). Rule: `customerSignupRedirect()` in
`src/lib/affiliateLandingRule.ts`.

**Switching an existing programme to this page** (runbook):

1. Fill in the page's content, including the sign-up page
   (`/admin/affiliates/settings` → Public programme page), and open
   `https://<marketing host>/partner?ref=<a real code>` once: it must land on the
   sign-up page with the same code.
2. Make sure every partner code here is exactly the `ref` value of the old links
   (the workbook import keeps codes verbatim; codes match case-insensitively).
3. Set the referral address (same settings page) to
   `https://<marketing host>/partner`. From now on the portal hands out links to
   this page.
4. Outside this repository: have the previous programme page redirect
   (301, keeping the query string) to `https://<marketing host>/partner`, so links
   already shared keep working.
5. Afterwards, check that new accounts arrive with their `referral_code` and are
   linked to the right partner (#3354).

## Partner applications

The "become a partner" buttons of `/partner` open `/partner/apply` (#3361): a
public form, no password, no username — **nobody gets an account from it**. An
admin decides (#3362) and an approval goes through the ordinary partner
invitation, so the contract gate and every rule of the partner's account stay
exactly as they are.

- **Fields** (rule pure in `src/lib/affiliateApplicationRule.ts`, unit-tested):
  first and last name, e-mail (lower-cased), optional company and phone, "how did
  you hear about us?" (`AFFILIATE_HEARD_FROM`; `other` needs its text) and the
  privacy consent, required and checked on the server. The row stores when and
  which privacy text (`consentAt`, `consentTextVersion`), never an IP.
- **Where it lands:** `POST /api/partner/apply` is sessionless. The org is the one
  whose programme this host serves (`affiliateProgrammeForHost()`, the same rule
  as the page); without one the form is closed (503) before the body is read.
  `AffiliateApplication` is a tenant model and the writer
  (`src/lib/affiliateApplications.ts`) passes the org on every create and WHERE.
- **Anti-spam** as on the company-inquiry form: 3/hour per IP for a valid body
  (30/hour for anything), a honeypot, a minimum render-to-submit time, plus at
  most one PENDING application and three rows per address and org per day,
  checked and written under the organisation lock. Every accepted body answers
  the same 200 in the same time — the notice and the mail run after the response
  (`after()`) — so the sender never learns whether an address is known.
- **After the write:** the org's active admins who may read the programme
  (`affiliate.read`; a PROGRAM_ADMIN without a grant is not told) get an in-app
  notice (`affiliate_application.new`) and the applicant an acknowledgement in the
  form's language (`affiliate-application-received`, `inbound_requests` group,
  held for approval in the outbox like every acknowledgement of an application).
- **The decision** (#3362), on the **Applications** tab of `/admin/affiliates`
  (pending count as a badge): `src/lib/affiliateApplicationReview.ts` is the one
  writer. A decision moves `PENDING` → `APPROVED` | `REJECTED` once — a guarded
  `updateMany` on `status: 'PENDING'`, so a second click answers 409
  `already_decided`. **Approve** takes a referral code (the form suggests one
  from the name, `suggestPartnerCode()`), creates the partner in the same
  transaction under the organisation lock `createPartner()` and the workbook import
  share, through `createPartnerLocked()` — the same row and `affiliate.partner.create`
  audit line as a partner added by hand (a taken code is 409 `code_taken`; an
  address that is already a partner's contact is 409 `email_is_partner`, to be
  declined as a duplicate; both leave the application pending),
  then calls the ordinary `invitePartner()` — there is no second way to an
  account. If the invitation cannot be sent the approval stands and the admin is
  told why. **Decline** takes a code from `APPLICATION_REJECTION_CODES`; only the
  code is stored and only its sentence reaches the applicant
  (`affiliate-application-decision`, held under outbound approval like any
  decision mail to a contact); the admin's optional note lives in the audit row
  alone. `affiliate.read` lists, `affiliate.write` decides; another org's id is 404.
- **Auto-approval** (#4077): with `AffiliateProgramSettings.autoApprovePartners`
  on (Applications screen toggle, `PUT /api/admin/affiliate/settings/auto-approve`,
  `affiliate.write`, audited `affiliate.auto_approve.update`; off by default), an
  application is approved right after the form's response — in the `after()`
  follow-up, so the answer and its timing do not change — through the SAME
  `approveApplication()` with a random code (`randomPartnerCode()`, drawn again on
  `code_taken`) and actor `system` (`decidedById = 'system'`, audit
  `affiliate.application.auto_approve`). The invitation goes out in the form's
  language; the partner may pick its own code when it opens its account (#3961).
  The applicant then gets the invitation instead of the "we received it" mail;
  admins are notified as before. A refusal (`email_is_partner`, …) leaves the
  application pending for an admin. The list marks such rows "approved automatically".
- **Retention:** the `affiliateApplication` entry deletes rows after 180 days,
  whatever their state (`src/lib/retentionEntries.ts`,
  `docs/pii-access-lifecycle.md`).

## Security

- `AFFILIATE` is covered by the 2FA policy (`TWO_FACTOR_ROLES`) and the partner
  shell carries the same server-side 2FA gate as every role shell. That gate is a
  page redirect and does not protect an API (true of every role today), so the one
  write that redirects money — `PUT /api/affiliate/me/payout-details` — checks the
  policy itself and answers `403 two_factor_required` to an un-enrolled partner.
- **Step-up on every IBAN change** (#3734, `src/lib/stepUp.ts`): a signed-in
  session is not enough to redirect money. Every `PUT` carries `stepUp.code` (a
  TOTP or recovery code, when the account has 2FA) or `stepUp.password` (when it
  has not); which one is the account's own, never the caller's choice. The code
  goes through the sign-in doors' own `requireSecondFactor()` (`src/lib/auth.ts`)
  — no second TOTP implementation — and a wrong password is charged to the
  sign-in password counters (`login-fail:<email>` and the durable `password`
  lockout, 10 per 15 minutes), so the step-up cannot be used to guess around the
  sign-in limit. Refusals: 403 `step_up_required` (with the `method` to ask for),
  403 `step_up_invalid`, 429 `step_up_locked`, and 403 `step_up_unavailable` for an
  SSO-only account without 2FA (no password exists to ask; enrol 2FA first). The
  input is validated first, so a typo in the IBAN never costs an attempt. The
  first entry counts as a change too: it decides where money goes just the same.
  A successful change is still audited and announced (`payoutDetailsChanged`).
- While an admin impersonates a partner, the partner's own declarations and money
  writes are refused (400 `impersonating`): accepting the contract and changing
  payout details — the same rule as `/api/account`.
- A partner never falls through to the mentee portal: `AFFILIATE_NAV_LINKS` is the
  web and native-app menu, the shared shell (`RoleShell`: /messages, /todos, …)
  sends a partner home, and `/mentors` admits the mentoring roles only.
- SSO: a returning user's role sync never touches an AFFILIATE (like ADMIN). In an
  organisation that enforces SSO, an external partner without an IdP account needs
  a password exemption to sign in — a product decision per organisation.
- Payout details (`src/lib/affiliatePayoutDetails.ts`, the one writer and reader)
  are validated by the ISO 13616 IBAN check (`src/lib/payoutDetailsRule.ts`),
  sealed with `secretBox` under a purpose bound to the organisation and the
  partner (a sealed value copied to another partner's row does not open), frozen
  while the partner is SUSPENDED (a guarded write, so a concurrent suspension wins), and every change
  sends the `payoutDetailsChanged` security notice (essential `account_security`
  group: no preference silences it) to the partner. The partner's API answers the
  last four characters only.
- Every money or contract write leaves one `AuditLog` row with its `orgId`, in the
  same transaction where there is one: `affiliate.payment.record`,
  `affiliate.commissions.resync`, `affiliate.contract.publish`,
  `affiliate.contract.accept`, `affiliate.payout_details.update`. No row carries
  an IBAN (the masked last four at most) or a person's data beyond ids.
  The admin screens add `affiliate.plan.update`, `affiliate.partner.create`,
  `affiliate.partner.state`, `affiliate.payout_details.read`,
  `affiliate.commission.approve|reject|unapprove`, `affiliate.payout.create`,
  `affiliate.referral_url.update`, `affiliate.partner.invite` and
  `affiliate.data_import.run`; registration adds `affiliate.partner.account_linked`.
- Every partner API goes through `affiliatePartnerGate()` (`src/lib/affiliateContract.ts`):
  an AFFILIATE account or any account LINKED to a partner record (#4015; anyone
  else 403), inside a vertical with the `affiliate` module (403), the
  session's OWN partner record (404 without one — never taken from the request),
  and the current contract accepted (409 `contract_not_accepted`). Only
  `/api/affiliate/contract` (read the text, accept a version) skips the last check.
- Contract version (`saveContract`): texts are compared locale by locale in a fixed
  order (`src/lib/affiliateContractRule.ts`; the JSON column's key order is not
  stable, and line endings are normalised), so an unchanged save keeps the
  version. A change bumps it by a guarded update on the version that was read.
  Accepting needs the current version; accepting it twice is the same answer.
- One visibility rule for every read (`affiliateRowScope`): ADMIN the programme of
  their organisation, AFFILIATE their own partner's rows, anyone else nothing; a
  row outside it answers 404, never 403.
- Payout details: ADMIN reads them in full (manual transfers); the partner sees the
  last four characters.

## The partner's account

A partner exists before its account (the admin creates it, or an import does).
`src/lib/affiliateInvite.ts` is the one writer of the link between the two:

- `POST /api/admin/affiliate/partners/[id]/invite` (`affiliate.write`) mints an
  `AFFILIATE` invitation through the shared `createInvitation()` — addressed to the
  partner's **contact e-mail** (a named invitation is what proves the mailbox) and
  carrying `InvitationToken.partnerId`. Only an ACTIVE partner without an account
  is invited (409 `already_linked` / `partner_inactive`, 400 `no_contact_email`,
  409 `email_taken` when the address's account is in another organisation of this
  product, 409 `account_has_partner` when it is another partner's already —
  `existingAccountFor()`).
  A new invitation withdraws the partner's open ones (`revokedAt`) under the
  partner's row lock, in the transaction that mints it, so the newest mail holds
  the only live link; a partner leaving ACTIVE (`changePartnerState`) withdraws
  them too. The register link is returned to the admin only when the mail could
  not be sent. Audited (`affiliate.partner.invite`).
- The generic invitation board never resends a partner's invitation
  (`POST /api/invite/[id]` 409 `partner_invitation`, bulk `skippedPartner`): it
  answers any ADMIN tier with the live link, and that link opens an account that
  receives payouts — so it stays behind `affiliate.write`.
- `/api/register` accepts an `AFFILIATE` token only when it names a partner and an
  address. The account and `linkPartnerAccount()` run in ONE transaction; the link
  is a guarded write (`userId: null`, status ACTIVE), so a second token for the
  same partner, or a partner suspended since the mail, rolls the account back and
  answers 400. Audited (`affiliate.partner.account_linked`). The partner chooses
  their own password under the org's policy — nothing is imported.
- The invitation is world-bound like every other (`docs/worlds.md`): a token of a
  MARKETING organisation is unknown on any other host.
- **An existing account becomes the partner (#4015).** An address that has an
  account in the partner's own organisation (an admin, a sales rep…) is invited
  like any other — the answer carries `existingAccount: true`. The register link
  then shows "sign in and accept" instead of the form (`/api/invite/partner-code`
  answers `existingAccount` to the holder of the token), and
  `/auth/partner-accept` → `POST /api/invite/partner-accept` links the partner to
  the SIGNED-IN account (`acceptPartnerInvitation()`): no new account, no role
  change. The account must be the invited one — same address, same organisation,
  active, read live; holding the token is not enough (403 `wrong_account`), and an
  impersonating admin is refused. The invitation is spent with a guarded update in
  the transaction of `linkPartnerAccount()` (same audit row), so a second accept
  is 400. One partner per account (`AffiliatePartner.userId` is unique): 409
  `account_has_partner`. The portal admits by the linked record, not the role
  (`linkedPartner()`; the `/affiliate` layout, `portalPartner()`,
  `affiliatePartnerGate()`), shows "Back to my panel" to such an account, and the
  account menu of every other shell offers "Partner portal" (`offersPartnerPortal()`).
- **Invite by address alone (#3963).** The partners page leads with "Invite a
  partner": an e-mail and an optional name. `POST /api/admin/affiliate/partners/invite`
  (`affiliate.write`, `src/lib/affiliateEmailInvite.ts`) creates the partner under
  `lockOrganization()` with a placeholder `randomPartnerCode()` (checked free under
  that lock) and the address's local part as a stand-in name, then sends the
  ordinary invitation. 409 `email_is_partner` when the address is a partner's
  contact already, 409 `email_taken` / `account_has_partner` as above — both
  before anything is written. The partner sets its name (`partnerName`, ≤ 160,
  400 `name_invalid`) and code on the registration form. Creating a partner with a
  code of the admin's choosing — one carried over from an earlier system — sits
  under "Advanced: create a partner with a code" and behaves as before.
- **The partner's own code (#3961).** The registration form of a partner
  invitation shows the partner's code, editable, with "Suggest another"
  (`randomPartnerCode()`: 8 characters without 0/o/1/l/i). It asks
  `POST /api/invite/partner-code` `{ token, code? }` — public, the token in the body
  (never the URL), rate-limited, 404 for anything but a live partner invitation of
  this world — which answers the current code and `lock`, or for a code
  `available` / `current` / `taken` / `invalid` (case-insensitive, like the unique
  key) and never who holds it. `/api/register` takes `partnerCode`;
  `linkPartnerAccount()` writes it in the same guarded update as the link, under
  the partner's row lock, refusing 409 `code_taken` (the unique key), 400
  `code_invalid` or 409 `code_locked` without creating the account. The lock is
  `partnerCodeLock()` in `src/lib/affiliateCodeRule.ts`: an account, or any
  customer, click or commission — a migrated partner's links are in circulation
  before its account exists. Audited old → new (`affiliate.partner.code_chosen`).

## The partner portal

`/affiliate` and its pages are server-rendered from the session: the partner is
never taken from the request. Every page except `/affiliate/contract` calls
`requirePortalPartner()` (`src/lib/affiliatePortal.ts`), which sends a partner who
has not accepted the current contract to the contract page; the API refuses the
same partner with 409 `contract_not_accepted`, so the page is a convenience, not
the check.

- **Home:** the referral link, the customer count and the totals per commission
  status, and a notice while the partnership is suspended or ending. While commissions
  are open and no bank details are stored, a notice links to the bank details page; the
  approved tile names the first due day as long as it is not in the past (#4329).
  On the admin side, the overview names approved commissions past their due day and those
  of partners without bank details, each linking to the filtered list.
- **Funnel and threshold (#3543):** under the totals, the partner's own
  [funnel](#the-funnel-35433544) for this month, the last 12 months or all time
  (`?period=month|year|all`), and — when the plan has a switch to a percent — the
  "N / target paying customers" indicator. The customer list shows each
  customer's [status](#customer-status-3542) as a badge and filters by it
  (`?status=`). Both read `partnerFunnel()` / `partnerCustomers()` in
  `src/lib/affiliatePartnerView.ts`, narrowed to the session's partner.
- **Commission terms (#3349):** a read-only box under the totals shows the
  organisation's current plan — bands, the commission above the last band, the percent
  phase, due days, the rule after a termination, the plan version and its effective
  date — so a partner can check its own commissions. `partnerPlanTerms()` reads it
  from the partner's own org (session, never the request); the reshaping is the pure
  `src/lib/affiliatePlanTerms.ts`. The admin-only plan API is unchanged and a partner
  still has no write path. The box says a change applies only to later payments.
- **Referral link:** organisation data. `AffiliateProgramSettings.referralUrl`
  (admin settings, `PUT /api/admin/affiliate/settings/referral-url`, audited
  `affiliate.referral_url.update`) is an https base URL without credentials,
  fragment or its own `ref`; the link is that URL with `ref=<code>` set
  (`src/lib/affiliateReferralRule.ts`, unit-tested). Without one the portal shows
  the code alone.
  When the organisation also has a public host this deployment serves
  (`Organization.publicHost`), the portal shows the **tracked link**
  `<public host>/r/<code>` first and keeps the direct link beside it as the
  "old link": links already shared keep working and their customers are still
  attributed, only the tracked one counts clicks ([Link clicks](#link-clicks-3541)).
- **Customers, commissions, payouts:** read through `src/lib/affiliatePartnerView.ts`,
  narrowed by `affiliateRowScope()` to the partner's own rows. A partner sees its
  customers' opaque references, payment amounts and dates, commissions and payouts
  (with the transfer reference) — never a payment's own reference, who entered a
  row, or another partner's rows. Another partner's payout page is 404.
- **CSV for the partner's bookkeeping (#4319):** the commissions page (with its status
  filter) and the payouts page link to `GET /api/affiliate/export/commissions|payouts`,
  behind the same `affiliatePartnerGate()` as every partner API and built from the same
  reads as the pages, so a file never shows more than its screen. The file rules are pure
  in `src/lib/affiliateExportRule.ts`: semicolon and decimal comma for German and Turkish,
  comma and point for English, no cell that a spreadsheet would run as a formula. At most
  10,000 rows; a cut file says so in `X-Export-Truncated`.
- **Bank details:** entered on `/affiliate/payout-details` through the existing
  partner API (2FA policy, impersonation refusal, sealed, audited, announced); the
  stored IBAN is shown masked and never read back into the form.
- **Questions about a row (#3353):** "Ask" on a commission or customer row opens
  `/affiliate/support?record=affiliate:<kind>:<id>` — the ordinary support channel
  (#593, `SupportChat`), kept inside the portal because the partner shell never
  opens `/messages`. The message carries `SupportMessage.recordRef`; `POST
  /api/support` accepts it only for a row of the sender's own partner
  (`ownRecord()` in `src/lib/affiliateRecordRef.ts`, the same `{ orgId, partnerId }`
  scope as every portal read) and answers anything else `404 record_not_found`.
  The admin's support inbox shows which row it is about (`describeRecords()`,
  org-scoped). A question changes nothing: a correction is still the admin's, through
  the one payment writer. No dispute model or status exists by design; one would
  follow only if questions become frequent.

## Link clicks (#3541)

A partner's direct link goes straight to the product, so its clicks never reach
us. The **tracked link** `/r/<code>` passes through the CRM and redirects on.
Route: `src/app/r/[code]/route.ts`; rule (pure, unit-tested in
`scripts/test/affiliate-click-rule.test.mjs`): `src/lib/affiliateClickRule.ts`;
server half: `src/lib/affiliateClicks.ts`.

- **Which organisation.** The request's host, through the same resolver as the
  public programme page (`resolvePublicInquiryTarget`): the org mapped to the host,
  MARKETING, with the `affiliate` capability. The code is looked up in that org
  only, so another org's code is never counted on this host.
- **Where the visitor goes.** Always a 302, never an error page. A well-formed code
  goes to `referralLink(referralUrl, code)`; a malformed one to the bare
  `referralUrl`; no programme or no referral URL here → this host's home page (`/`).
  The target comes **only from the settings** — nothing of the request reaches it
  (no open redirect). Whether the code belongs to a partner is not asked for the
  redirect, so the `Location` reveals nothing (the same rule as `/partner?ref=`,
  #3365). When the referral URL is the `/partner` page itself, that page forwards
  to the sign-up page as before.
- **What is counted.** After the response (`after()`, so timing reveals nothing
  either), one click for an **ACTIVE** partner of the host's org, when the request is
  a GET, not a browser prefetch (`Sec-Purpose`/`Purpose`), and not a known bot,
  link-preview fetcher or command-line client (`isBotUserAgent`; an empty
  user-agent counts as a bot). Unknown codes, suspended or terminated partners,
  another org's codes and bots are redirected and counted never.
- **Unique clicks.** The first click of a visitor for a partner on a UTC day. The
  visitor key is `HMAC(dayKey, IP + user-agent)`, where `dayKey` is derived from
  the server secret and the UTC date — the same on every replica, and a new one
  every day, so yesterday's keys cannot be linked to today's. The key lives only
  in the rate-limit store, in a window that ends at the next UTC midnight (≤ 24 h).
- **Rate limit.** At most 30 counted clicks per visitor (hashed IP) and hour
  (`CLICK_RATE_LIMIT`). Over it the visitor is **still redirected**, the click is
  not counted. The limiter is called directly (`rateLimit()`), not through
  `enforceRateLimit()`, because that one writes the client IP into the activity
  log on a breach.
- **Write.** One upsert on `(partnerId, day)` incrementing `clicks` (and
  `uniqueClicks` for a unique click); a lost race on the first click of the day
  retries as the update. The orgId is passed explicitly (sessionless route).

**What is NOT stored**, anywhere — database, rate-limit store, logs:

- the visitor's IP address (only an HMAC of it, in the rate-limit store, for at
  most the rest of the UTC day);
- the user-agent (likewise only inside the HMAC visitor key);
- any cookie: the route sets none and reads none;
- the referring page, the time of the click beyond its UTC day, or anything that
  ties a click to a later registration — attribution stays with the
  `referral_code` of the account event (below).

### Campaign tags (#3545)

A partner tells its channels apart by appending a tag to its tracked link:
`/r/<code>?c=newsletter`. The rule is `parseCampaignTag()` in
`src/lib/affiliateCampaignTag.ts`: trimmed, lower-cased, `[a-z0-9_-]{1,32}`. The
portal builds the link from a typed channel name (`campaignTagFromName()`, #4214)
and offers it as a QR code.

- An **invalid tag is ignored**, never an error: the visitor is redirected and the
  click is counted in the partner's total, only without a campaign.
- The tag **reaches the redirect target only when the programme forwards it** (below);
  the target itself still comes from the settings alone (`clickRedirectTarget`).
- A tagged click adds to `AffiliateClickDaily` (the total, unchanged) **and** to
  `AffiliateClickCampaignDaily` — one row per partner, UTC day and tag, counters
  only, registered in `TENANT_MODELS`. Untagged clicks have no row there, so
  "without a campaign" is the total minus the tagged rows.
- "Unique" is per campaign: the same hashed visitor key, scoped to the tag, so a
  visitor who follows two channels is a first visitor of each but still one in
  the total.
- At most `CAMPAIGNS_PER_PARTNER_DAY` (50) distinct tags per partner and day; a new
  tag past it is counted in the total only. Whoever holds the link chooses the tag,
  so without a ceiling a script could mint one row per request.
- **From the click to the customer (#3735).** Three steps, and the tag stays a channel
  name throughout; no visitor is followed:
  1. With `AffiliateProgramSettings.forwardCampaign` on (settings screen, under the
     referral address; `PUT /api/admin/affiliate/settings/forward-campaign`, audited,
     **off by default**) the redirect adds `campaign=<tag>` next to `ref=<code>`.
  2. The product keeps the value through its sign-up and sends it as `campaign` with
     its account events ([account-events.md](integrations/account-events.md)). This
     step is the product's; without it the numbers below stay at zero.
  3. The ingest stores it on the customer (`AffiliateCustomer.campaign`): **the first
     campaign wins**. It is filled at the link, or later while still empty by an event
     with the same partner's code, and never changed. A malformed value is dropped, the
     event is handled as usual.
- The customer's campaign is shown on the admin's customer list and splits the
  portal's campaign table. Customers from before, entered by hand or imported have none.

## Automatic attribution (#3354)

A partner's link is `<base URL>?ref=<code>` (`src/lib/affiliateReferralRule.ts`). The
customer's site sends the visitor on to the product's sign-up with the same `ref`;
that redirect is the source system's business. When the sign-up completes, the source
system reports the account through the [account-event feed](integrations/account-events.md)
with `referral_code: "<code>"`, and the ingest links the customer:

- The partner is the org's `AffiliatePartner` whose `code` equals the trimmed
  `referral_code` — **in the event's own organisation only** (the API key's org; the
  lookup is explicit on `orgId`, the ingest being sessionless). A code of another
  org's partner matches nothing.
- The row is `AffiliateCustomer { orgId, partnerId, externalRef = the event's external_id }`
  (stored lower-cased by the envelope; an id longer than 120 characters cannot be a
  customer reference and links nothing).
- **Only a partner that can still bring a new customer gets a link**, by the payment
  writer's own test: `ACTIVE` does, `SUSPENDED` never, `TERMINATED` only while the
  event's time (`occurred_at` on a replay) is before `noticeEffectiveAt` (a terminated
  partner with no date is refused: a link is permanent).
- **First link wins.** An existing customer row is never re-pointed. A later event
  naming another active partner leaves an `integration.affiliate_kept_first` activity
  line (partner ids only) and changes nothing — also when two events race: the loser
  re-reads the row and writes that line. The same partner again is a no-op, so
  a repeated or later event of the same account writes no second row.
- **An unknown code writes nothing here**; the `affiliate:<code>` lead source the
  ingest already writes stays the only trace.
- The decision is the pure `planAffiliateAttribution()`
  (`src/lib/affiliateAttributionRule.ts`, `scripts/test/affiliate-attribution-rule.test.mjs`);
  `attributeToAffiliate()` in `src/lib/accountEventIngest.ts` reads, asks and writes
  through the ingest's own handle, so a batch dry run (rolled back) links nobody. The
  insert is `INSERT IGNORE` on the `(orgId, externalRef)` unique key, so two racing
  copies of one event cannot throw or double-link. A linked customer is written for any
  event type that carries the code, not only `account_created`; a historic event dates
  the row at `occurred_at` and counts into the replay line (`affiliate_linked`).
- **The later payment needs no partner.** The manual entry form's partner field is
  optional: the writer finds the customer by `customerExternalRef` and takes its
  partner. An admin who does pick a different partner gets `customer_of_another_partner`.
- Migrated partner codes must equal the previous system's `ref` values (#3118), or
  links in circulation attach to no partner.

Pinned by `e2e/affiliate-auto-attribution.spec.ts` (@smoke: the four-step flow, repeat
and dry run, another org's code, suspended/terminated partners).

## Customer status (#3542)

Every affiliate customer stands at one point of the partner's funnel, derived by
ONE pure rule, `customerStatus()` in `src/lib/affiliateCustomerStatusRule.ts`
(`scripts/test/affiliate-customer-status-rule.test.mjs`), from the registration
(`AffiliateCustomer.createdAt`), the newest payment's `receivedAt`, `endedAt`, the
clock and the two programme settings:

| Status | When |
|---|---|
| `FREE_PERIOD` | No payment, not ended, and fewer than `freeMonths` calendar months (UTC, clamped to month end) since registration. |
| `NEVER_PAID` | No payment, and the free period has run out or the account ended. |
| `ACTIVE` | The last payment is less than `passiveAfterDays` × 24 h old, and the account has not ended since. |
| `PASSIVE` | Paid before, but the last payment is `passiveAfterDays` × 24 h old or older, or the account ended after it. |

- **A payment after the end brings the customer back.** An end counts only when no
  payment was received after it (an end at the same instant as the payment counts).
- **The end comes from the feed**: `cancelled` / `deactivated` account events stamp
  `endedAt`, `reactivated` clears it
  ([account-events.md](integrations/account-events.md#affiliate-customer-end-3542)),
  in the event's own org only, never in a dry run.
- **The status is never stored.** It moves with the clock, so it is computed when
  read. `partnerCustomerStatusCounts(orgId, { partnerIds })`
  (`src/lib/affiliateCustomerStatus.ts`) is the one query the partner portal and
  the admin screens read the counts from: three queries whatever the programme's
  size (settings, customers, newest payment per customer), the status judged in
  memory by the rule — never a SQL copy of it.

## The funnel (#3543/#3544)

One aggregate, `src/lib/affiliateFunnel.ts`, feeds the partner portal and the
admin screens, so a partner and the programme team read the same numbers. The
rules are pure in `src/lib/affiliateFunnelRule.ts`
(`scripts/test/affiliate-funnel-rule.test.mjs`).

- **`partnerFunnels(orgId, { partnerIds?, period })`** → per partner:
  - **clicks** (and unique clicks) — the tracked link's daily counter
    ([Link clicks](#link-clicks-3541)) summed over the period's UTC days;
  - **registrations** — customers registered (`AffiliateCustomer.createdAt`) in
    the period, split into *in free period* (`FREE_PERIOD`) and *left without
    paying* (`NEVER_PAID`);
  - **paying** — of those, `ACTIVE` + `PASSIVE`;
  - **active / passive** — the paying ones by their status today.
- **A cohort, judged today.** Every step after the clicks counts the customers who
  registered in the period, with today's [status](#customer-status-3542). A
  customer who registered before the period and paid in it is not in it.
- **Periods** are UTC calendar months: `month` from the first of this month,
  `year` this month and the eleven before it, `all` no lower bound.
- **Rates** are each step's share of the step before, rounded to a whole percent,
  none when the step before is zero. Registrations may exceed clicks: a customer
  who came through the direct (old) link registers without a click.
- **`partnerThresholds(orgId, { partnerIds? })`** → "N / target" towards the
  current plan's `switchAtCustomer`: the partner's payments run through the
  engine's own `evaluatePartner()`, so N is the number of eligible paying
  customers ordered by first-payment date (`customerOrder`), and the date shown
  once reached is its `switchedAt` — exactly what the commissions use. No entry
  (and no indicator) when the plan has no threshold or a 0 % rate.
- The statuses come from `partnerCustomerStatusCounts()` with `registeredFrom`;
  the customer list filters `partnerCustomerStatuses()`, the list those counts
  fold, so a filter count and a funnel number cannot disagree. A partner reads
  only its own partner id (session scope); every query names `orgId`.

### Trend and earnings per click (#3545)

Under the funnel the portal shows three more cards, all read from
`src/lib/affiliateFunnel.ts` (the rules pure in `src/lib/affiliateTrendRule.ts`,
`scripts/test/affiliate-trend-rule.test.mjs`):

- **Earnings per click** for the funnel's period: commission with `accruedAt` in
  the period, in every status but `REJECTED`, in the plan's currency
  (`partnerEarnings()`), divided by the period's clicks, in minor units, rounded.
  Not shown without clicks ("no clicks yet", never "0 per click") and not at all
  without a valid plan. Customers who came through the direct link earn without a
  click, as they register without one in the funnel — the figure is a guide.
- **Campaigns** for the period: clicks, unique clicks, registrations, paying customers
  and commission earned per tag (`partnerCampaigns()`, folded by `foldCampaigns()`,
  most clicks first, at most 20 rows) and a "without a campaign" row, the totals above
  minus every tag; the hint shows the partner's own tracked link with `?c=`.
  Registrations and paying are the funnel's cohort, the money is the period's like the
  earnings per click, so an older campaign's customer can earn without a registration
  in the period.
- **The last 12 months** (`partnerTrend()`): per UTC month, clicks, registrations
  and paying customers by the funnel's own definitions — paying is a cohort of the
  month's registrations, judged by the same `partnerCustomerStatuses()`. Two bar
  charts (clicks on their own axis, registrations and paying side by side) and the
  same numbers as a table under a disclosure. Every month is present; an empty one
  is zeros.

## Admin funnel board (#3544)

The admin's Funnel tab (`/admin/affiliates/funnel`, `GET /api/admin/affiliate/funnel`,
`affiliate.read`) and the overview's org total show the SAME numbers as the partner
portal (#3543): the steps come from the shared `partnerFunnels()` and the threshold
from `partnerThresholds()` in `src/lib/affiliateFunnel.ts` (the engine's own ordinal,
through `evaluatePartner()`). The board adds only admin-only pieces on top, in
`src/lib/affiliateFunnelBoard.ts` and the pure `src/lib/affiliateFunnelBoardRule.ts`
(`scripts/test/affiliate-funnel-board-rule.test.mjs`) — never a second count.

- **Columns**: clicks, unique clicks, registrations, paying, active, passive, click →
  registration and registration → paying (whole %, the portal card's `stepRate`;
  empty when there is nothing to divide by), earnings per click (the portal's
  figure, `partnerEarnings()` ÷ clicks, #3545; empty without clicks or a plan),
  and the customers left to the plan's
  switch (lifetime whatever the period; "Reached" at 0; empty without a switch).
- **Periods**: the shared vocabulary, `month` / `year` / `all`.
- **Badges** (thresholds fixed in the rule file, not settings):
  `CLICKS_NO_SIGNUPS` (more than 100 clicks, no registration in the period),
  `MOSTLY_PASSIVE` (at least 3 paying, more than half of them passive),
  `WINDOW_ENDING` (ACTIVE customers of a partner already in the percent phase whose
  `windowMonths` window, counted from their first valid payment, ends within 30
  days; none after a `STOP_ALL` termination, none for a customer first paid at or
  after the termination). The window warning is lifetime.
- **Sorting** takes a key from `FUNNEL_SORTS` and `asc`/`desc`; an unknown key,
  direction, period or page is a 400. Sorting and paging (50 rows) happen on the
  server over the computed rows — a request string never reaches a query — with the
  partner id as the tiebreak and empty values last in both directions. Period,
  sort and page are in the URL.
- **Org total**: the sum of the partners' funnels (`funnelTotal()`); the overview
  shows it for `all`.
- A fixed number of queries whatever the programme's size: the partners, the shared
  funnel and threshold queries, and for the window warning every customer's status
  (`partnerCustomerStatuses()`) and the first valid payment per customer.

## Monthly invoice import (#3846)

Once a month the admin imports last month's invoices as one Excel or CSV file at
`/admin/affiliates/invoices` (`POST /api/admin/affiliate/invoices/import`,
`affiliate.write`). The rule is pure in `src/lib/affiliateInvoiceImportRule.ts`, the
run in `src/lib/affiliateInvoiceImport.ts` on the shared engine (`runImport`): the
preview is the same run with a writer that does not write, and the import is
offered only after a preview of exactly that file and those columns.

- **Columns are the organisation's data.** The admin picks, from the file's own
  header, which column holds the invoice number, the date that decides the month
  (today the invoice date), the customer number, the PAID gross amount and —
  optionally — the currency, a payment status with the value meaning "paid", and
  the month's transaction count. No upstream column name is written in code. The
  choice is saved on `AffiliateProgramSettings.invoiceColumns` by the first real
  run and comes back next month.
- **A row** is skipped when its status is not the "paid" value, when the paid
  amount is zero; a negative amount is a credit note, a [refund](#refunds-3475) on
  the invoice whose number it carries (`refund_without_invoice` when none is recorded);
  it is an error when a mapped cell is missing or unreadable. Days read as
  `DD.MM.YYYY` or `YYYY-MM-DD`; amounts in the import's shapes (`45,22`,
  `1.234,56`).
- **The plan per row:** the invoice number already recorded with this total →
  UNCHANGED (a re-upload adds nothing), with less → UPDATE (the difference is one
  more payment, [#4238](#one-invoice-several-payments-4238)), with more → SKIP; twice in the file → the second SKIP; a customer number
  no partner brought → SKIP (the file names no partner); a month for which the
  customer already has a payment **typed by hand** (e.g. the first month entered
  by transaction count) → SKIP, so it is not counted twice. Several invoices of one
  month from files are fine — each has its own number.
- **The write** is `recordAffiliatePayment()` with source `INVOICE`, reference =
  invoice number, `receivedAt` = the date, `amountMinor` = the paid amount. With a
  transaction column and a price list, the month's list price is stored as
  `listAmountMinor` (the count beside it): the one-off commission is chosen by
  it, the percent earns on what was paid (#3845). One audit row per real run
  (`affiliate.invoice_import`, counts only).
- **Shown:** an invoice with a list price reads `250 transactions · list price
  €24.40` under its amount, in the admin's payments and on the partner's
  commissions.
- **The form helps, the server decides (#4014):** the page reads the chosen file
  with the same `parseDelimited()` only to help the mapping — the payment-status
  column's values are offered as the "paid" value (`distinctColumnValues()`, at
  most 20, else a text field), a Transactions column holding amounts (decimals
  or a currency) is flagged before any preview (`transactionsLookLikeAmounts()`),
  and a closed Import says why (`importBlockedReason()`: fix the fields, preview
  first, changed since the preview, nothing new). Pure, in
  `src/lib/affiliateInvoiceImportRule.ts`; every row is still judged on the server.

## Payments from the source system (#3355)

A customer's payment can arrive through the account-event feed as
`payment_received` ([account-events.md](integrations/account-events.md#customer-payments-3355))
instead of being typed on `/admin/affiliates`. It calls the same writer,
`recordAffiliatePayment()`, with `source: 'API'` and `enteredById: null`, so the
commission, the partner lock, the duplicate rule (`externalPaymentRef`, unique per
org) and the `affiliate.payment.record` audit row are identical. The writer takes
an optional transaction (`recordAffiliatePayment(input, tx)`): the feed's batch
dry run passes its own, which is rolled back with everything else. Refunds
arrive as `payment_refunded` ([Refunds](#refunds-3475)).

## Window notice (#3556)

A partner hears, once per customer, that the customer's percent window is about to
end, so it knows when that customer's commissions stop.

- **The date is the engine's.** `customerWindowEndsAt()` in
  `src/lib/affiliateCommissionRule.ts` (first valid payment + `windowMonths`, clamped
  to the month's last day) is the one computation; the engine stores it on every
  commission and the notice reads it from the engine's evaluation. The portal column
  (#3557) reads the same value.
- **Who is told** is the pure `dueWindowNotices()` in `src/lib/affiliateWindowNoticeRule.ts`
  (unit-tested): the plan has a percent phase and a window, the partner has reached
  the percent phase, the customer has an ordinal (first paid before a termination
  took effect), and the end lies in `(now, now + windowNoticeDays]`. A window that
  has already ended is never announced late. Under `STOP_ALL` a termination that
  ends the earning before the window does drops the notice; under `RUN_OUT` the
  partner keeps hearing about the customers that keep earning.
- **The lead time** is `AffiliateProgramSettings.windowNoticeDays` (default 30,
  0…180, 0 = off): admin settings, `PUT /api/admin/affiliate/settings/window-notice`
  (`affiliate.write`), audited `affiliate.window_notice.update`. It is not part of the
  plan, so a change bumps no plan version and re-evaluates nothing.
- **The job** `affiliate.windowNotices` (daily 05:35 UTC, `src/lib/jobs/affiliateWindowNotices.ts`;
  by hand `GET /api/cron?job=affiliate-window-notices`, the caller's own org; `&at=`
  only for a super admin, since a run stamps what it announces)
  claims each due customer with one conditional update on
  `AffiliateCustomer.windowNoticeSentAt` (`null` in the WHERE) **before** the mail
  leaves: a rerun claims nothing and sends nothing. A partner without a portal
  account, with an erased one, or a suspended partner is skipped without a claim,
  so it still hears about the customer if that changes before the end. At most 200 partner
  mails per run; the rest are picked up the next day.
- **The mail** (`src/lib/affiliateWindowNoticeMail.ts`) is one per partner and run,
  listing the customers claimed in it: the customer as the portal shows it (its
  label, else its reference) and the end day, in the partner's language
  (`emailDictionary`), with a link to `/affiliate/customers` on the org's own host.
  No amount, nothing about the customer as a person. It goes through
  `notifyEvent(…, 'affiliate.windowEnding', …)` with the prerendered mail, and
  one line in the portal's bell (#4375), category `affiliate-window-ending` in the
  `task_reminders` group; under outbound approval it is held like the other
  deadline reminders.
- **The first run** needs no backfill: only ends still ahead and within the lead
  time are announced.
- **Known limit:** the stamp is per customer, not per date. If the end moves after
  the notice (a plan change lengthens `windowMonths`, or a back-dated first payment is
  corrected), the new date is not announced again; the portal column shows it.


### In the portal (#3557)

The partner's customer list has a **Commission until** column whenever the plan
has a percent phase, and the portal's home page warns "N customers: commission
ends within D days" with a link to the list. Both are computed by
`customerWindows()` / `windowsEndingSoon()` in `src/lib/affiliateWindowNoticeRule.ts`
over the engine's evaluation of the partner's whole payment history
(`partnerWindows()` in `src/lib/affiliatePartnerView.ts`) — the same
`windowEndsAt` the mail names, never a second calculation.

- **—** for a customer with no window: no valid payment yet, or first paid after
  the termination took effect.
- **No end** when the plan's percent phase has no limit.
- A date (UTC, like the mail), with an **Ended** badge once it has passed. Under
  STOP_ALL a termination that comes before the window's end is the date shown.
- The warning counts what the mail would announce — after the switch, an end
  still ahead and within `windowNoticeDays`, not cut earlier by a STOP_ALL
  termination — without the "already told" stamp, so it stays until the end
  passes. Notice off (`windowNoticeDays` 0): no warning; the column stays.
- Read-only and scoped like every other portal read: the partner from the
  session, its own customers only.

## Payout notice (#4286)

Recording a payout (`POST /api/admin/affiliate/payouts`) tells the partner with one line in
the portal's bell and one e-mail: the amount, how many commissions it covers, the transfer
day, the reference and a link to `/affiliate/payouts/[id]`. `sendAffiliatePayoutNotice()` (`src/lib/affiliatePayoutNotice.ts`) runs
after the response (`after()`) and never throws: a failed notice does not undo a recorded
transfer.

- One line per payout: the router's dedupe key is the payout id. In-app only, no e-mail.
- No portal account or an erased one: nobody is told. A suspended or terminated partner
  still is, because the money was sent.
- A payout that only settled debt from refunds (amount 0) tells nobody; a partly deducted
  one names the deducted amount in the mail.
- Payouts taken over by the data import tell nobody.
- E-mail category `affiliate-payout`, group `pipeline_updates`: the partner can switch it
  off, and the organisation's outbound approval holds or blocks it like any other partner mail.
- Never in the line or the mail: bank details, customers, payments.

## Moving the settings (#3622)

A programme's settings live in the environment they were typed into. A topic
environment (`pr<N>`) drops its database with the PR, so a page, a theme or a
contract prepared there used to be typed again on preview and on prod. The
settings screen's **Move the settings** card exports them as one file and
imports such a file elsewhere.

**The file** is one JSON document (`affiliate-settings-YYYY-MM-DD.json`):
`format: "affiliate-settings"`, `version: 1`, the export time, the app version,
`sections` and `assets`. The sections are `landing` (page content and theme),
`contract`, `customerStatus` (`freeMonths`, `passiveAfterDays`), `windowNotice`,
`referralUrl`, `priceList` (the transaction price list, #3843) and `plan`. A
section never set is left out (a contract with no text, no plan, a referral
address or a price list never entered), and an import leaves that
section of the target alone — an empty address in the file would otherwise
*clear* the target's and break every partner's link. The theme's media travel inside the file,
base64, with their SHA-256: they are compressed already, so a zip would save
nothing and would put an archive parser (paths, decompression bombs) in front of
the import. At most one asset per media slot; 32 MiB per file
(`SETTINGS_TRANSFER_MAX_BYTES`), counted while the body is read.

The limit is the admin JSON ceiling the middleware already enforces under
`/api/admin/` (`src/lib/bodyLimitRule.ts`), so the number the screen names is the
one that works (#3728). It was 50 MB on paper, but no file over 10 MB ever
imported: Next hands middleware a clone of the body and silently truncates what
the route reads past `experimental.middlewareClientMaxBodySize` (default 10 MB),
so a large file failed as "not a settings file". That setting is now 40 MB, the
reverse proxy's cap (`infra/README.md` § Request body limit); raising the file
limit past 32 MiB instead would have meant loosening the global admin ceiling
for one screen. The cost: a theme whose media together exceed ~23 MB (base64
adds a third) does not fit in one file, and the screen refuses it by size before
uploading. A second import of the same programme while one runs answers
`409 busy`, which the screen shows as its own message.

**Never in it:** partners, customers, payments, commissions, payouts,
applications, contract acceptances — no person and no money that happened — and
not the organisation's name, id or host either.

**Import** is two calls to `POST /api/admin/affiliate/settings/import`
(`affiliate.write`, the org from the session):

1. `?dryRun=1` — the preview. Every section is read by **its own writer's
   parser** and compared with what is stored: `changed`, `same`, or `invalid`
   with the parser's `field:code` issues; the small settings (referral address,
   customer status, window notice) also carry `from` and `to`. Media must match their hash, pass the
   upload's signature check and fit the slot. Nothing is written.
2. `?sections=…[&confirmPlan=1]` — applies the chosen sections **through the
   writers a save from the screen uses** (`saveLanding`, `saveContract`,
   `saveCustomerStatusSettings`, `saveWindowNoticeDays`, `saveReferralUrl`,
   `savePlan`), in that order, the plan last. A selected section that would not
   save refuses the whole file before anything is written.

The rules are pure in `src/lib/affiliateSettingsTransferRule.ts` (envelope,
assets, selection, id remapping; unit-tested in
`scripts/test/affiliate-settings-transfer-rule.test.mjs`); the server half is
`src/lib/affiliateSettingsTransfer.ts`.

- **Never pre-selected:** the plan and the contract (`NOT_PRESELECTED`). The
  screen pre-selects the other sections that would change; the admin ticks
  these two on purpose.
- **The plan needs its own confirmation.** It is never pre-selected, and the
  server answers `400 plan_unconfirmed` to a selection that names it without
  `confirmPlan=1`. Loaded, it is a new plan version and queues the partners'
  re-evaluation, exactly like a save on the screen; recorded commissions stay.
- **The contract** is published as a new version when its text differs, so
  every partner must accept it again before the portal opens (the screen says so
  when it is ticked); past acceptances are untouched.
- **Media** are stored as new uploads of the target org (the upload's own
  checks, `storeLandingAssetBytes()`) and the theme is pointed at the new ids.
  An asset whose bytes equal what the slot shows today is reused, so the same
  file imported twice adds no rows. An upload the landing save then refuses is
  swept with the other unused uploads after 24 h.
- **Not atomic across sections**: each writer has its own transaction. A
  concurrent save half-way stops the import with `409 conflict`, the section
  and the sections already applied; loading the file again is harmless, an
  unchanged section writes nothing.
- **One import at a time** per organisation and process (`withImportSlot`):
  a second request while one runs is `409 busy`. A file is up to 50 MB and is
  decoded more than once, so parallel imports could crowd the container.
- **Audit:** `affiliate.settings.export` (sections, number of media) and
  `affiliate.settings.import` (sections, which changed, where it stopped —
  `error` when a writer threw) — never contents. The import row is written even
  when the import stopped or failed. Each writer still writes its own row.

## Unified data import (#4080)

One workbook — the same format for the first takeover and every later delivery
(`/admin/affiliates/import`, `POST /api/admin/affiliate/data-import`, multipart
`file` + `cutoff` + `dryRun`, `affiliate.write`; the empty template with a column
guide in EN/DE/TR at `GET …/data-import/template`). The rules are pure in
`src/lib/affiliateDataImportRule.ts`, the store is `src/lib/affiliateDataImport.ts`;
it runs on the shared engine (`runImport`) over the invoices, so a check is the
same call with a writer that does not write.

- **Five tables**, each recognised by its columns, not its sheet name (extra
  columns and other sheets are ignored): partners (`partner_code, name` + `email,
  status ACTIVE|ENDED, registered_on, ended_on` and the special-terms columns of
  #4076, `readTermColumns()`), customers (`customer_no, partner_code` + `customer_name`
  (the company — #4079), `registered_on, status ACTIVE|CANCELLED, cancelled_on`,
  `free_until` (#4740: the free period's last day, may lie ahead; stored as
  `AffiliateCustomer.freeUntil` and then the customer status's FREE_PERIOD end
  instead of registration + `freeMonths`) and `country` (ISO alpha-2, shown on the
  admin customer list; informational, reverse charge stays its own flag)),
  invoices (`invoice_no, customer_no, invoice_date, paid_amount` + `paid_on,
  payment_status PAID|PARTIAL|OPEN|REFUNDED, transaction_count, free_transaction_count,
  gross_amount, reverse_charge, refunded_amount, refunded_on, …`; free transactions need
  `transaction_count` beside them, `free_without_count`), commissions up to the cut-off (`partner_code, customer_no,
  invoice_no, commission_amount, status PAID|APPROVED` + `payout_ref`, `calculation_note`
  — #4740, ≤ 300 characters, stored on the imported commission and shown on the
  admin commission list only: `listCommissions()` carries it with `withNote`, which
  no partner view sets) and payouts (`payout_ref, partner_code, amount, paid_on` +
  `bank_reference`, `deducted_amount` — #4740: a debt the transfer was reduced by,
  `amount + deducted_amount` = its commissions, stored as `deductedMinor`; after the
  run's refunds it settles, oldest first, the partner's open debts whose refund is
  dated on or before the transfer, so the previous system's deduction is not taken
  again; what is left of it stays on the transfer as a figure only). Days
  YYYY-MM-DD or DD.MM.YYYY (or a date cell), amounts in an unambiguous shape only (`1234`, `19,99`, `1.234,56`, `1,234.56`; `parseImportAmount()`).
- **Keys**: partner code, customer number, invoice number (= the payment
  reference). What exists is UNCHANGED; a partner's name/address and a customer's
  name/end are UPDATED; a customer never moves to another partner (first link
  wins). A payout has no key of ours: it is known by its commissions — all
  recorded (a repeat) or none; half is an issue.
- **An invoice** is skipped while it is not paid (`paid_amount` 0, OPEN, or
  REFUNDED without a recorded payment — a later delivery that says PAID brings it); is **history** when it carries a
  commission row or was paid on or before the cut-off day — an IMPORT payment,
  its commission as recorded (IMPORTED, with its payout) only if the file gives
  one, so later payments of old customers count for the status (45 days) without
  earning; and is **calculated** otherwise — through `recordAffiliatePayment`
  (source INVOICE, the price list pricing `transaction_count` + `free_transaction_count`
  like the monthly invoice import), oldest first, so the plan and the partner's term
  periods decide. A recorded invoice the file now counts differently (a free part sent
  later, a corrected count) is UNCHANGED with reason `count_differs`: an import never
  reprices a stored commission (#4738), a person decides. Such a row is listed in the
  report, as is every UNCHANGED row that carries a reason.
- **Refunds in the file** (#4739): `refunded_amount` is what was given back on the
  invoice so far, gross — a total like `paid_amount`, so a repeated delivery adds only
  what is new since (`refunded_amount` − what is already refunded here; nothing when
  that is 0). `refunded_on` dates it (required with an amount; refused before the
  payment, `refund_before_payment`; more than was paid is `refund_exceeds_paid`).
  Without `refunded_on` a refund keeps the old date, the import's day. A recorded
  invoice given back keeps its history commission row (it was paid): the full monthly
  workbook carries a refund, no separate file. `REFUNDED` with `paid_amount` and
  `refunded_amount` means paid first, then given back: a new such invoice is recorded
  (history or calculated) and refunded in the same run (`historic_refund` /
  `calculated_refund`); `REFUNDED` alone keeps its meaning (never paid here — skipped
  when new, everything that is left when recorded). A refund on a commission already
  paid becomes the partner's debt, as for any refund (#3475).
- **Never a second payment**: a commission row for an invoice already recorded
  must say what is stored (amount, status, PAID with a payout); otherwise it is
  `commission_differs` and the delivery is blocked — a payout that would be
  "skipped as already there" while the stored commission is still APPROVED would
  be paid twice. A calculated invoice in a month an admin already entered by hand
  for the customer is skipped (`month_recorded`, the monthly import's rule); a new
  customer on or after its partner's end is refused (`customer_after_end`). Keys
  are trimmed only (inner spaces kept, as the payment writer keeps them); a cell
  formatted as a percentage (0.25) is refused for `special_percent`. A PARTIAL
  invoice is recorded with what was paid; when a later delivery brings a larger
  total, the row is `UPDATE` and the difference is one more payment
  ([#4238](#one-invoice-several-payments-4238)): calculated by the rules, or — paid on
  or before the cut-off day — history without a commission. A smaller total, or
  REFUNDED on a recorded invoice, is a [refund](#refunds-3475) dated the day of the import.
- **All or nothing**: any issue anywhere blocks the delivery. A real run writes
  partners (with term periods), customers and the history in ONE transaction under
  the organisation lock, re-evaluates the partners that got history, then records
  the calculated invoices one by one (each idempotent by its number — a run cut
  short is finished by uploading the same file again). Audited
  (`affiliate.data_import.run`, counts only). The programme need not be empty.
- **The only takeover.** The older three-CSV screen (`/admin/affiliates/migration`,
  #3118) was removed on 2026-12-30; its address opens this import. Data it wrote
  stays as it is (kind `IMPORTED`, source `IMPORT`; audit rows
  `affiliate.migration.run`). It also compared each partner's paid and unpaid sums
  with totals from the source file; the workbook has no such column, so the check
  lists both sums per partner (`partnerTotals()`) for the admin to compare. The monthly invoice CSV import stays.

## Milestone plan

| Step | Content |
|---|---|
| 1 | This document. |
| 2 | Commission plan + pure engine + unit tests (synthetic plans). |
| 3 | Data model, payment writer (lock, date-ordered ordinals, plan version, unique reference). |
| 4 | Role, 2FA, security notices, audit, contract acceptance in the API. |
| 5 | Admin screens: plan and contract settings, partners, payments, commissions, payouts. |
| 6 | Partner portal and invitations. |
| 7 | Migration screen with reconciliation (removed again, see [Unified data import](#unified-data-import-4080)). |
| 8 | Release fragment, `features.ts`, `@smoke` security specs, review, PR. |

Shipped since this plan was written: payments through the account-event feed
([#3355](#payments-from-the-source-system-3355)), automatic attribution
([#3354](#automatic-attribution-3354)), link clicks and the funnel
([#3541](#link-clicks-3541), [#3543/#3544](#the-funnel-35433544), [#3545](#trend-and-earnings-per-click-3545)).

Still out of scope: automatic bank transfer (payouts stay manual, decision 7),
and multi-level partners.
