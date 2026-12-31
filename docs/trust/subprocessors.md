# Subprocessor register

**Last updated: 2026-12-30**

Every third party this codebase can send data to, why, and what it receives.

The register is derived from `.env.example` — the complete set of outbound
integrations the app knows how to configure — plus the one embed that is
hardcoded rather than env-configured (row 12). Nothing here is aspirational: if
a row exists, the code path exists; if a row says *optional*, leaving the
variable unset keeps that path dormant.

The customer-facing rendering of this table is [`/trust`](../../src/app/trust/page.tsx),
fed from the typed module [`src/lib/trust.ts`](../../src/lib/trust.ts). **That module is
the source of truth for the page**; this file is the prose register, and the two
are changed together.

## How to read "Optional per deployment"

- **Required** — the app cannot run its core flows without it.
- **Optional** — the integration is inert until its environment variables are
  set. An operator who never sets them never sends anything to that party.
- **Optional + consent** — configured *and* the individual person has to agree
  before anything leaves the server.

## The register

| # | Subprocessor | Purpose | Data categories | Hosting location | DPA / SCC basis | Optional per deployment |
|---|---|---|---|---|---|---|
| 1 | **Hosting: one server**, operated by the deployment operator | Runs the application container and the MySQL database, and holds the backups described in `docs/disaster-recovery.md` | All application data: accounts, profiles, CVs, interaction logs, messages, uploaded documents | The operator's single server. This repository does not assert a country — the operator names it on request (see `/imprint`) | Direct contract between the operator and their hosting provider | **Required** |
| 2 | **Primary SMTP relay** (`SMTP_HOST`, `SMTP_USER`, `SMTP_FROM`) | Mail that must reach a human: address verification, invitations, password reset, message notifications | Recipient name and e-mail address, message subject and body, links carrying signed tokens | Operator-chosen. The shipped default in `.env.example` is the deployment's own mail server; `docs/EMAIL_DELIVERABILITY.md` recommends an external relay for this channel | Direct contract with whichever relay the operator points it at | **Required** — an address cannot be verified without sending mail |
| 3 | **Bulk SMTP relay** (`SMTP_BULK_*`) | A second outbound channel for digests, reminders, announcements and newsletters, kept separate so a digest marked as spam cannot damage password-reset delivery | The same categories as row 2, for non-urgent mail only | Operator-chosen; may deliberately be a different provider and sending domain from row 2 | Direct contract with that relay | **Optional** — unset, and every category rides the primary transport |
| 4 | **Anthropic** (`ANTHROPIC_API_KEY`) | AI-assisted CV reading and the AI assistant features | The text of the feature somebody uses: CV text, notes, messages or a pasted text; `/ai` lists each one | Anthropic's API | Anthropic's commercial terms, held by the operator | **Optional + consent** — dormant while the key is unset, and gated per user regardless |
| 5 | **Google (Calendar OAuth)** (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALENDAR_ENABLED`) | Mirroring in-app meetings into a user's own Google Calendar | Meeting title, description, start and end time, attendee e-mail addresses, and OAuth tokens for the connecting user | Google | Google's API terms, held by the operator | **Optional + consent** — two switches (credentials *and* `GOOGLE_CALENDAR_ENABLED=1`), then each user connects their own account. The in-app calendar, `.ics` export and reminders all work without it |
| 6 | **8x8 (JaaS — Jitsi as a Service)** (`JAAS_APP_ID`, `JAAS_API_KEY_ID`, `JAAS_PRIVATE_KEY`) | Hosted video rooms for one-to-one meetings | Display name, room identifier, and the live audio/video stream of the call | 8x8's JaaS infrastructure | 8x8's JaaS terms, held by the operator | **Optional** — unset, and one-to-one calls fall back to row 7 |
| 7 | **8x8 public Jitsi instance (`meet.jit.si`)** | The default video room when JaaS is not configured, the fallback when a JaaS call cannot start, and where any meeting is held once the month's JaaS participant allowance is used up (#2011) | Display name, room identifier, live audio/video stream | 8x8's public instance | Public-service terms only — no contract | Used only if someone opens a meeting room; there is no way to configure it away while video is in use |
| 8 | **Browser push services** (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) | Background notifications for new messages, delivered to a browser with the app closed. The concrete service is chosen by the subscriber's browser — Google for Chrome, Mozilla for Firefox, Apple for Safari — not by us | The push endpoint URL the browser issued, and an encrypted payload; plus the `VAPID_SUBJECT` contact address identifying the sender | The browser vendor's push service | None available: the Web Push protocol gives the sender no contractual counterparty. Payloads are encrypted to the subscriber's own keys | **Optional + consent** — no keypair, no push, and the user must switch browser notifications on at `/account` |
| 9 | **Plausible Analytics** (`NEXT_PUBLIC_PLAUSIBLE_DOMAIN`, `NEXT_PUBLIC_PLAUSIBLE_HOST`) | Pageview measurement on **public marketing pages only**, plus **one anonymous click event** (`demo_cta_click`) when a visitor opens the public demo — the demo runs on a separate origin, so without it a click is an unmeasured exit (#1391) | Pageview URL, referrer, coarse device and browser data. Cookieless. For the click event: the placement of the link that was used (`hero`, `cta` or `footer`) and nothing else — no identifier, no session and nothing about the person. It is sent through the provider script that consent already loaded, not through a beacon of our own (`src/lib/track.ts`) | Operator-chosen; defaults to `plausible.io`. Plausible is self-hostable, so an operator can keep this on their own infrastructure | Plausible's DPA, held by the operator — or none needed when self-hosted | **Optional + consent** — unset by default, and loads only after the visitor accepts analytics cookies |
| 10 | **PostHog** (`NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`) | Pageview measurement on **public marketing pages only**, plus **one anonymous click event** (`demo_cta_click`) when a visitor opens the public demo — the demo runs on a separate origin, so without it a click is an unmeasured exit (#1391) | Pageview URL, referrer, coarse device and browser data. Autocapture, session recording and `localStorage` persistence are forced **off in code** (`src/lib/analytics.ts`), not left to a dashboard setting. For the click event: the placement of the link that was used (`hero`, `cta` or `footer`) and nothing else — no identifier, no session and nothing about the person. It is sent through the provider script that consent already loaded, not through a beacon of our own (`src/lib/track.ts`) | Operator-chosen; the shipped default host is `eu.i.posthog.com`, PostHog's EU region | PostHog's DPA, held by the operator | **Optional + consent** — as row 9 |
| 11 | **Google Analytics 4** (`NEXT_PUBLIC_GA4_MEASUREMENT_ID`) | Pageview measurement on **public marketing pages only**, loaded with `anonymize_ip`, plus **one anonymous click event** (`demo_cta_click`) when a visitor opens the public demo — the demo runs on a separate origin, so without it a click is an unmeasured exit (#1391) | Pageview URL, referrer, truncated IP, coarse device and browser data. For the click event: the placement of the link that was used (`hero`, `cta` or `footer`) and nothing else — no identifier, no session and nothing about the person. It is sent through the provider script that consent already loaded, not through a beacon of our own (`src/lib/track.ts`) | Google | Google's Analytics terms and standard contractual clauses, held by the operator | **Optional + consent** — as row 9, and unset in the reference deployment |
| 12 | **tawk.to** (live chat) | The live-chat widget on the public home page. Hardcoded in `src/components/TawkChat.tsx` rather than env-configured | The visitor's IP address, and whatever they type into the chat | tawk.to | tawk.to's terms, held by the operator | **Optional + consent** — loads only after the visitor accepts **marketing** cookies, and only on the public home page |
| 13 | **GitHub (Actions + `ghcr.io/21072026/internship`)** | Continuous integration, container image builds, and the registry the server pulls from. Part of the *supply chain*, not of request handling | Source code, build logs and container images. **No end-user personal data** — the application database is not reachable from a build runner | GitHub-hosted runners and registry | GitHub's terms, held by the operator | **Required for this deployment's pipeline.** A self-hoster builds the AGPL source wherever they like |
| 14 | **Cloudflare R2** (off-site backups; `backup-offsite-setup.yml` writes its credentials to the server, not to the app) | An encrypted copy of the database dumps outside the server, so that losing the machine does not lose the data | The database dumps, encrypted with restic on the server **before** they are uploaded. Kept 14 daily, 8 weekly and 12 monthly snapshots | Cloudflare's object storage | Cloudflare's terms, held by the operator | **Optional** — without the credentials no copy is made and the dumps stay on the server |
| 15 | **Microsoft 365 — Outlook calendar and Teams rooms** (`MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_CALENDAR_ENABLED`) | Mirroring in-app meetings into a user's own Outlook calendar and, where the organization turns generated rooms on, creating the Teams room | Meeting title, description, start and end time, attendee e-mail addresses, and OAuth tokens for the connecting user | Microsoft | Microsoft's API terms, held by the operator | **Optional + consent** — credentials *and* `MICROSOFT_CALENDAR_ENABLED=1`, then each user connects their own calendar (`docs/microsoft-calendar.md`) |
| 16 | **Slack and Microsoft Teams apps** (`SLACK_CLIENT_ID`, `TEAMS_APP_ID`, `CHAT_APPS_ENABLED`) | Notifications in a workspace an administrator connected | The notification text; member names and e-mail addresses are read from the workspace while accounts are being matched. With `SUPPORT_REPORT_SLACK_WEBHOOK_URL` set, new bug reports are also announced in the operator's own Slack channel | Slack; Microsoft | The organization's own contract with Slack or Microsoft | **Optional + consent** — off unless `CHAT_APPS_ENABLED=1`; an admin installs the app and each person confirms the link to their account (`docs/chat-apps.md`) |
| 17 | **Expo push service** (`EXPO_ACCESS_TOKEN` is optional; the service accepts a message without it) | Notifications to the native mobile app, passed on to Apple or Google | The device's push token, and the title and text of the notification. Unlike row 8 the payload is **not** end-to-end encrypted | Expo, then Apple or Google | Expo's terms, held by the operator | **Optional + consent** — only for a person who installed the app and allowed notifications (`docs/mobile-push.md`) |
| 18 | **Have I Been Pwned** (range API) | Checking whether a new password is known from a data breach | The first five characters of the password's SHA-1 hash; the comparison happens on our side (`src/lib/breachedPassword.ts`). No personal data | Have I Been Pwned, behind Cloudflare | None needed: no personal data | **Optional** — the setting `breachedPasswordCheck` turns it off |
| 19 | **External error tracker** (`ERROR_TRACKING_DSN`) | Technical error reports | Error message and stack trace, with addresses, tokens and passwords masked (`src/lib/errorTrackingRule.ts`), plus request and organization ids | Operator-chosen | Direct contract with that provider | **Optional** — unset, and errors stay in the application's own ledger |

## Not subprocessors

- **A product-usage feed is a SOURCE, not a subprocessor** (#2445,
  `docs/usage-feed.md`). A MARKETING tenant may
  configure a nightly pull of its own product's per-account transaction counts.
  The direction is *inbound*: what leaves this server is an authenticated GET
  for a date window, and what arrives is business volume — no name, address or
  anything about the account's own customers. It is the tenant's system and the
  tenant's data on both ends, exactly like the roster feed (#1965), which is why
  neither appears in the table above: that register is derived from
  `.env.example` — the integrations the *operator* configures — and a feed
  endpoint is configured per tenant, in a row, by that tenant.
  The credential is never in that row; it names the environment variable that
  holds it. Nothing fetches this feed yet (the job is #2447), and the register
  above stays non-aspirational: a row there means the code path exists today.
- **Klaviyo is a SOURCE, not a subprocessor.** With a read-only key an
  organization's Klaviyo profiles are pulled in as leads; nothing is written
  back (`src/lib/klaviyo*`). It is that organization's own account.
- **What an organization connects itself** (its identity provider, webhooks, the
  audit stream, a roster or usage feed) goes to that organization's own system,
  under its own contracts.
- **No payment processor.** The platform is free for mentees and mentors, and
  there is no billing integration in this codebase.
- **No CRM, ad network or data broker.** Nothing in `.env.example` sends
  personal data anywhere for marketing purposes.
- **No analytics on the signed-in application.** The analytics loader is mounted
  from `PublicShell`, never from the root layout, so a signed-in page cannot emit
  a pageview carrying a mentee's name in its URL — see
  `src/components/landing/PublicShell.tsx` and `src/components/AnalyticsScripts.tsx`.
  This is a claim you can check by reading two files.

## The rule

Adding any outbound integration — a new API call to a third party, a new embedded
script, a new mail transport — **must** update this file and `src/lib/trust.ts`
in the same pull request. See [`README.md`](README.md).
