# In-app bug & feedback reports

Epic #3129 · Phase 1 #3130 (this document) · Phase 2 session replay #3131 · Phase 3 GitHub / notifications / retention #3132

A floating button on every signed-in screen lets a person report a problem or
give feedback with a screenshot and the technical context of the page attached.
The support team reads, filters and triages the reports at
`/admin/support/reports`, next to the conversation queue at `/admin/support`. In a chat on a phone the
button stands in the chat header instead (`src/lib/feedbackSlot.ts`), because
Send is in the corner it floats over.

## Why a report is not a `SupportTicket`

A ticket is a **conversation** (messages back and forth, assignment, read
state). A report is a **structured record** the support team triages: type,
rating, screenshot, console and network context, a status. Folding the second
into the first would have put a JSON blob and a screenshot into a chat bubble
and given the ticket a second status vocabulary. They stay two models; Phase 3
can link a report to a ticket when the person allowed contact.

## The flow

1. `FeedbackWidget` (mounted once in `src/app/providers.tsx`, renders nothing
   signed out) installs the collector when the session is authenticated.
2. Opening the panel **takes the screenshot first**, before the panel renders,
   so the panel is never in the picture. The person can remove or retake it.
3. The person picks bug / feedback, optionally rates 1–5, describes the problem,
   optionally attaches files (picker, drag & drop, or paste), and **must** say
   whether we may contact them.
4. Send posts one `multipart/form-data` request to `POST /api/support/reports`.

Clicks: open → (type the description, choose contact) → Send. The contact
choice is a required answer by design (#3130), which is why the count is
"open + Send" plus two answers rather than two clicks flat.

## What is captured, and how it is masked

| Layer | Where | Rule |
|---|---|---|
| Screenshot | `src/lib/feedbackScreenshot.ts` | DOM → image in the browser (`modern-screenshot`), visible viewport only, JPEG. Anything under `[data-feedback-ui]` is left out; `input[type=password]`, `type=email` / `type=tel`, `autocomplete="one-time-code"` / `cc-*` inputs and anything marked `data-private` or `.rr-block` are painted over **in the copy** before rendering; every other text in the copy goes through `maskScreenText()` (`feedbackContext.ts`: e-mail addresses, credentials, phone numbers in international form) (#3938). Its own image/font fetches are not recorded as failed requests. |
| Console | `src/lib/feedbackCollector.ts` | the newest 20 of `console.error`, `window.onerror`, `unhandledrejection` |
| Network | same | the newest 20 failed `fetch` calls (status ≥ 400 or no response): method, URL, status, duration, `x-request-id` (the middleware echoes one on every response, #1601). The report endpoint itself is never recorded. |
| Page | form fields | `location.href` and the viewport size |
| Build | server | `APP_VERSION (GIT_SHA)`, `APP_ENV`, the request's `User-Agent` — never what the client claims |

**Masking is one pure module, `src/lib/feedbackContext.ts`**, unit-tested in
`e2e/feedback-context.unit.spec.ts`:

- a URL keeps origin + path; every query **value** becomes `***`, the fragment
  and `user:pass@` are dropped, and an opaque path segment of 32+ token
  characters becomes `:token` (reset, magic-link and invite links). A cuid
  (25 chars) stays, because it is the id the support team needs;
- free text loses bearer tokens, JWTs, `password=` / `token=` / `secret:` …
  pairs and e-mail addresses (`[email]`), and URLs inside it get the URL rule;
- lists are capped at 20, strings at 2 000 characters (URLs at 512).

The collector masks **before** it keeps an entry, and the route runs
`sanitizeFeedbackContext()` again on what arrives — a request body is never
trusted. Nothing is sent before Send: the buffers live in the tab's memory.

## Session replay (Phase 2, #3131)

An rrweb recording of the last ~90 seconds can ride along with a report, so
the support team watches what happened instead of reading about it.

- **Switch:** `FEEDBACK_REPLAY_ENABLED` — `1`/`true` on, `0`/`false` off,
  **unset = on in a preview build (topic envs, preview) and OFF in
  production.** Turning it on for real users is a deliberate env change.
  The root layout reads it per request (`replayConfig()` in
  `src/lib/feedbackReplayRule.ts`) and hands it to the widget, so flipping it
  needs a restart, not a rebuild. The route refuses a replay while it is off
  (`400 replay_disabled`).
- **Window:** `FEEDBACK_REPLAY_SECONDS`, default 90, clamped 30…300.
- **Recorder** (`src/lib/feedbackRecorder.ts`): starts once the session is
  authenticated, stops and **forgets the buffer on sign-out**, loads rrweb on
  demand. Options: `maskAllInputs: true` (every typed value replays as `*`),
  `blockClass: 'rr-block'` and `blockSelector: '[data-private], [data-feedback-ui]'`
  (replayed as an empty box of the same size — the feedback panel included),
  no canvas, no inlined images or fonts, `slimDOMOptions: 'all'`, sampled
  mouse moves (50 ms) and scrolls (150 ms).
- **Rolling buffer** (`ReplayBuffer`): a full snapshot every window/3
  (`checkoutEveryNms`) opens a segment; segments wholly older than the window
  are dropped, so memory is bounded and a replay always starts on a snapshot it
  can render. It covers between 1× and 1⅓× the window.
- **Consent:** the form shows "Attach a recording of the last ~90 seconds",
  ticked by default, untickable. Nothing leaves the tab before Send — pinned by
  `e2e/feedback-replay.spec.ts`, which watches every request body.
- **Preview:** "Preview recording" plays, inside the panel, exactly what would
  be sent — the window is frozen at that moment (`freezeRollingWindow()`) and
  packed once, and Send attaches that same blob, so what the person watched is
  what leaves. Duration and compressed size are shown next to the checkbox.
  The player (`ReplayView`, rrweb-player + its stylesheet) is loaded only when a
  preview is opened (`next/dynamic`).
- **A recording the person makes:** "Start a new recording" closes the panel
  and replaces the button with a red "Recording m:ss · Stop" pill. It begins
  on a fresh full snapshot (`record.takeFullSnapshot(true)`) and keeps every
  event — not a window — until Stop or **20 minutes** (`ManualRecording`,
  `FEEDBACK_MANUAL_MAX_MS`; at the limit it stops itself and says so). Stop
  reopens the panel with the description kept, a fresh screenshot of where it
  ended, and "Attach my recording (3:12 · 1,8 MB)" + preview + discard. A
  reload or a typed address would lose it (it is in memory), so the page asks
  before unloading while it runs. Measured ≈ 3 KB/s of activity, so 20 minutes
  stays well inside the 8 MB upload limit; a larger one is refused in the panel
  with its size, before anything is sent.
- **Upload:** `CompressionStream('gzip')` in the browser, a `replay` multipart
  part. The route checks the gzip magic, ≤ 8 MB compressed, decompresses with a
  **80 MB ceiling** (`maxOutputLength`, so a gzip bomb stops there) and
  `checkReplayEvents()` (an array of rrweb events with a full snapshot).
  Stored as `SupportReportFile` kind `REPLAY`.
- **Player** (`src/components/ReplayPlayer.tsx`, `rrweb-player`, loaded only on
  the detail screen): the report's console errors (red) and failed requests
  (orange) are injected as rrweb custom events at their timestamps, plus the
  moment the report was sent (blue), so the timeline shows where it broke.


## Phase 3: notifications, GitHub, retention (#3132)

### Telling the support team

`SUPPORT_REPORT_NOTIFY` = `email` (default) | `slack` | `both` | `off`
(`notifyChannels()` in `src/lib/supportReportIntegrationRule.ts`).

- **E-mail** — every active ADMIN of the reporter's org, through `sendEmail()`
  (category `support-report`, group `inbound_requests`; staff mail, so the
  outbound approval never holds it). Subject: type + page path; body: reporter,
  page, rating, their description (escaped), whether they allowed contact, and
  a link to the report built from the org's own origin (`appUrlFor(orgId)`).
- **Slack** — one incoming-webhook post to `SUPPORT_REPORT_SLACK_WEBHOOK_URL`,
  which must be `https://hooks.slack.com/services/…` and passes the SSRF guard;
  a `slack` choice without a usable URL falls back to e-mail, never to silence.
  The post carries type, path, a 200-character excerpt and the link.
- It runs inside `after()`, so the reporter's Send is never slowed down, and it
  never throws: an outage is logged (`support_report.mail_failed` /
  `support_report.slack_failed`) and the stored report is untouched.

### Create GitHub issue

Configured by two server-side values — `SUPPORT_GITHUB_REPO` (`owner/name`)
and the secret `SUPPORT_GITHUB_TOKEN` (fine-grained, *Issues: read & write* on
that one repository). Without both the card says "not configured".
**Deployment decision (2026-10-23): the target is a PRIVATE repository**, set by
the operator on the server — never this public one. There is no default repo in
the code; the preview showing the yellow public-repo warning means the wrong
repository is configured.

**The draft is public-safe by construction** (`buildIssueDraft()`): type, page
**path** (never the host — a tenant's own domain is a tenant name), build,
environment, browser family + viewport, timestamps, console/failed-request
**counts**, the failed requests' method / path / status / request id, and a
**relative** link to the admin detail. Never the description, the reporter, an
e-mail address, a console message, the screenshot or the replay. The admin
sees the whole draft, may edit it, and gets a warning when the repository is
public (`GET /repos/:repo` → `private`; an unknown answer reads as public).

`POST /api/admin/support/reports/[id]/github` claims the report first
(`githubIssueUrl: null` → `pending:…`, one conditional `updateMany`), so a
double click opens one issue; a GitHub failure releases the claim. Only an
`https://github.com/<repo>/issues/<n>` URL is ever stored.

### Telling the reporter

The status card has "Tell the reporter about this status change" and an
optional note. It is disabled — and the route answers `409
contact_not_allowed` — unless the reporter chose "yes, you may contact me".
Category `support-report-update` (group `direct_messages`), status labelled in
the recipient's language. Under outbound approval (MARKETING) it waits like the
e-mail copy of any other message to a lead.

### Retention

Retention entry `supportReport` (`src/lib/retentionEntries.ts`), **90 days**,
global setting `supportReportRetentionDays`. The report row goes and its
screenshot / attachments / replay go with it (`SupportReportFile` cascades —
they live in the database, so there is no second store to sweep).

## Storage

- `SupportReport` — `orgId` (in `TENANT_MODELS`, stamped from the reporter's
  row by the route), `userId`, `type`, `rating?`, `description`, `url`,
  `appVersion`, `env`, `userAgent`, `viewport`, `context Json?`,
  `contactAllowed`, `status`, `githubIssueUrl?` (Phase 3).
  `context` is **nullable on purpose**: a new non-null `Json` column backfills
  `''` on MariaDB and breaks every existing row.
- `SupportReportFile` — `kind` (`SCREENSHOT` | `ATTACHMENT` | `REPLAY`) and the bytes,
  reached only through its report (deliberately unregistered, the same shape as
  `SupportAttachment`). The list query never reads it.

Blobs live in the database, like every other upload in this codebase (there is
no object store in the app). The upload rules are the support channel's:
PNG / JPEG / PDF, magic-byte checked, 10 MB each, at most 10 files per report
(`src/lib/supportAttachments.ts`).

## Who may do what

| Action | Who |
|---|---|
| `POST /api/support/reports` | any signed-in role; 5 per 15 minutes **per person** |
| list / read / change status / download a file | `ADMIN` of the report's org; another org's id answers **404** |

Each admin route checks `getServerSession()` + `role === 'ADMIN'` in its own
file (the route-auth and OpenAPI analysers follow a guard only within the file);
`reportAdminOrg()` in `src/lib/supportReportAccess.ts` resolves the org.

## Personal data

- **Erasure** (`src/lib/accountErasure.ts`) deletes a person's reports; the
  files cascade.
- **Account merge** (`src/lib/mergeUsers.ts`) re-points `SupportReport.userId`.
- **Retention**: 90 days, see § Phase 3 → Retention.

## Tests

- `e2e/feedback-context.unit.spec.ts` (`@smoke`, browserless): the masking rules.
- `e2e/feedback-report.spec.ts` (`@smoke`): a person sends a report with a
  screenshot after a failed request and a console error carrying secrets; the
  stored context is masked; the reporter and an anonymous caller are refused by
  the admin routes; an admin finds the report, reads the console and network
  tabs and resolves it.

## The reporter's own list (#3877)

`/account/feedback` ("My feedback", linked from the feedback panel and from
`/account`) lists the reports a person sent, newest first, through
`GET /api/support/reports`; `GET /api/support/reports/[id]` reads one. Both
answer with the caller's own reports only — `userId` = the session's user, in
the org the POST files reports under — and another person's or another org's id
is **404**. The single reader is `src/lib/myFeedbackReports.ts`, and what it
returns is the type, the person's own description, the page **path** (no host,
no query), the status and the team's note. Never the screenshot, the replay, the
console/network context, the user agent or a GitHub link: those are triage
material.

The team's note is `SupportReport.reporterNote` / `reporterNoteAt`, written by
the admin's status `PATCH` when "tell the reporter" is ticked with a note — the
same text the update mail carries. A status change without a note leaves the
earlier note in place.

The reporter also hears it in the app (#3878): when an admin changes a report's
status, or sends a note with it, the reporter gets the in-app notification
`support_report.updated` ("There is an update on the feedback you sent"),
linked to `/account/feedback#report-<id>` (link kind `feedbackReport`). It is
in-app only, so it needs no consent to contact — the mail stays the admin's
explicit, consent-gated choice. The same status again without a note sends
nothing, and an admin acting on their own report is not told.

## The PRs a report was worked in (#3928)

An admin links the pull requests that did the work on the report's page (card
"Pull requests"), by hand — no GitHub automation (decision 2026-11-25). The
links live in `SupportReport.prLinks`, a JSON list of `{ url, number, addedAt,
addedById }`, NULL when there is none. The rule is
`src/lib/supportReportPrLinks.ts`: only `https://github.com/21072026/Internship/pull/<n>`
is accepted (stored in that canonical form, refused `invalid_pr_url` /
`wrong_repo` otherwise), the same PR twice is one link, at most 10.

- Write: `POST` / `DELETE /api/admin/support/reports/[id]/pr-links`
  (`support.write`), guarded on the row as read (`409 conflict` when another
  admin changed it meanwhile), one AuditLog row per change
  (`support_report.pr_link_added` / `_removed`). Another org's report is 404.
- Read: the admin inbox lists them on each row and filters `?pr=with|without`.
- **Admin only.** The reporter's list and report (`myFeedbackReports.ts`
  selects its fields by name), the status mail, the bell and the v1 API never
  carry the column; `e2e/my-feedback-reports.spec.ts` pins it.

## Sharing a screenshot with the feedback review (#3936)

The feedback review (#3935) reads reports through the v1 API with `support:read`:
masked text, no images. A screenshot is a real person's screen, so the review
sees one only where an admin chose to show it: the report page has "Share the
screenshot with the feedback review" under the screenshot
(`PUT /api/admin/support/reports/[id]/screenshot-share`, `support.write`, one
AuditLog row per change, `409 no_screenshot` without one). While it is on,
`SupportReport.screenshotSharedAt` is set and a key holding
`support:read_shared_screenshots` may read that image; unticking takes it back.
The older `support:read_screenshots` (every screenshot) is unchanged and is not
the review's scope.

## The feedback review's write (#3937)

What the review decided goes back to the report through ONE API write:
`PATCH /api/v1/support/reports/{id}`, scope `support:triage` (never a default,
not in the sandbox). It sets the status — NEW, TRIAGED, IN_PROGRESS or WONT_FIX,
never RESOLVED, which stays the admin's call once the PR is in (#3928) — and the
issue it opened in this repository, `SupportReport.reviewIssueUrl` (not
`githubIssueUrl`, the support team's private-repository issue). Any other field
is refused (422). The reporter is told nothing from here: their bell and their
mail stay the admin's decision on the report page. Each change is one AuditLog
row `API_SUPPORT_REPORT_TRIAGE` with old → new. The admin's report page shows
the review issue in the "Pull requests" card.

## What is marked `data-private` (#3938)

Painted over whole in a feedback screenshot (and blocked in the replay, which
honours the same selector). Labels stay readable; the values go.

| Where | What |
|---|---|
| `src/components/sales/LeadContactEditor.tsx` | the lead's contact card (name, position, phone, e-mail) and its edit form |
| `src/components/AccountMenu.tsx` | the signed-in person's name and e-mail in every role shell |
| `src/app/admin/candidates/[id]/page.tsx` | the candidate's e-mail, phone, WhatsApp and birth date (`Field personal`) |
| `src/app/mentor/mentees/[id]/page.tsx` | the mentee's e-mail, phone and WhatsApp |

Anything else still passes `maskScreenText()`: an e-mail address or an
international phone number written anywhere on the page is masked in the copy.
A bare digit run is deliberately not (a date, an amount or an id looks the
same); a field that holds a phone in local form needs `data-private`. A new
screen that shows a person's contact details marks the value element the same
way.

## The feedback review (#3939)

"Geri bildirimlere bak" runs the project skill `.claude/skills/feedback-review/`
with the maintainer: Claude reads the NEW reports (masked, `support:read`),
groups them, finds the code and the existing issues, and proposes one of: fix
now / backlog issue / won't fix / ask for more. **Nothing is written before the
maintainer says yes for that item.** Then the issue is opened in this
repository (the `backlog` skill's rules) and the report is marked TRIAGED with
that issue (`support:triage`, #3937). A screenshot is looked at only where an
admin shared it (#3936).

Its hands are `scripts/feedback-review.mjs` (`list`, `screenshot`, `triage`),
reading the key from `SUPPORT_REVIEW_API_KEY` and the deployment from
`SUPPORT_REVIEW_BASE_URL` — never from the command line, never printed; without
them it stops (exit 2). The key holds exactly `support:read`,
`support:read_shared_screenshots`, `support:triage`. Nothing from a report goes
into an issue, commit or PR verbatim. `e2e/feedback-review-cli.spec.ts` runs
the script end to end against the app.
