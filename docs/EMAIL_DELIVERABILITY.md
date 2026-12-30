# Email deliverability & inbound replies

This app's email is its backbone (invitations, verification, password reset,
reminders, digests, mentor↔mentee messages). Two things must work:

1. **Outbound** — our mail actually reaches inboxes (especially Gmail).
2. **Inbound** — a reply to a message email comes back into the app's Messages.

> **Mail did not move with the app (2026-09, #2166/#2197).** The application now
> runs on `interncrm.com`, but mail still belongs to the old `ersah.in` zone:
> outbound goes out over `s.ersah.in`, and `SMTP_FROM` / SPF / DKIM / DMARC are
> still the `crm.ersah.in` records described below. So the `ersah.in` names in
> this document are **mail** hostnames, not stale app URLs — leave them until
> the MX side is migrated. See `docs/server-migration.md` for the current state
> of inbound (the `reply@crm.ersah.in` mailbox went away with the old Plesk
> subdomain and the IMAP bridge is disabled).

## 1. The 550-5.7.26 error (SPF/DKIM)

```
550-5.7.26 Your email has been blocked because the sender is unauthenticated.
Gmail requires all senders to authenticate with either SPF or DKIM.
DKIM = did not pass   SPF [crm.ersah.in with ip 212.132.111.125] = did not pass
```

This is **not an application bug** — it's DNS/mail-server configuration for the
sending domain. Gmail (since Feb 2024) hard-rejects mail from a domain that
passes neither SPF nor DKIM. Fix all of the following on the domain that
`SMTP_FROM` uses (`noreply@crm.ersah.in`) — in the DNS zone and the Plesk mail
server:

- **SPF** (DNS TXT on `crm.ersah.in`): authorize the sending IP/host, e.g.
  `v=spf1 a mx ip4:212.132.111.125 ~all`. Exactly one SPF record.
- **DKIM**: enable DKIM in Plesk (**Mail → Mail Settings → sign outgoing mail
  with DKIM**), then publish the generated public key as the
  `default._domainkey.crm.ersah.in` TXT record. Verify the selector Plesk uses.
- **DMARC** (DNS TXT on `_dmarc.crm.ersah.in`): start monitoring, e.g.
  `v=DMARC1; p=none; rua=mailto:postmaster@ersah.in`.
- **PTR / reverse DNS**: the sending IP (`212.132.111.125`) should resolve back
  to the mail hostname, and that hostname's A record back to the IP.

DNS changes take up to a few hours to propagate.

## 2. How to test outbound health (free, reply-based)

Use the in-app probe: **Admin → Settings → Email deliverability**. It shows the
live SMTP connection status and lets you send a real test email to any address.
Point it at one of these free services:

- **`check-auth@verifier.port25.com`** — send an email; it **replies** with a
  full report: SPF, DKIM, DomainKeys and SpamAssassin results. No signup. The
  reply goes to the `SMTP_FROM` mailbox (`noreply@crm.ersah.in`) — read it there.
- **[mail-tester.com](https://www.mail-tester.com)** — it gives you a one-time
  address like `test-xxxx@srv1.mail-tester.com`; send to it, then open the page
  to see a 0–10 score with the exact SPF/DKIM/DMARC/content findings.
- **MxToolbox** `ping@tools.mxtoolbox.com` — replies with deliverability info.
- Or simply send to a personal **Gmail** address and check: it lands in the
  inbox (not spam), and "Show original" shows `SPF: PASS` and `DKIM: PASS`.

A quick CLI cross-check of the DNS records:

```bash
dig +short TXT crm.ersah.in            # SPF
dig +short TXT default._domainkey.crm.ersah.in   # DKIM
dig +short TXT _dmarc.crm.ersah.in     # DMARC
dig +short -x 212.132.111.125          # PTR
```

## 2b. When SPF/DKIM/DMARC all pass and mail *still* lands in spam

Authentication is a gate, not a reputation. Passing it stops the hard
`550-5.7.26` rejection in §1; it does **not** get you into the inbox. Those are
two different problems with two different fixes, and it is easy to spend days on
the first while suffering from the second.

**Audit of the sending domain (2026-08-09)** — everything in §1 is already
correct in production:

| Check | Value | Verdict |
|-------|-------|---------|
| SPF (`crm.ersah.in` TXT) | `v=spf1 a mx ip4:212.132.111.125 ~all` | ✅ present, single record |
| DKIM (`default._domainkey`) | RSA 2048 public key published | ✅ |
| DMARC (`_dmarc.crm.ersah.in`) | `v=DMARC1; p=none; rua=…` | ✅ (monitoring) |
| PTR | `212.132.111.125` → `s.ersah.in` → `212.132.111.125` | ✅ forward-confirmed |
| Spamhaus ZEN / Barracuda | not listed | ✅ clean |

So when mail from this box still lands in spam, the remaining variable is
**sender reputation**: a single small VPS IP that sends a handful of messages a
day has no sending history, and Gmail/Outlook treat an unknown low-volume IP
with suspicion no matter how well it authenticates. You cannot fix that with
DNS — reputation is earned by volume and engagement this deployment will never
have on its own.

### The fix: relay through a shared reputation pool

Send through an ESP instead of straight from the Plesk box. Their pools carry
years of accumulated reputation, and this app talks plain SMTP
(`nodemailer`, `src/services/emailService.ts`), so it is an **env-var change
with no code**: point `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` at
the provider and leave `SMTP_FROM` as the `crm.ersah.in` address.

Free tiers, as of 2026-08 (verified against the providers' own pricing pages):

| Provider | Free tier | Daily cap | Paid entry | Notes |
|----------|-----------|-----------|------------|-------|
| **Brevo** | 300/day, no expiry, no card | 300/day (campaigns **+** transactional share one budget) | ~$25/mo for 40k | Best fit here: the cap is far above this app's volume |
| Resend | 3,000/month | **100/day** | $20/mo for 50k | SMTP relay on every tier, 1 domain on free |
| Amazon SES | 3,000/mo for the first 12 months | — | $0.10 per 1,000 | Cheapest at scale, but starts in a sandbox that needs a production-access request |
| MailerSend | 500/month (the old 3,000 tier became a paid $7/mo plan in Dec 2025) | 100/day | $7/mo | No longer competitive on the free tier |

**Recommendation: Brevo's free tier.** 300/day comfortably covers this
deployment, it costs nothing, and the switch is four env vars.

### Migration checklist (Brevo)

**Order matters: DNS first, env vars second.** Steps 1–3 are DNS and were all
verified live on 2026-08-09, so the remaining work is step 4 onwards. Re-run
`./infra/check-mail-dns.sh` before flipping the relay on any future domain.

1. **Brevo code** (proves you own the domain). A TXT record on `crm.ersah.in`:
   `brevo-code:<your code>`.
   ✅ *Live as of 2026-08-09.*

2. **DKIM** — this is the one that actually authenticates the mail, and it is
   **mandatory**. Brevo publishes it as a **pair of CNAMEs** on the `brevo1` and
   `brevo2` selectors (not a TXT on `brevo._domainkey`, which is what most
   third-party guides describe — check the selector before concluding it is
   missing).
   ✅ *Live as of 2026-08-09:*
   ```
   brevo1._domainkey → b1.crm-ersah-in.dkim.brevo.com → brevo17.dkim.brevo.com  (k=rsa;p=…)
   brevo2._domainkey → b2.crm-ersah-in.dkim.brevo.com → brevo18.dkim.brevo.com  (k=rsa;p=…)
   ```
   The Plesk box keeps its own `default._domainkey` TXT — that one signs mail
   sent directly from the server and stays in place.

   Check the whole picture with `./infra/check-mail-dns.sh`, which probes every
   selector in both record types and exits non-zero while DKIM is missing.

3. **SPF — leave it alone.** `include:spf.brevo.com` is **not required** and
   should not be added: Brevo owns the Envelope Sender (Return-Path), so SPF is
   evaluated against *Brevo's* domain, not ours. DMARC alignment for
   `crm.ersah.in` therefore comes from **DKIM**, which is why step 2 is the
   blocker. An unnecessary `include:` only burns one of SPF's 10 DNS lookups.
   The existing record stays exactly as it is, since the Plesk box still sends
   nothing-else mail and still needs to be authorized:
   `v=spf1 a mx ip4:212.132.111.125 ~all`

> ⚠️ **Never switch `SMTP_HOST` before DKIM resolves** (satisfied here, but it
> is the rule for any future domain). Sending `From: noreply@crm.ersah.in`
> through a relay while the domain is only half-authenticated means the message
> carries no signature aligned with our domain — the relay may refuse it or
> rewrite the sender, and whatever does get out authenticates *worse* than what
> the Plesk box sends today. `check-mail-dns.sh` exits non-zero exactly in that
> state so it can gate the change.

4. Once `dig` returns the DKIM record, set the env vars in
   `/etc/internship-crm/prod.env`:
   ```bash
   SMTP_HOST=smtp-relay.brevo.com
   SMTP_PORT=587
   SMTP_USER=<the SMTP login from Brevo → SMTP & API>   # not the account email
   SMTP_PASS=<the SMTP key from that same screen>       # not the account password
   SMTP_FROM=noreply@crm.ersah.in                       # unchanged
   ```
   Port 587 is STARTTLS; `secure` is derived from the port (`=== 465`) in
   `emailService.ts`, so neither port needs a code change.

5. Redeploy (or restart the container so it re-reads the env file) and confirm
   at **Admin → Settings → Email health**: the SMTP status line goes green and
   the delivery log (§2c) starts recording `SENT`.

6. Verify placement: send to a `mail-tester.com` address (expect 9–10/10) and
   to a real Gmail account — "Show original" should read `SPF: PASS`,
   `DKIM: PASS` with `d=crm.ersah.in`, and `DMARC: PASS`.

> ⚠️ **The inbound reply bridge is unaffected.** Replies arrive over IMAP on the
> Plesk `reply@crm.ersah.in` mailbox (§3); only *outbound* moves to the relay.
> Brevo forwards the `Reply-To` header unchanged, so `reply+<token>@…` keeps
> routing replies back into Messages. Do not change `INBOUND_*`.

> Keep `p=none` in DMARC until the relay has been live for a week and the `rua`
> reports show Brevo passing alignment; only then consider `p=quarantine`.

### Two channels: don't let digests eat the relay's quota

A relay's free tier meters everything, and Brevo's 300/day is **shared between
campaigns and transactional mail**. This app's own scheduled traffic is not
small — the hourly unread digest (`:20`), daily interaction/stage/retention
reminders and company-need alerts (09:00), the daily activity digest (07:30),
meeting reminders every 15 minutes, the weekly mentor digest and analytics
report, plus an announcement that fans out to *every* user at once. None of it
is urgent, and all of it would compete with the one mail that actually matters:
the verification link someone is waiting on.

So outbound mail is split by `category` (`src/services/emailService.ts`):

| Channel | Env | Carries | Where it should point |
|---------|-----|---------|-----------------------|
| **primary** | `SMTP_*` | `verification`, `invitation`, `password-reset`, `message`, `mentor-direct`, `test`, the mentorship/meeting/offer lifecycle mail, the inbound-request mail, **and anything uncategorised** | the relay (Brevo) |
| **bulk** | `SMTP_BULK_*` | every category of a group flagged `bulk: true` — the digests, the reminder families, `analytics-report`, `company-need-alert`, `announcement`, `re-engagement` — plus `retention-reminder` | our own Plesk server |

The bulk column is no longer a hand-written list. It is **derived** from the
e-mail groups (§2d): `BULK_CATEGORIES = BULK_GROUP_CATEGORIES ∪
{'retention-reminder'}`. The hand-maintained set it replaced had already drifted
from the taxonomy — `document-reminder` and `weekly-report` were automated
volume riding the transactional relay — so "which mail is a blast?" is now
answered in exactly one place, `src/lib/emailGroups.ts`.

`retention-reminder` is the single union'd exception, and it is worth
understanding because it looks like a bug: it belongs to an **essential** group
(a legally required notice, never unsubscribable, no footer) yet rides the bulk
relay. Which transport carries a mail is a *deliverability* decision; whether a
person may opt out of it is a *consent* decision. They are allowed to disagree.

Two further deliberate choices:

- **Uncategorised mail stays on the primary channel.** Silently downgrading the
  deliverability of a call site nobody has classified yet is the sort of
  regression that only surfaces when it costs a user. New bulk senders opt in
  by passing a category; nothing opts in by accident.
- **`SMTP_BULK_HOST` unset ⇒ one channel.** Preview and topic environments need
  no extra configuration, and the behaviour is exactly what it was before.

**Use a different From domain for bulk.** `SMTP_BULK_FROM=noreply@ersah.in`
keeps the two reputations independent: a digest someone marks as spam then
cannot drag down the password-reset mail signed by `crm.ersah.in`. The bulk
domain needs its own SPF/DKIM/DMARC — `ersah.in` already has all three plus the
shared PTR, confirmed with `./infra/check-mail-dns.sh ersah.in`.

Both channels' health, and a 24-hour per-channel and per-category count, are on
the **Admin → Settings → Email health** panel — so "are we near the 300/day
cap?" and "which job is spending it?" are answerable without touching the
server. `EmailLog.transport` records which channel carried each message.

## 2c. Did the mail actually go out? (`EmailLog`)

`sendEmail()` records every attempt (#1194): recipient, subject, category,
`SENT` / `FAILED` / `SKIPPED`, and the error. Read it at **Admin → Settings →
Email health** or `GET /api/admin/email-log`. **Super admins only** (#2635):
the log is installation-wide, since `EmailLog` has no `orgId`, so a tenant admin
gets a 403 and the settings page leaves the section out.

This exists because the failure mode it covers is invisible otherwise: the
function used to `return` silently when `SMTP_USER` was unset, and most callers
swallow send errors, so a broken pipeline looked exactly like a batch of users
who ignored their messages. Read the statuses as:

- **A wall of `SKIPPED`** — SMTP is not configured on this environment. The mail
  was never attempted.
- **`FAILED` with a 5xx string** — the server rejected it. `550-5.7.26` is the
  authentication problem in §1; other 5xx are usually reputation or content.
- **All `SENT`, and people still do not answer** — delivery is working and the
  problem is placement (spam folder) or genuinely no reply. `SENT` means our
  SMTP server accepted the message, **not** that it reached an inbox.
- **`SKIPPED` with `Unsubscribed: <group>`** — the central check in `sendEmail()`
  suppressed it. Note what this status cannot tell you: "records every attempt"
  means every call that *reaches* `sendEmail()`. A recipient filtered out by a
  call-site guard — which is how the scheduled jobs and the announcement
  broadcast handle their bulk groups — never becomes an attempt and leaves **no
  row at all**. See §2d, *The audit row is not the guarantee*.

The body is deliberately not stored — metadata only.

**Retention.** Rows hold a recipient address, so the log is covered by the same
discipline as the rest of the personal data:

- a daily job prunes anything older than `EMAIL_LOG_RETENTION_DAYS` (90) —
  `pruneEmailLog()`, batched, and since #1678 an entry in the product's one
  retention registry (`src/lib/retentionEntries.ts`, 03:20 UTC) rather than a
  line inside the 09:00 mail tick. The window is unchanged and stays a product
  decision with no operator setting; see `docs/pii-access-lifecycle.md`;
- account erasure clears the address explicitly (`src/lib/accountErasure.ts`).
  The log is keyed by address rather than by a relation, so **nothing cascades
  to it** — without that call an erased person's address outlives their account.

Add both whenever a new log-like table starts holding addresses.

## 2d. E-mail groups, unsubscribe and the `List-*` headers

Gmail and Yahoo require a working one-click unsubscribe on bulk mail, and the
older per-feature opt-out could not provide one: the eleven keys in
`src/lib/notificationPrefs.ts` gate *in-app* notifications, they grew
per-feature rather than per-kind (`mentorship` silenced an offer letter,
`digest` silenced a KPI report), and nine of the 41 send sites had no per-user
switch at all. Somebody who only wanted the automated meeting reminders to stop
had to switch off e-mail entirely — which also stopped their password reset.

### The taxonomy

`src/lib/emailGroups.ts` is the single source of truth. Twelve groups, each one
a kind of mail a reasonable person would describe the same way; **every
`sendEmail` category belongs to exactly one group** (the module throws at import
time if a category is claimed twice, because "which switch turns this mail off?"
has to have one answer).

| Group | Essential | Bulk | Carries |
|-------|-----------|------|---------|
| `account_security` | **yes** | no¹ | verification, password reset, invitation, account, security, ops alerts, retention notices |
| `direct_messages` | no | no | a human wrote to you — in-app message mirror, mentor's direct mail |
| `mentorship_lifecycle` | no | no | requests, decisions, assignments, mentor applications, goals |
| `pipeline_updates` | no | no | stage moves, offers sent/decided, outcome letters |
| `meeting_invites` | no | no | a specific meeting: invitation, request, its answer |
| `meeting_reminders` | no | **yes** | "starts soon" mail, including project series |
| `task_reminders` | no | **yes** | interaction logs, stage deadlines, weekly reports, missing documents |
| `digests` | no | **yes** | unread-message, daily-activity, weekly-mentor roll-ups |
| `reports_analytics` | no | **yes** | scheduled analytics/KPI reports |
| `opportunities` | no | **yes** | company-need matches |
| `inbound_requests` | no | no | public contact form, company inquiry, project join request |
| `announcements` | no | **yes** | broadcasts, product news, re-engagement nudges |

¹ except `retention-reminder`, the documented transport/consent split above.

**Essential means essential.** `account_security` ignores every switch including
the master `emailNotifications` one, carries **no** footer and **no** `List-*`
headers. Advertising an opt-out on a password reset invites people to switch off
the mail they cannot function without, and an opt-out we would not honour is
worse than none at all.

Preferences live in the **existing** `User.notificationPrefs` JSON column under
prefixed keys (`email:digests`) — no schema change, no migration. The prefix is
what makes that safe: the same blob holds the eleven legacy keys, and a bare
`digests` key would have collided with the legacy `digest` family. Resolution is
six ordered rules in `emailGroupAllowed()`; the two that matter operationally
are that a legacy in-app opt-out still suppresses the group it used to (nobody
is silently re-subscribed by this feature shipping), and that an explicit new
opt-**in** beats a stale legacy opt-out (the user just told us so in the new UI).

### Enforcement is central, not per call site

`sendEmail()` does the check itself, from `category` + `userId`:

```
userId + category → group → may we send? → footer + List-* headers
```

The per-call-site `emailAllowed(...) && emailGroupAllowedForCategory(...)`
guards stay, but they are an **optimisation** — several scheduled jobs return an
`{ emailed: n }` counter that e2e specs assert, and it has to be truthful, so the
guard has to run before the counter moves. The *guarantee* is the one in
`sendEmail()`, because there are 41 send sites and the next one somebody adds
will forget. It sits deliberately **ahead** of the demo-mode and SMTP
short-circuits, so the promise holds on every environment.

**A mail is only unsubscribable when `sendEmail` is given a `userId`.** No
`userId` ⇒ no preference to read, no token to mint, no footer, no headers. That
is correct for a recipient who is not a `User` row (an invitee who has not
registered, a mentor applicant, `ALERT_EMAIL_TO`, an operator-typed test
address) — and it is also the trap: the parameter is *optional*, so a new call
site that forgets it type-checks cleanly and ships mail with no opt-out at all.
`e2e/email-groups-footer.unit.spec.ts` scans the source for `category:` literals
to catch the neighbouring mistake (a category with no group), but the missing
`userId` is only caught by review. **Pass the recipient's id — and check it is
the *recipient's*, not the actor's.** Half of these send sites have both in
scope, and swapping them still delivers the mail, just with somebody else's
unsubscribe token in it.

### Every honoured opt-out leaves a row (#2054)

When `sendEmail()` suppresses a mail it writes a `SKIPPED` `EmailLog` row whose
error reads `Unsubscribed: <group>`. Until #2054 that row only existed on send
sites with no call-site guard: the five bulk paths — `sendWeeklyMentorDigests`,
`sendDailyActivityDigests`, `checkRequisitionMatches`, the report-subscription
job (which replaced `sendWeeklyAnalyticsReport`, #1905) and
`POST /api/admin/announcements` — filtered the opted-out recipient out *before*
`sendEmail()`, so the people who mattered most left no trace at all.

**The decision is taken.** Each of those five paths keeps its own guard (it reads
the preference row the job already holds, and for the digests the legacy
in-app category as well as the group), and where the guard says "no" it now
writes the same row the central check would: `recordOptOuts()` in
`src/services/emailService.ts`, `SKIPPED` + `Unsubscribed: <group>`, one insert
per person and one `createMany` for a whole announcement. What it cost:

- **No extra `User` read.** The option costed here before — dropping the guards
  and letting `sendEmail()` re-read preferences one recipient at a time — would
  also have rendered a digest for every suppressed person (several queries
  each). Recording from the row already in hand costs one insert and reads
  nothing.
- **The counters keep their meaning.** `sent` / `emailed` / `alerts` still count
  mail that went out; each job now also returns `skipped` (and the announcement
  response carries `skipped`), so the e2e specs that assert the old counters are
  unchanged.

So **Admin → Settings → Email health → Honoured opt-outs** answers "show me this
person's opt-out was honoured on this send": a per-group and per-category
breakdown for a window, and a lookup by address (`GET /api/admin/email-log`
`?suppressed=1&days=N&to=…`, super-admin only like the rest of the log).

**Erasure removes the proof with the person.** `forgetEmailLog`
(`src/lib/accountErasure.ts`) deletes `EmailLog` rows by address, these
included. That is correct — the right to erasure outranks our audit trail — and
it means the proof exists for exactly as long as the person's other data does.

What else is on record for an opted-out user: the current `notificationPrefs`
value, and the `ActivityLog` opt-out row from whichever surface they used
(below).

### The links and the headers

Every non-essential mail to a known user gets a footer with two links and the
RFC 8058 headers:

| Header | Value | On which mail |
|--------|-------|---------------|
| `List-Unsubscribe` | `<https://…/api/unsubscribe/one-click?t=…>` (plus `<mailto:…>` when configured) | every non-essential mail |
| `List-Unsubscribe-Post` | `List-Unsubscribe=One-Click` | every non-essential mail |
| `List-Id` / `Precedence: bulk` / `Auto-Submitted` / `X-Auto-Response-Suppress` | — | **bulk groups only** |

The list markers are bulk-only on purpose: a 1:1 notification is not a list, and
`Precedence: bulk` on the primary channel is a negative signal on exactly the
reputation the two-transport split exists to protect. Those mails also often
expect a reply through the `reply+` address, which auto-response suppression
would interfere with.

Two implementation details that are not obvious and will bite anyone editing
this:

- **Do not use nodemailer's `list:` option.** Its `_formatListUrl` mangles
  `list: { 'unsubscribe-post': … }` into `<http://List-Unsubscribe=One-Click>`.
  Raw `headers` pass ASCII through verbatim, which is what RFC 8058 needs.
- **The footer must stay one line.** `htmlToText()`'s anchor regex has no `s`
  flag, so an `<a>` broken across lines loses its URL from the `text/plain`
  part entirely — Gmail wants the visible opt-out in *both* MIME parts. It also
  gets injected *inside* a `white-space:pre-wrap` wrapper on the outcome mail,
  where newlines would render as blank lines.

### The flow

| Surface | Method | Who calls it |
|---------|--------|--------------|
| `/u/<token>` | GET (page), mutates from the browser | a human clicking the footer link |
| `POST /api/unsubscribe` | POST | that page, on mount and for Undo |
| `POST /api/unsubscribe/one-click?t=…` | POST | Gmail / Apple Mail / Outlook |
| `GET /api/unsubscribe/one-click?t=…` | 302 → `/u/<token>` | link scanners (inert) |
| `GET`/`POST /api/unsubscribe/prefs` | JSON | the inline preference centre |
| `/account` | session | the twelve switches for a signed-in user |

**The signed token is the only credential**, and there must never be a session
check in `src/app/api/unsubscribe/**`: the link only ever reaches the person it
is about (it arrives at that user's own registered address), the token cannot be
guessed or re-pointed, and it can do exactly one thing — change that user's own
notification preferences, reversibly. Demanding a password before somebody may
stop being mailed is how you earn a spam complaint instead of an opt-out, and
Gmail's RFC 8058 client cannot sign in at all. The paths are allowlisted in
`src/middleware.ts` for the same reason.

**Why the page mutates from the browser and the one-click route is POST-only:**
mail clients and corporate link scanners (Outlook Safe Links, AV gateways) fetch
every URL in a message on arrival. A mutating GET would unsubscribe people who
never clicked. Scanners run no scripts, and they do not POST — so `GET` on the
one-click route only redirects a human to the page. Same rationale as `/m/<token>`.

**The tokens never expire** (`src/lib/unsubscribeToken.ts`). An opt-out link has
to work when the mail is opened two years later, out of an archive, by someone
who has finally had enough. "Your unsubscribe link has expired" is the kind of
sentence that ends up in a screenshot.

### Operational notes

- **`UNSUBSCRIBE_MAILTO` is optional and is only advertised when set.** The
  `mailto:` form of `List-Unsubscribe` is emitted only if that variable holds an
  address, because `src/services/inboundMailBridge.ts` + `routeInboundEmail`
  understand `reply+<token>@` and **nothing else** — they would black-hole an
  unsubscribe message. An opt-out address nobody processes is a compliance
  failure, not a courtesy, so the header entry is omitted rather than emitted
  empty. Set it only once something actually drains that mailbox and acts on it.
- Opt-outs are written to `ActivityLog` (`email.unsubscribe` /
  `email.resubscribe`, with `one-click (RFC 8058)` in `detail` when a provider
  did it). An opt-out that leaves no row cannot be proved to a recipient who
  says they asked twice. **A switch flipped on `/account` goes through
  `PUT /api/profile`**, not through the token routes — it writes the same two
  actions with `detail` naming the keys that moved
  (`via=/account off=email:digests`), so one query over those two actions covers
  all four surfaces. It used to log a bare `profile.update`, which recorded that
  *something* in the profile changed and nothing about which mail stopped. The
  delta is deliberately keys-only and self-truncating: `ActivityLog.detail` is
  `VARCHAR(191)` and an oversized value is lost to P2000 (#1268).
- A suppressed mail is a `SKIPPED` `EmailLog` row with `Unsubscribed: <group>`
  on **Admin → Settings → Email health** — **only on the paths with no
  call-site guard**. For the scheduled jobs and the announcement broadcast there
  is no row of any kind; see *The audit row is not the guarantee* above before
  going looking for one.
- Adding a category: put it in a group in `src/lib/emailGroups.ts` in the same
  PR. An unmapped category fails **open** (it sends, ungated, with no footer) —
  the fail-safe direction, but it means the gap is silent.

## 2e. Bounces and complaints → the suppression list (#1692)

`EmailLog.SENT` means "the relay took it", never "it arrived". This is the loop
that closes the gap: the provider tells us when a mailbox bounced a message or
the person reported it as spam, the address is **suppressed**, and nothing is
sent to it again until an admin deliberately delists it.

### The pieces

| Piece | Where |
|-------|-------|
| Rules (pure, unit-tested) | `src/lib/emailSuppressionRule.ts`, `scripts/test/email-suppression.test.mjs` |
| The only writer / reader | `src/lib/emailSuppression.ts` |
| Provider webhook | `POST /api/webhooks/email/[provider]` (`brevo`, `generic`) |
| Enforcement | `prepareEmail()` in `src/services/emailService.ts`, and again in the queue's drain (`src/lib/mailOutbox.ts`) |
| Admin list + delist | Admin → Settings → Email deliverability → **Suppressions** tab (`/api/admin/email-suppressions`) |
| Tables | `EmailSuppression` (one row per address), `EmailDeliveryEvent` (one row per provider event) |

### The policy

- A **hard bounce** (Brevo `hard_bounce`, `invalid_email`) suppresses at once.
- A **complaint** (Brevo `spam`) suppresses at once **and** turns off
  `emailNotifications` on every account the address holds, in every world —
  "I marked you as spam" is an unsubscribe with feeling. Delisting does not turn
  it back on; that is the person's own switch.
- A **soft bounce** (a full mailbox) suppresses only after
  `SOFT_BOUNCE_THRESHOLD` (3) inside `SOFT_BOUNCE_WINDOW_DAYS` (7). One full
  mailbox is temporary; suppressing on it would lose a real recipient. Bounces
  from before a delist do not count again.
- Brevo `blocked` and every non-address event (delivered, opened, …) are
  acknowledged and ignored.
- An address is stored and matched **trimmed and lower-cased** — a suppression
  that misses on case is not a suppression.
- A stored reason only moves up (complaint > hard bounce > repeated soft); a new
  bounce after a delist re-arms the same row.

### Why it silences essential mail too

Every other "do not mail" rule stops at the essential groups (`account_security`,
the DOI `consent` mail): no preference, quiet hour or unsubscribe can silence a
password reset. A suppression is the one exception, on purpose. It is not a
choice about *which* mail somebody wants; it is the mailbox saying the address
does not exist, or the person telling their provider we are spam. A reset sent to
a dead mailbox reaches nobody and only adds a bounce to the sending domain every
tenant shares. So the send is recorded `SKIPPED` with `Suppressed: <REASON>`,
nothing is queued or drafted, and `sendEmail()` answers `SKIPPED` — every route
that reports `emailSent` therefore says `false` (#1431), never a pretend success.
The suppression check sits *before* the opt-out gate, the outbound-approval hook
and the queue. A lookup that fails sends (fail open), like the preference read.

### Not tenant-scoped — the one knowing exception

`EmailSuppression` has no `orgId`: sender reputation belongs to the sending
domain, and the domain is shared. The admin screen applies the mail queue's scope
instead (`queueScopeFor()`): a super admin sees the addresses held by an account
of their world (and, in the default world, addresses no account holds); the
default organization's ADMIN sees its own users' addresses; any other admin gets
403, and a row outside the caller's scope is 404. A delist needs a reason
(3–500 chars), a complaint additionally `confirm: true`; the actor, time and
reason are on the row and on an `email.suppression_released` ActivityLog line.

### Pointing the provider at the webhook

1. Set `EMAIL_WEBHOOK_SECRET` (a long random string) in the server env. Without
   it the endpoint answers **401 to everything in production** (fail closed —
   the #870 rule); dev and CI accept unauthenticated calls only when it is unset.
2. Brevo → *Transactional → Settings → Webhooks → Add a webhook*:
   - URL: `https://<app host>/api/webhooks/email/brevo`
   - Events: *Hard bounce*, *Soft bounce*, *Spam*, *Invalid email* (others are
     harmless but ignored).
   - Authentication: *Token* (sent as `Authorization: Bearer <secret>`) or
     *Basic* with the secret as the password. `X-Webhook-Secret: <secret>` works
     for any other provider.
3. Any other relay: template its webhook to the generic shape at
   `/api/webhooks/email/generic` — `{ "id", "email", "type": "bounce" | "complaint",
   "hard"?: boolean, "detail"?: string }`, one object, a list, or `{ "events": [...] }`
   (≤ 100 per request).

The webhook is rate-limited (600/min per IP), idempotent on the provider's event
id (Brevo sends none, so a sha256 of event + address + message id + time stands
in), answers 500 on a database error so the provider retries, and makes no
outbound call. Events are kept 30 days (retention key `emailDeliveryEvent`) —
long enough for retries and the soft-bounce window; the suppression row itself
is the record.

Not done here: an `email.bounced` / `email.complained` domain event. The outbox
(#1680) does not exist yet; when it does, `ingestDeliveryEvents()` is where to
emit it.

## 3. Inbound replies → Messages

The full round trip is in place:

- Outgoing message emails set
  `Reply-To: reply+<relationId>~<recipientUserId>.<sig>@<INBOUND_EMAIL_DOMAIN>`
  (`src/lib/replyToken.ts`). The token is an HMAC, so it can't be forged, and it
  names both the thread and the person the notification was sent to.
- `src/lib/inboundEmail.ts` (`routeInboundEmail`) verifies the token, works out
  who wrote the mail, then stores a `Message` (`channel: EMAIL`) and notifies the
  other party — so it appears under **/messages/<relationId>**.

### How the writer is identified

Two signals, in order:

1. **`From` matches a participant's account email** — the strong signal.
2. **Otherwise, the recipient named in the signed token**, provided that user is a
   participant of the thread. This is the common case in practice: people forward
   work mail to a personal account and reply with *that* identity, so `From` is
   not the address on their profile, and matching only on `From` silently dropped
   those replies.

Honouring the token is not a weakening: it is delivered only to that user's own
registered address, and anyone holding the mail could already take the account
over via a password reset. The residual exposure is a *forwarded* notification —
whoever receives the forward can post as the original recipient. Attribution via
the token (rather than `From`) is logged.

Tokens minted before this carried a bare `relationId`; they still verify and fall
back to signal 1 only.
- Two entry points feed that one routing function:
  - **`POST /api/inbound-email`** accepts `{ to, from, text, messageId? }` (+ an
    `x-inbound-secret` header when `INBOUND_SECRET` is set) — for a provider
    inbound-parse webhook (SendGrid, Mailgun, Postmark) or a manual replay.
  - **The IMAP mail bridge** (`src/services/inboundMailBridge.ts`), started at
    server boot from `src/instrumentation.ts`. It polls the reply mailbox every
    `INBOUND_IMAP_POLL_SECONDS` (default 60), parses each unseen mail with
    `mailparser`, and routes it. This is what runs in production today.

Only the message's `Message-ID` makes delivery idempotent: IMAP is
at-least-once (a crash between storing the reply and setting `\Seen` replays the
mail), so `Message.inboundMessageId` is `@unique` and a replay is a no-op.

### How the production mailbox is wired (Plesk, `s.ersah.in`)

Postfix runs with `recipient_delimiter = +`, so mail to
`reply+<token>@crm.ersah.in` is delivered to the **`reply@crm.ersah.in`**
mailbox, which the bridge drains over IMAPS (`s.ersah.in:993`). `crm.ersah.in`
also has a catch-all to `m@ersah.in`; the dedicated `reply@` mailbox takes
precedence over it, which keeps reply traffic out of a personal inbox.

> ⚠️ The bridge starts **only when `INBOUND_IMAP_HOST`/`USER`/`PASS` are all
> set**, and those live solely in `/etc/internship-crm/prod.env`. Do not add them
> to the preview or topic env: two pollers on one mailbox race over the `\Seen`
> flag. `INBOUND_IMAP_ENABLED=0` disables it without removing the credentials.

Replies only work on **mentorship threads** — conversation/group chats
deliberately ship without a `Reply-To`, since the token is relation-scoped
(`src/app/api/messages/route.ts`).

To test the endpoint directly once a relation exists (token from `replyAddress()`):

```bash
curl -X POST https://interncrm.com/api/inbound-email \
  -H 'content-type: application/json' \
  -H "x-inbound-secret: $INBOUND_SECRET" \
  -d '{"to":"reply+<relationId>.<sig>@crm.ersah.in","from":"mentee@example.com","text":"Test reply"}'
```

A `{ ok: true, created: true }` response means the message was threaded; open
`/messages/<relationId>` to see it.

## 4. Scheduled jobs (reminders & digests)

Every schedule is a queued job declared in `src/lib/jobs/schedules.ts` (#1677,
`docs/job-worker.md`): the dormancy sweep, which then enqueues the check-ins and
the mentor-interaction reminders, plus the stage-deadline and retention reminders and
company-need alerts (daily 09:00), meeting reminders (every 15 min, firing
45–60 min ahead), the daily activity digest (07:30), the hourly unread-message
digest (:20), the weekly mentor digest (Mondays 08:00) and the rest. Each runs
as a handler in `src/jobs/` with retries and a `JobRun` row.

The scheduler is started at boot by `src/instrumentation.ts`, which POSTs
`/api/cron/start` — the same edge-runtime workaround as the mail bridge, and
deferred onto a timer because `register()` resolves before the server accepts
connections. `GET /api/cron` still runs every job once — for a **super admin**:
the batch and the platform-wide named jobs sweep every tenant, so a tenant ADMIN
gets a 403 there and may run only the jobs scoped to their own org (#1575).

> ⚠️ **`CRON_SECRET` belongs in production only.** These jobs email real people,
> and the preview DB is shared with every topic env holding the same addresses —
> a scheduler there would mail real users. `CRON_ENABLED=0` stops it without
> removing the secret.

`prisma/backfill-cron-baseline.mjs` (run by `deploy-prod.sh`) is a **one-shot**
baseline: several jobs are "everything not yet marked" queries — the unread
digest has no lower bound on message age — so without it the first tick mails out
the whole backlog. It records `Setting['cronBaselineAt']` and self-skips
afterwards; do not make it run every deploy, or it will mark newly stale work as
handled and suppress the reminders permanently.

## Relevant env

| Var | Purpose |
|-----|---------|
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | Outbound SMTP |
| `UNSUBSCRIBE_MAILTO` | Optional `mailto:` in `List-Unsubscribe`. Advertised only when set — nothing drains that mailbox by default (§2d) |
| `INBOUND_EMAIL_DOMAIN` | Domain in the generated `reply+…@` address |
| `INBOUND_SECRET` | Shared secret the inbound webhook checks (`x-inbound-secret`) |
| `EMAIL_WEBHOOK_SECRET` | Shared secret the bounce/complaint webhook checks (§2e); required in production |
| `INBOUND_IMAP_HOST` / `INBOUND_IMAP_PORT` / `INBOUND_IMAP_USER` / `INBOUND_IMAP_PASS` | Reply mailbox the bridge drains (production only) |
| `INBOUND_IMAP_MAILBOX` / `INBOUND_IMAP_POLL_SECONDS` | Folder (default `INBOX`) and poll interval (default 60s, min 30) |
| `INBOUND_IMAP_ENABLED` | Set to `0` to stop the bridge while keeping the credentials |
| `CRON_SECRET` | Registers the scheduled jobs at boot (production only) |
| `CRON_ENABLED` | Set to `0` to stop the schedules while keeping the secret |

## Tenant mail identity (#1670)

`Organization.mailFromAddress`, `mailFromName`, `mailReplyTo` and
`mailDomainVerifiedAt` are nullable. `src/lib/orgMailIdentityRule.ts` resolves
identity independently of channel selection. A tenant From is enabled only when:

- the separate, server-owned `mailDomainVerifiedAt` proof exists;
- the current domain-ownership source (`publicHost` + `publicHostVerifiedAt`)
  is verified, and mail proof does not predate that ownership proof;
- the bare From address is valid and its domain matches that host exactly.

Web-host ownership alone is **not mail verification**. There is no inferred parent
or subdomain match. Invalid stored Reply-To or display-name control characters
also fail closed. Missing proof, lookup failure or invalid fields use the exact
existing platform SMTP identity fallback. A verified sender uses `mailFromName`,
then `brandName`, then the platform name. The future DNS verification workflow
(#1672) must establish mail proof; this change does not query DNS or provide a
verification wizard or a route that can stamp proof.

The existing organization settings PATCH validates bare RFC-shaped addresses and
requires From/Reply-To domains to match the verified ownership source. Empty or
null fields clear settings. Clients cannot set `mailDomainVerifiedAt`; creation
cannot supply these settings before ownership exists. Changing/clearing a host
through `prisma/set-public-host.mjs` invalidates mail proof too.

Caller-supplied explicit Reply-To always wins. Otherwise an active tenant's
`mailReplyTo` is used; absent tenant Reply-To preserves the platform behavior
(no extra Reply-To header). Primary/bulk routing and SMTP configuration are
unchanged. Queue/approval envelopes carry identity context, and verification is
read again immediately before transmission, including after transport failover,
so revoked proof cannot authorize an already-prepared tenant sender. The saved
platform fallback preserves the original platform display name and address for
that channel. Existing envelopes without identity context retain their existing
platform headers.

Both admin email-health GET payloads expose the session organization's resolved
identity, verification timestamp/domain and active/fallback state, under the
existing server-side `mail.read` authorization. They expose no SMTP credentials
or proof token. Identity tests inject a recording transport; they send no SMTP.
