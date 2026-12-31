# E-mail newsletter (#1469)

A scheduled career-content channel for mentees (and, where the content earns it,
mentors) — separate from announcements, with its own audience, its own schedule,
its own archive and its own unsubscribe.

## Why it is not an announcement

Both broadcast a body to many people, and that is where the similarity ends.

| | Announcement | Newsletter |
|---|---|---|
| Purpose | operational, time-bound | content, stays useful |
| Audience | every active user who can sign in | `MENTEE` / `MENTOR` / `BOTH` |
| Reader feed | hides anything older than the account (#1161) | full archive, deliberately |
| Editing after the fact | allowed — it fixes what people are about to read (#1162) | refused once `SENT` |
| Opt-out | `announcements` category | its own `newsletter` category + one-click link |
| Delivery record | one `emailedCount` | one `NewsletterSend` row per recipient |

The last two rows are the reason it cannot share `Announcement`'s table: an
issue read eight months later still needs a working unsubscribe, and "who has
already been sent issue X?" has to stay answerable after `EmailLog`'s 90-day
pruning.

## The shape of an issue

An issue is a **form**, not a rich-text box (`src/lib/newsletter.ts`):

```
subject          ≤ 200   the only line most people read
preheader        ≤ 160   shown next to the subject in the inbox
intro            ≤ 600   one or two sentences
tips[1..5]               emoji + heading (≤120) + one or two sentences (≤400)
action           ≤ 300   "ten minutes, tonight"
cta                      label (≤60) + http(s) URL — both halves or neither
mentorNote       ≤ 600   shown ONLY to mentors, on a MENTOR/BOTH issue
```

Those caps are the product, not a storage limit — `Newsletter.content` is JSON
and could hold far more. A newsletter that can become an essay becomes one, and
an essay is the thing people unsubscribe from.

`mentorNote` is what lets one issue serve both audiences: the mentee reads *how
to write a CV bullet*, the mentor reads the same issue plus *ask your mentee to
rewrite two bullets before your next call*.

## Content library

`src/lib/newsletterContent.ts` ships ten ready-to-send issues in **EN/TR/DE**
(CV, interviews, LinkedIn, portfolio, follow-up, first week of an internship,
cold outreach). A module with an empty composer never sends anything, so the
library ships filled: pick an issue, adjust a line, schedule it.

**Adding one** — follow the house style enforced by the existing entries:

1. One idea per issue. "CV tips" is not an idea; "your CV gets six seconds" is.
2. Three or four tips. If a tip needs a paragraph, it is its own issue.
3. Concrete over motivational.
4. An `action` that fits in ten minutes tonight.
5. `mentorNote` only where a mentor has a genuinely different job to do — that
   is what makes an issue `BOTH` rather than two issues.
6. All three languages, or the picker's promise is broken.

Editing a library entry never rewrites an issue already created from it:
`POST /api/admin/newsletters` copies the content into the row, and
`templateKey` is provenance only.

## Sending

`src/lib/newsletterDispatch.ts`. One `NewsletterSend` row per recipient, unique
per `(newsletterId, email)`. That single constraint buys three things:

- a dispatch run that dies half-way can just be re-run — everyone already
  mailed is skipped;
- the sent history outlives `EmailLog` pruning;
- a cron tick and an admin pressing **Send now** cannot double-mail.

An opted-out recipient is **counted in `skippedCount` with no row written** —
storing the address of someone who asked not to be mailed, in order to record
not mailing them, is the wrong trade.

### The broadcast quota

`src/lib/broadcastQuota.ts` (#1754). Every tenant sends from the **same domain**,
so a burst of complaints against one org's blast costs everybody else their inbox
placement — the same constraint that makes the dormant sweep send no third mail
ever. A newsletter issue and an announcement e-mail therefore share **one monthly
recipient band per organization**.

| | |
|---|---|
| Window | the calendar month, in **UTC** |
| Band | `min(`plan's `monthlyBroadcastRecipients`, operator setting`)` |
| Setting | `broadcastMonthlyRecipients` — `''` (default) = follow the plan; a number can only **tighten** it, never lift it, in any layer |
| Metered | `announcement`, `newsletter` — the two entries of `BROADCAST_EMAIL_CATEGORIES` |
| Refusal | `403` with `code: 'broadcast_quota_exceeded'` plus `limit` / `used` / `requested` / `remaining` / `resetsAt` |

Three properties are load-bearing:

- **Usage is derived, never counted.** The month-to-date figure is read from rows
  that already exist — `NewsletterSend` rows for the recipient's org, and
  `Announcement.emailedCount` for announcements sent by one of the org's admins.
  A counter of its own could drift from what was really sent, and the whole
  point of a refusal is that the number it names is true. (`EmailLog` has no
  `orgId` yet — that is #1556 — which is why attribution goes through these two
  instead.)
- **The check happens before the audience is expanded, and refuses whole.**
  `dispatchNewsletter` resolves the recipients and meters them *before* it
  claims the issue, so a refusal never leaves a half-delivered row behind, and
  the issue stays editable and cancellable by a human. It is **all-or-nothing
  per issue** — an issue that would cross its band waits whole, rather than
  being sent to the part of the list that fits: a sent issue is immutable and
  undeletable, so the rest could never receive it. Since #2357 an issue reaches
  only **its own tenant** (`orgId: issue.orgId`), so the band that can hold it
  is that tenant's alone — no other organization's meter can.
- **A held issue holds only its own tenant, and says so** (#2335). The cadence
  and the cron were still installation-wide after #2357, which left three ways
  for one tenant's spent month to reach everybody else, or to stop mail with
  nobody noticing. Each is closed:
  - *The tick.* `dispatchDueNewsletters` used to attempt the ten oldest due
    issues whatever became of them, so ten held issues from one tenant filled
    every tick. The rule is now `runNewsletterTick`
    (`src/lib/newsletterQuotaHold.ts`, unit-tested in
    `scripts/test/newsletter-quota-hold.test.mjs`): a held attempt costs none of
    the tick's budget of ten, and every due issue is still metered **on its
    own** — a later issue of the same tenant that fits its band goes out even
    while an older, larger one is held (a tenant-wide "wait behind it" would be
    a second stall nobody can see: the waiting issue fits, so nothing marks it
    held). What bounds the cost is a *per-tenant* cap of ten held attempts per
    tick; only that tenant's further `SCHEDULED` issues are deferred to the next
    tick (`deferred` in the cron's JSON). Ten is the old tick's own size, so no
    tenant is worse off than before, and no tenant's backlog uses up another's
    reach. A **resume** (a `SENDING` row left by a run that died) is never
    deferred: it is never metered, so it cannot be held, and the tick is the
    only thing that finishes it. A held attempt also never loads the issue's
    image — its bytes are read only once the issue is claimed.
  - *The cadence.* `queueScheduledNewsletter`'s three gating reads (anything
    pending, the last issue sent, the library entries already used) are scoped
    to the default org, whose issues it queues. Unscoped, another tenant's held
    issue counted as "the previous cycle has not gone out yet".
  - *Visibility.* A due `SCHEDULED` issue that its band is holding carries a
    `quotaHold` object in the history (`GET /api/admin/newsletters`, computed by
    `newsletterQuotaHold()` with the dispatcher's own audience and meter) —
    only for an issue of the viewing admin's **own** tenant: the listing is not
    tenant-scoped yet, and the figures are that organization's broadcast usage.
    The composer renders it as an **On hold** line with the figures and the
    reset date. The first time a cron tick finds an issue held in a broadcast
    month, it writes one `newsletter.quota_hold` ActivityLog row (warning;
    detail is only `{ orgId, month }`, because the activity feed is
    installation-wide) and the tick mails the operator at `ALERT_EMAIL_TO` once,
    naming each newly held issue, its org and the figures (category
    `ops-alert`, Turkish, like the dead-letter alert). The ActivityLog row is
    the dedupe key, so later ticks stay quiet, and it is written before the
    mail, so the record exists even when the mail cannot leave.

  What an issue *means* is unchanged. Scoping an editorial issue per tenant
  with truthful `skipped` tallies, per-tenant child sends, or not metering
  operator-owned issues at all are the open options on #2335, and they are the
  maintainer's call.
- **A refusal DISARMS what the refusal armed.** `scheduledAt` for a *send now*
  is `new Date()`, so an issue left `SCHEDULED` after a 403 is due — the
  15-minute cron would mail, unattended, exactly the issue the admin was told
  had not been sent, and pressing Send again (the natural response to a
  refusal) would arm a second one that also delivers. So both send-now paths
  (`POST /api/admin/newsletters` with `action: 'send'`, and
  `POST /api/admin/newsletters/[id]/send`) put the row back to `DRAFT` with
  `scheduledAt` cleared when the quota refuses, and only for a row **they**
  armed in that request: an issue the admin had already scheduled for a date
  keeps that date, because that queueing was a human decision and the band will
  very likely have reset by then. The 403 carries `status` and `stillScheduled`
  so the composer can say which of the two happened. The content is always
  kept — throwing away what the admin just wrote because the meter is full
  would be its own kind of data loss.
- **A resume is never metered.** When `dispatchNewsletter` is called on an issue
  already in `SENDING` it is finishing a run the quota authorised once. Metering
  it again would not just be a second toll on one decision: `checkBroadcastQuota`
  derives usage from `NewsletterSend` rows in the window, which by then include
  this issue's own delivered half — so a large issue could meter itself over its
  own band and refuse. And because the refusal returns *before* the claim, a
  `SCHEDULED` issue is left as it was but a resumed one would be stranded in
  `SENDING`: half delivered, un-editable and un-cancellable, with the cron
  refusing it again on every tick.
- **Free core is never metered.** 1:1 messages, notifications,
  verification/invitation/reset mail, meeting invitations and reminders, weekly
  and mentor digests, dormant check-ins — none of them appear in
  `BROADCAST_EMAIL_CATEGORIES`, so none of them can be refused. Nor can the
  in-app half of an announcement (a bell notification is not mail, so an
  announcement sent without the e-mail box ticked spends nothing), nor **Send me
  a test copy** — one mail to the admin's own verified address, because making
  careful proofreading cost audience would be the wrong incentive.
  `e2e/broadcast-quota.spec.ts` asserts all of this with the band at 0.

It is a check, not a lock: two admins pressing Send in the same second can both
pass it and overshoot the band by at most the smaller of the two sends. Because
usage is derived from the rows that were actually written, the next check sees
the overshoot and refuses — which is a better trade than serialising every
broadcast behind a row lock for a limit whose purpose is a monthly average.

### Branding is resolved per recipient

One issue fans out across people who may belong to different organizations, so
the brand is resolved from **each recipient's** `orgId` (#1667) — their tenant's
name, logo and accent, exactly as every transactional template already does via
`emailBrand()`. A single `getOrgBranding()` hoisted out of the send loop would
be one query cheaper and would stamp whoever happened to be first onto everybody
else's copy.

`renderNewsletterFor({ orgId, brandCache })` takes a per-run
`NewsletterBrandCache` so the fan-out still costs one lookup per *tenant* rather
than one per recipient; the cache holds the in-flight promise, so the four
recipients the pool has open at once share one query. It is created per dispatch
run and never at module scope — branding edited between two issues has to show
up in the second one. A recipient with no org gets the product default, which is
what a single-tenant install has always sent.

The admin preview and **Send me a test** pass the requesting admin's own org, so
what they proofread is the brand their members will receive. The **archive**
(`/newsletters`) renders the issue's fields natively rather than the mail HTML
and therefore carries no brand header at all — which is the honest answer, since
an archive URL has no recipient. And nothing here rewrites a sent issue:
branding is applied at render time and never stored on the row, so an issue's
immutability is untouched.

Mail rides the **bulk** SMTP channel (`newsletter` is in `BULK_CATEGORIES`), so a
spam complaint about career tips can never drag the password-reset mail's
reputation down with it. Every message carries `List-Unsubscribe` and
`List-Unsubscribe-Post: List-Unsubscribe=One-Click`, which is what makes Gmail
and Outlook render their own native unsubscribe control.

### Schedules

The queued jobs `newsletter.dispatch` and `newsletter.queue` (`src/lib/jobs/schedules.ts`,
handlers in `src/jobs/platform.ts`, #1677). The handlers import `newsletterDispatch`, which
imports `emailService` — never the reverse.

| Cron | Job |
|------|-----|
| `*/15 * * * *` | dispatch every `SCHEDULED` issue whose time has come, and resume anything stuck in `SENDING`: untouched for five minutes, while a running send touches its issue every minute (#4506) |
| `0 6 * * *` | the cadence: queue the next unused library issue when enough time has passed |

The cadence **schedules, never sends** — for `newsletterSendHour` (default 09:00)
the same day, so a human always has the morning to read, edit or cancel what is
about to go out. Settings live in `SETTING_DEFAULTS` and are edited on
`/admin/newsletters`:

- `newsletterSchedule` — `off` (default) / `weekly` / `biweekly` / `monthly`
- `newsletterAudience` — who an auto-queued issue targets
- `newsletterSendHour` — `0`–`23`

The cadence runs for the default organization and for every live organization with a
`newsletterSchedule` row of its **own**; a global row starts nobody else's mail. A sales
organization is refused before anything else: mail to a lead is always an operator's decision.

Off by default on purpose: the library ships in the repo, but which day a real
audience gets mail is a decision for whoever owns that audience.

Both jobs are also runnable on demand by an admin:
`GET /api/cron?job=newsletters` and `GET /api/cron?job=newsletter-queue`.

## Unsubscribing

`notificationPrefs.newsletter` — its own category, so switching it off never
silences a message, a meeting reminder or a stage update. Two ways in, one
switch:

- **From the e-mail**: `/newsletter/unsubscribe?token=…`, no session. The token
  is an HMAC over the user id (`src/lib/newsletterTokens.ts`), the same
  construction as the re-engagement leave link, with **no expiry** — an issue
  read eight months later must still have a working unsubscribe. The page POSTs;
  the link itself is a GET, because link scanners prefetch every URL in a
  message and a mutating GET would unsubscribe people who never clicked.
- **From the archive**: `PUT /api/newsletter/subscription`, session-authenticated,
  for turning it back on.

Both merge the single key rather than replacing `notificationPrefs`
(`withNewsletterPref`) — that column holds ten other switches.

## Surfaces

| Path | Who |
|------|-----|
| `/admin/newsletters` | admin — library, composer, live preview, cadence, the record |
| `/newsletters` | any signed-in reader — the archive, audience-filtered |
| `/newsletter/unsubscribe` | public, token |

The composer's **preview** is rendered by `POST /api/admin/newsletters/preview`
through the same `renderNewsletterHtml` the dispatcher uses, and **Send me a
test** goes only to the requesting admin's own registered address. A preview
built by a second code path is a preview of nothing; a test send to a typed
address is an open relay.

The preview `<iframe>` carries an **empty `sandbox`** — no `allow-*` token, so
the mail HTML gets an opaque origin with script, forms and navigation all
disabled. `srcdoc` renders that HTML inside the admin's own page, and while
every value in it is escaped by the renderer, "our own renderer escapes it" is
one bug away from being false and the blast radius without the attribute is an
admin session. Mail clients do not run script either, so nothing is lost. An
e2e assertion pins the attribute, because losing it is silent — the preview
looks identical either way.

The e-mail body is hand-written table HTML with inline styles
(`src/lib/newsletterEmail.ts`) — Outlook renders with Word's engine and Gmail
strips `<style>`. The **archive renders the fields natively** instead of
embedding that HTML, which would fight both the app layout and dark mode.

### Why the composer shows no thumbnail

Picking a hero image shows its **name and size**, not a preview of it. A
thumbnail would mean `URL.createObjectURL(file)` reaching an `src` attribute,
and that flow — a DOM read (`input.files`) into a rendered URL — is CodeQL's
`js/xss-through-dom` (high). In substance it is a false positive: the browser
only ever mints `blob:` there. But neither a validating helper nor an inline
`startsWith('blob:')` guard is a barrier CodeQL accepts — both were checked
against the real query locally — so the choice was to remove the flow or to
suppress a high-severity alert in a repo that has never suppressed one.

The identical pattern is still live on main in `admin/announcements/page.tsx`
and `components/MessageThread.tsx`; those are pre-existing alerts, which is the
only reason they do not block a PR. If the thumbnail is wanted back, the
decision to make is about those three places together, not about this one.

The image itself is not invisible: it renders in the preview once the issue is
saved, through `/api/newsletters/[id]/image` — a URL built from the issue id,
with nothing DOM-derived in it.

## Privacy

`NewsletterSend.email` is PII. It cascades on a hard delete, but
`anonymizeUser` keeps the user row — so `forgetEmailLog()` in
`src/lib/accountErasure.ts` clears newsletter sends by address *and* id, exactly
as it does for `EmailLog` (#1211).

## Tests

`e2e/newsletter.spec.ts` (not `@smoke` — the PR gate stays small): a library
issue sends and records every recipient, a sent issue refuses deletion, an
unsubscribed reader is skipped by the next issue, and the public unsubscribe page
refuses a forged token.

No k6 scenario: every newsletter surface is authenticated, and `k6/` is
GET-only and never authenticated (see `docs/testing.md`).
