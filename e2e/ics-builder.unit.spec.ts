// Unit tests for the .ics builders (#2015). Pure node — no browser, no DB.
//
// The interesting part is the METHOD/SEQUENCE pair: a calendar client removes an
// event it already stored only when the file says METHOD:CANCEL *and* carries a
// SEQUENCE higher than the one it kept. Getting that wrong leaves a ghost
// meeting in everyone's calendar for ever, and reading the string by hand is the
// only way to catch it before a real client does.
import { test, expect } from '@playwright/test';
import { buildMeetingIcs as meetingFile, buildFeedIcs as feedFile, changeSequence, feedFilename } from '@/lib/ics';

// Read as a client does: a folded line is one line again (RFC 5545 §3.1).
const unfold = (ics: string) => ics.replace(/\r\n /g, '');
const buildMeetingIcs = (o: Parameters<typeof meetingFile>[0]) => unfold(meetingFile(o));
const buildFeedIcs = (...a: Parameters<typeof feedFile>) => unfold(feedFile(...a));

const START = new Date('2026-09-10T09:00:00Z');
const P = 'Internship CRM';

// The default length is the app's one default (60, src/lib/meetingDuration.ts,
// #1984) — it was a bare 30 here, so every downloaded meeting ended early.
test('defaults: PUBLISH, sequence 0, and the app-wide 60 minutes', () => {
  const ics = buildMeetingIcs({ product: P, uid: 'm1', title: 'Weekly 1:1', start: START });
  expect(ics).toContain('METHOD:PUBLISH');
  expect(ics).toContain('SEQUENCE:0');
  expect(ics).toContain('DTSTART:20260910T090000Z');
  expect(ics).toContain('DTEND:20260910T100000Z');
  expect(ics).toContain('UID:m1@crm.ersah.in');
  expect(ics).not.toContain('STATUS:CANCELLED');
});

test('an invitation is a REQUEST with an organizer and an attendee', () => {
  const ics = buildMeetingIcs({
    product: P,
    uid: 'm1',
    title: 'Weekly 1:1',
    start: START,
    method: 'REQUEST',
    location: 'https://meet.jit.si/x',
    organizer: { email: 'noreply@crm.ersah.in', name: 'Internship CRM' },
    attendee: { email: 'mentee@example.com', name: 'Ada Lovelace' },
  });
  expect(ics).toContain('METHOD:REQUEST');
  expect(ics).toContain('LOCATION:https://meet.jit.si/x');
  // Without these two an iTIP REQUEST is not a meeting request: Gmail renders no
  // invitation card and Outlook rejects it (RFC 5546 §3.2.2).
  expect(ics).toContain('ORGANIZER;CN="Internship CRM":mailto:noreply@crm.ersah.in');
  expect(ics).toContain(
    'ATTENDEE;CN="Ada Lovelace";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:mentee@example.com'
  );
});

test('a nameless participant simply has no CN', () => {
  const ics = buildMeetingIcs({
    product: P,
    uid: 'm1',
    title: 'Weekly 1:1',
    start: START,
    method: 'REQUEST',
    organizer: { email: 'noreply@crm.ersah.in' },
    attendee: { email: 'guest@example.com', name: '  ' },
  });
  expect(ics).toContain('ORGANIZER:mailto:noreply@crm.ersah.in');
  expect(ics).toContain('ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:guest@example.com');
});

test('a PUBLISH copy stays participant-free', () => {
  const ics = buildMeetingIcs({
    product: P,
    uid: 'm1',
    title: 'Weekly 1:1',
    start: START,
    organizer: { email: 'noreply@crm.ersah.in' },
    attendee: { email: 'mentee@example.com' },
  });
  // The public token route hands out a read-only copy; nothing negotiates, and
  // no address may ride along in it.
  expect(ics).not.toContain('ORGANIZER');
  expect(ics).not.toContain('ATTENDEE');
  expect(ics).not.toContain('mentee@example.com');
});

test('a cancellation carries CANCEL, CANCELLED and the bumped sequence', () => {
  const ics = buildMeetingIcs({
    product: P,
    uid: 'm1',
    title: 'Weekly 1:1',
    start: START,
    method: 'CANCEL',
    sequence: 2,
    organizer: { email: 'noreply@crm.ersah.in', name: 'Internship CRM' },
    attendee: { email: 'mentee@example.com' },
  });
  expect(ics).toContain('METHOD:CANCEL');
  expect(ics).toContain('STATUS:CANCELLED');
  expect(ics).toContain('SEQUENCE:2');
  // Same UID as the invitation above — that, *together with* the ORGANIZER, is
  // what tells the client which event to drop. Outlook and Google match a
  // cancellation on both, so a CANCEL without an organizer is silently ignored
  // and the meeting stays in the calendar.
  expect(ics).toContain('UID:m1@crm.ersah.in');
  expect(ics).toContain('ORGANIZER;CN="Internship CRM":mailto:noreply@crm.ersah.in');
  // No RSVP on a cancellation: nothing is being asked.
  expect(ics).toContain('ATTENDEE;ROLE=REQ-PARTICIPANT:mailto:mentee@example.com');
  expect(ics).not.toContain('RSVP=TRUE');
});

test('durationMinutes drives DTEND', () => {
  const ics = buildMeetingIcs({ product: P, uid: 'm1', title: 'Long one', start: START, durationMinutes: 90 });
  expect(ics).toContain('DTEND:20260910T103000Z');
});

test('the subscription feed stays title-and-time only', () => {
  const ics = buildFeedIcs(P, [
    { uid: 'series-s1-2026-09-10T09:00:00.000Z', title: 'Project call', start: START },
    { uid: 'deadline-r1', title: '100 · First contact', start: START },
  ]);
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(ics).toContain('UID:series-s1-2026-09-10T09:00:00.000Z@crm.ersah.in');
  expect(ics).toContain('UID:deadline-r1@crm.ersah.in');
  // The invariant the feed's privacy promise rests on.
  expect(ics).not.toContain('DESCRIPTION');
  expect(ics).not.toContain('LOCATION');
  expect(ics).not.toContain('https://');
});

// Worlds (docs/worlds.md): the file names the product it was produced for. The
// internship values are the ones every existing subscription already holds.
test('the producer and the feed name follow the product; the UID domain does not', () => {
  const internship = buildFeedIcs('Internship CRM', [{ uid: 'm1', title: 'Call', start: START }]);
  expect(internship).toContain('PRODID:-//InternshipCRM//EN');
  expect(internship).toContain('X-WR-CALNAME:InternshipCRM');
  expect(feedFilename('Internship CRM')).toBe('internship-crm.ics');

  const marketing = buildFeedIcs('Northwind', [{ uid: 'm1', title: 'Demo', start: START }]);
  expect(marketing).toContain('PRODID:-//Northwind//EN');
  expect(marketing).toContain('X-WR-CALNAME:Northwind');
  expect(marketing).not.toContain('Internship');
  expect(marketing).toContain('UID:m1@crm.ersah.in');
  expect(feedFilename('Northwind')).toBe('northwind.ics');

  const invite = buildMeetingIcs({ product: 'Northwind', uid: 'm1', title: 'Demo', start: START, method: 'REQUEST' });
  expect(invite).toContain('PRODID:-//Northwind//EN');
  expect(invite).not.toContain('Internship');
});

// ── The file itself (#4281) ────────────────────────────────────────────────

test('no line is over 75 octets, a letter is never split, and the file ends with CRLF', () => {
  const title = 'Görüşme öncesi değerlendirme — Müşteri çalışması, şirket içi eğitim ve çığır açan üç yıllık büyüme planı 🚀🚀🚀';
  const raw = meetingFile({ product: P, uid: 'm1', title, start: START, description: `Join: https://meet.example.test/${'x'.repeat(200)}` });
  expect(raw.endsWith('END:VCALENDAR\r\n')).toBe(true);
  const lines = raw.split('\r\n');
  for (const line of lines) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
  expect(raw).not.toContain('\uFFFD');
  expect(unfold(raw)).toContain(`SUMMARY:${title.replace(/[\\,]/g, '\\$&')}`);
});

test('a Windows line break in a title is one escaped break', () => {
  expect(buildMeetingIcs({ product: P, uid: 'm1', title: 'One\r\nTwo', start: START })).toContain('SUMMARY:One\\nTwo\r\n');
});

test('a day is an all-day entry that blocks nothing', () => {
  const ics = buildFeedIcs(P, [{ uid: 'followup-r1', title: 'Follow-up', start: new Date('2026-12-31T00:00:00Z'), day: '2026-12-31' }]);
  expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
  expect(ics).toContain('DTEND;VALUE=DATE:20270101');
  expect(ics).toContain('TRANSP:TRANSPARENT');
  expect(ics).not.toContain('T000000Z');
});

test('every later change outranks the one before it, and the invitation', () => {
  const created = new Date('2026-09-01T09:00:00Z');
  const first = changeSequence(created, created.getTime());
  const second = changeSequence(created, created.getTime() + 60_000);
  expect(first).toBeGreaterThan(0);
  expect(second).toBeGreaterThan(first);
  // Ten years on it still fits the integer calendar apps store.
  expect(changeSequence(created, created.getTime() + 10 * 366 * 86_400_000)).toBeLessThan(2 ** 31);
});
