# Notification templates (#1718)

An organization — and, once programmes exist (#1618), a single programme — can
override the words of any notification event, per locale, without a deploy.
The data layer is #1718; the editor and the sender are #1719.

## The chain

`resolveTemplate(eventKey, locale, { orgId, programId, params, recipientName, brand })`
(`src/lib/notifications/templates.ts`) answers `{ subject, html, source, fallback?, templateId? }`:

1. the **programme's** row (`programId` = the programme id), else
2. the **org's** row (`programId = ''`), else
3. the **code default**: the dictionary line `notifications.events.<key>` in the
   same locale (`codeDefault()`), as subject and as a one-paragraph body.

Only rows of the **recipient's** locale are read. A locale nobody wrote is the
code default in that language — a German org's people never receive the Turkish
override. An org with no rows behaves exactly as before; nothing is seeded.

`programId` is a non-null `VarChar` with `''` for "org-wide" because MySQL treats
NULLs as distinct in a unique index — a nullable column would let two org-wide
rows for one event and locale coexist under `@@unique([orgId, programId, eventKey, locale])`.

## Untrusted input

A stored template is written by an org admin and rendered into mail, so the
renderer (`src/lib/notifications/templateRender.ts`, pure, unit-tested with
hostile input in `scripts/test/notification-templates.test.mjs`) never passes it
through:

- **Body** — tokenised and *rebuilt* from an allowlist: `p br strong b em i u a
  ul ol li h2 h3 blockquote`; the only attribute is `href` on `<a>`, http/https/
  mailto only (entities and control characters decoded/stripped before the scheme
  is read), or exactly `{{brand.url}}`. Everything else — `<script>`, `<style>`,
  `<img>` beacons, `on*=`, `style=`, `javascript:`/`data:` — does not reach the
  output; every text run is escaped.
- **Merge tags** — `{{name}}`. Allowed: the catalogue entry's `params` plus
  `{{brand.name}}`, `{{brand.url}}`, `{{recipient.firstName}}`. A value is
  escaped into the body (sanitising runs first, so a value can never become
  markup); any other tag renders literally and reads nothing.
- **Subject** — plain text: entities decoded first, then tags removed until none
  is left (`stripTags()` — one pass over `<<b>script>` would leave `<script>`) and
  any stray `<`/`>` dropped, line breaks collapsed, ≤ 255 chars.

## Fail safe

A stored row whose subject comes out empty or names a tag the event does not
carry, whose body sanitises to nothing, or whose rendering throws is **not used**:
the code default is, `fallback` says why (`empty_subject`, `unknown_subject_tag`,
`empty_body`, `render_error`, `read_error`) and a `notification_template.fallback`
log line records it. A bad template never silences a notification.

## Tenancy

`NotificationTemplate` carries `orgId` (cascade on org delete) and is in
`TENANT_MODELS`.

## The editor and the sender (#1719)

**One renderer.** `renderNotificationEmail()` (`src/lib/notifications/emailRender.ts`)
builds the whole mail around `resolveTemplate()`: the brand header, the body, the
"Open in the app" button (a relative link only) and the From name. It has three
callers, and that is the point:

- the `notification.email` job (`src/lib/notifications/emailJob.ts`, registered in
  `src/jobs/index.ts`), which consumes what the router's e-mail channel enqueues;
- `POST /api/admin/notification-templates/preview`, with the unsaved `draft`;
- `POST /api/admin/notification-templates/test`, with the draft or the stored copy.

`resolveTemplate()` takes the `draft` IN PLACE of the stored rows and renders it with the
same code (`source: 'draft'`), so the preview pane is the mail. The e2e spec compares the
preview route's HTML with a direct `renderNotificationEmail()` call.

**The sender.** The job claims the router's `NotificationDelivery` row QUEUED → SENT with one
guarded `updateMany` before it sends, so a rerun sends nothing; a send that throws puts the
row back to QUEUED and rethrows for the worker's retry. It does **not** send `batched` events
(their mail belongs in a digest that does not exist yet → `SKIPPED batched_deferred`) or a
job older than a day (`SKIPPED stale` — the queue held unread rows before this consumer
existed). The mail category comes from `EVENT_MAIL_CATEGORY` (`eventMailRule.ts`), one
existing category per e-mail group; a unit spec holds every entry against the taxonomy and
the outbound-approval list.

**The editor.** `/admin/notification-templates` (linked from `/admin/settings`) lists the
events whose mail a template really changes (`EDITABLE_EVENTS`, see below), grouped by e-mail
group. There is no programme selector: no sender passes a `programId` yet, so a programme's own
text would never be used.
Per language: subject, body, the merge tags this event carries (`mergeTagsFor()`), a live
preview in a fully sandboxed iframe, save, "send me a test" and reset. Routes:

- `GET/PUT/DELETE /api/admin/notification-templates` — `org.settings.write`, the caller's
  org, a `programId` of that org only (another's is 404). PUT refuses a template the resolver
  would not use at send time (`checkTemplateDraft()`: empty subject, unknown subject tag,
  empty body, too long). DELETE removes the row, so the default (or the org's row, for a
  programme) applies again. Every write is an ActivityLog row.
- `preview` and `test` take a `.strict()` body: a `to` is refused. The test goes to the
  session's own address under the `test` category.

## Which mails a template changes (#4634)

Most event mails are pre-rendered by the code that raises them (#1711) and carry what a template
has no tag for: a message's text, an appointment, a digest's rows. A template cannot replace
those, and the editor used to offer them anyway: the text was saved and never sent. The one list
is `src/lib/notifications/templateEvents.ts`:

- `CATALOGUE_MAIL_EVENTS`: rendered through `renderNotificationEmail()`, the account mails included.
- `PLAIN_MAIL_EVENTS`: pre-rendered, but only a greeting, a sentence and a button. The router seals
  the event's params into the mail (`templateParams`); `emailJob.ts` sends the org's template in the
  reader's language when there is a usable one, else the mail the site built. Category, lane and
  preferences stay the mail's own. Never add a mail that says more than its params.

A row stored for any other event has no effect. It stays in the list, read-only, with a note and
the reset button; `DELETE` accepts every catalogue event, `PUT`/`preview`/`test` only listed ones.

## Account mails (#3399)

The invitation, the password reset and the e-mail verification are catalogue
events too (`account.invitation` · `account.passwordReset` ·
`account.verification`, group `account_security`, channel `email` only), so
the editor lists them like any other event. They are never published through
`notifyEvent()`: each keeps its sender in `emailService.ts`, because the mail
carries a one-time token. The sender builds the absolute link and hands it to
`renderNotificationEmail({ actionUrl })`.

- **The link is never a merge tag.** The renderer always draws it as the button
  and the "copy this link" line, with the CTA label and the expiry note from the
  code's copy. A template replaces subject, heading and body only, so no
  template can remove the link or point it elsewhere.
- **No template, no change.** With no stored row (or a row that would fall
  back) the mail is the bespoke one it always was, read through
  `emailDictionary(locale, orgId)`.
- **SET_INITIAL** ("activate your account") rides the reset sender but passes
  `bespokeOnly`: a reset template does not say "activate".
- The preview and the test send have no token, so they show a dead sample link
  of the same shape (`…/auth/verify?token=preview`).
- Merge tags: `{{role}}` (the invitee's-language label, "a mentor") and
  `{{name}}` (the account's full name), plus the brand tags.
