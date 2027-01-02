# Group sessions and office hours (#1856)

One-to-many sessions — a kickoff briefing, a mentor office hour, an employer info session —
with registration, a cap, a waitlist and attendance. **That is the whole scope.** Booths,
employer bidding, fair sessions, room allocation, ticketing, payments and a public events
directory are a separate product and are deliberately not here.

## Model

- `ProgramEvent` — tenant model (`orgId`, in `TENANT_MODELS`). Optional `programId` (the
  Cohort row): set, only that programme's members see it. `audience` is
  `MENTEES | MENTORS | ALL`. Never deleted: cancelling stamps `cancelledAt`.
- `EventRegistration` — one row per (event, person), `@@unique([eventId, userId])`, reached
  through its event (no `orgId`, unregistered, like `ProgramStepRun`). `state` is
  `REGISTERED | WAITLISTED | CANCELLED`. **No token**: a registrant is a signed-in account,
  so there is no credential that could leak the way #1548's `rsvpToken` did.
- Attendance is `attendance AttendanceState?` + `attendedAt` on the registration — #2014's
  vocabulary, reused. No second attendance enum or table, and `Meeting` gains nothing.

## The seat rule (load-bearing)

`src/lib/groupEvents.ts` is the only writer of seats. Every seat change runs in one
transaction that first locks the event row (`SELECT … FOR UPDATE`):

- **Register** claims a seat with ONE guarded `updateMany` (`seatsTaken < capacity`, or an
  uncapped event). Zero rows → `WAITLISTED`. Two requests for the last seat cannot both win.
- **Cancel** releases the seat and refills it from the waitlist (oldest `registeredAt`
  first) in the same transaction, so nobody jumps the queue in between. The promoted person
  gets `event.promoted`.
- **Capacity** may never drop below `seatsTaken`; raising it fills from the waitlist.

Invariant: `seatsTaken` equals the REGISTERED rows, and a free seat means an empty waitlist.

## Who sees what

`visibleEventsWhere()` is the one filter: admins see every event of their org; mentors and
mentees see published events whose audience includes their role, open to all or to a
programme they are in, plus events they host or hold a registration for. Not visible = 404.
The join link is returned only to the host, admins and REGISTERED people.

## Editing

The host (or an admin) edits a session until it starts: title, text, time, place, link, length
and seats — `PATCH /api/events/[id]`, the same form as creation. Audience and programme are fixed
once it exists. An admin also names the host, at creation and later (`hostId`, #5016): an active
admin or mentor of the organization, who is told (`event.hosting`). The link stays as it is. A draft whose start has passed cannot be published (`starts_in_past`); move it
first. `GET /api/events` lists a session as upcoming until it **ends**, then under `?when=past`.

## Notices

In-app (`notifyIfAllowed`, category `meetingReminders`): `event.published` to the audience,
`event.promoted`, `event.cancelled`, `event.updated` (a new time) and `event.placeChanged` (a new
place or link; one notice when both change). A **promotion** and a **call-off** are
also mailed (`sendGroupEventEmail()`, category `meeting-invite`, through the notification
router, so the person's meeting-invitation opt-out, quiet hours, the lane and the
outbound-approval entry all apply; a mail held past the start is dropped). A publish is never mailed: the audience can be the whole org.

**Reminders** (#4222): the quarter-hourly job `meetings.groupSessionReminders`
(`src/lib/groupEventReminders.ts`) tells the host and every REGISTERED person at the
organization's `meetingReminderLeadsMinutes`, else a day and an hour before — bell, push and mail,
each following the person's `meeting_reminders` choices. There is no stamp on the session: the ledger's dedupe key (session,
start, lead, person) is the single shot, so a session that moved is reminded again.

## After the session

- "Mark the rest as attended" (`PATCH /api/events/[id]/attendance` with `{ unmarked: 'ATTENDED' }`) touches only
  people without a mark; a no-show already marked stays one.
- Somebody who came without signing up is added by the host (`/api/events/[id]/walk-ins`, `recordWalkIn()`) as
  registered and attended. The places limit does not apply: the person was there.
- A person's page (administrator, and the mentor of the pair) lists their sessions through
  `GET /api/users/[id]/group-sessions`.

## Video

JaaS is 1:1 only (`src/lib/meetingRoom.ts`), so a group session without a pasted link falls
back to the public `meet.jit.si`, whose **embedded** calls end after five minutes. The UI
says so and opens the call in a new tab or asks for the host's own conferencing link.

## Calendar and the programme journey

- `/api/calendar-events` lists a session as `type: 'group'` for its host and for people with a
  **confirmed** place (an admin: every live session of the org). The entry links to the
  session's page, never to the call — the join link stays the events API's to hand out.
- The personal ICS feed carries the same sessions, title and time only.
- A `GROUP_SESSION` journey step (#1852) may carry `payload.eventId`: one upcoming session of
  the **same programme** (`stepColumns()` refuses anything else with `invalid_event`).
  Delivering the step publishes the session if it is still a draft (guarded on
  `publishedAt: null`) and links the pair's invitation to it — only for the people its
  audience includes. A session that was cancelled or has started announces nothing; the step
  falls back to its plain nudge. A step without `eventId` behaves as before.
