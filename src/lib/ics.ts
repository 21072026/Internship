import { meetingEnd } from '@/lib/meetingDuration';

// Build a minimal RFC-5545 VCALENDAR for a single meeting, or a subscribable
// multi-event feed (#915).
function toICSDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n?|\n/g, '\\n');
}

/**
 * The lines as a file: CRLF after every one, the last included, and no line
 * over 75 octets — a longer one continues after CRLF + one space (RFC 5545
 * §3.1). Counted in UTF-8 bytes and split between characters, so a Turkish or
 * German title never breaks in the middle of a letter.
 */
function serialize(lines: string[]): string {
  const bytes = (c: string) => {
    const code = c.codePointAt(0)!;
    return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  };
  const fold = (line: string) => {
    let out = '';
    let used = 0;
    for (const c of line) {
      if (used + bytes(c) > 75) {
        out += '\r\n ';
        used = 1;
      }
      out += c;
      used += bytes(c);
    }
    return out;
  };
  return lines.map((l) => `${fold(l)}\r\n`).join('');
}

/**
 * The SEQUENCE of a change to a meeting whose invitation went out as 0: whole
 * seconds since the row was created, so every later change is higher than the
 * one before it without a counter column (#4281).
 */
export function changeSequence(createdAt: Date, now = Date.now()): number {
  return Math.max(1, Math.floor((now - createdAt.getTime()) / 1000) + 1);
}

// One side of an iTIP exchange. `email` must be a bare address (no display
// name) — it goes straight into the mailto: value.
export type IcsPerson = { email: string; name?: string | null };

// A CN= parameter for an ORGANIZER/ATTENDEE line. Param values that contain
// ",", ";" or ":" have to be quoted (RFC 5545 §3.1), and a quoted param value
// cannot itself contain a double quote — so always quote, and drop any quote in
// the name rather than trying to escape it.
function cnParam(name?: string | null): string {
  const trimmed = name?.trim();
  if (!trimmed) return '';
  return `;CN="${trimmed.replace(/"/g, '')}"`;
}

// The product that produced the file (docs/worlds.md): a marketing invite or
// feed must not identify itself as the internship product. Written without
// spaces, which keeps the internship values byte-identical to what every
// existing subscription already shows ("InternshipCRM").
function compactProduct(product: string): string {
  return product.replace(/\s+/g, '');
}

/** The download filename for a product's feed: "internship-crm.ics", "acme-sales.ics". */
export function feedFilename(product: string): string {
  return `${product.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.ics`;
}

export function buildMeetingIcs(opts: {
  // The product name of the organization the file is produced for
  // (`productNameForOrg`: its brand name, else its vertical's default).
  // Required, so no caller can fall back to one product's brand by omission.
  product: string;
  uid: string;
  title: string;
  start: Date;
  durationMinutes?: number | null;
  description?: string | null;
  location?: string | null;
  // What the file is *for* (#2015). PUBLISH is a read-only "here is an event";
  // REQUEST is an invitation, which is what a mailed attachment has to be for a
  // client to offer "add to calendar"; CANCEL is what makes a client actually
  // remove an event it already has — and it only does so when the UID matches
  // and the SEQUENCE is higher than the one it stored. Defaults to PUBLISH, so
  // the public token route keeps meaning exactly what it meant before.
  method?: 'PUBLISH' | 'REQUEST' | 'CANCEL';
  // Bumped on every change to the same UID. A reschedule or a cancellation with
  // a stale sequence is silently ignored by the client, which is the ghost event
  // this epic exists to kill.
  sequence?: number;
  // Who is asking and who is asked. iTIP (RFC 5546 §3.2.2/§3.2.5) requires both
  // on a REQUEST *and* on a CANCEL: Outlook and Google bind a cancellation to a
  // stored event by UID **and** ORGANIZER, so a CANCEL without one is dropped
  // and the meeting stays in the calendar — the exact ghost this epic kills.
  // Gmail also needs the pair to render an invitation card with RSVP buttons
  // instead of a bare file to download. Ignored for PUBLISH, which is a
  // read-only copy with no negotiation and no participants (the public token
  // route stays byte-identical).
  organizer?: IcsPerson | null;
  attendee?: IcsPerson | null;
}): string {
  // The default lives in one place (src/lib/meetingDuration.ts, #1984) — it used
  // to be a bare 30 here while the app said 60.
  const end = meetingEnd(opts.start, opts);
  const method = opts.method ?? 'PUBLISH';
  const itip = method === 'REQUEST' || method === 'CANCEL';
  // RSVP is only meaningful while an answer is still wanted; a cancellation
  // asks nothing, it just needs the attendee named so the client knows the row
  // is theirs.
  const attendeeParams =
    method === 'REQUEST' ? ';ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE' : ';ROLE=REQ-PARTICIPANT';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${compactProduct(opts.product)}//EN`,
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    // The UID domain stays `crm.ersah.in` even though the app now lives on
    // interncrm.com (#2197). An iCalendar UID is an opaque identity, not a URL:
    // changing it would orphan every event already delivered to an attendee,
    // because the update/cancel .ics would carry a UID their client has never
    // seen — it would land as a *new* event and the old one would never be
    // cancelled. This string must outlive the domain.
    `UID:${opts.uid}@crm.ersah.in`,
    `DTSTAMP:${toICSDate(new Date())}`,
    `DTSTART:${toICSDate(opts.start)}`,
    `DTEND:${toICSDate(end)}`,
    `SEQUENCE:${opts.sequence ?? 0}`,
    ...(itip && opts.organizer ? [`ORGANIZER${cnParam(opts.organizer.name)}:mailto:${opts.organizer.email}`] : []),
    ...(itip && opts.attendee
      ? [`ATTENDEE${cnParam(opts.attendee.name)}${attendeeParams}:mailto:${opts.attendee.email}`]
      : []),
    ...(method === 'CANCEL' ? ['STATUS:CANCELLED'] : []),
    `SUMMARY:${escapeText(opts.title)}`,
    ...(opts.description ? [`DESCRIPTION:${escapeText(opts.description)}`] : []),
    ...(opts.location ? [`LOCATION:${escapeText(opts.location)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return serialize(lines);
}

export interface FeedEvent {
  uid: string;
  title: string;
  start: Date;
  durationMinutes?: number | null;
  /**
   * `YYYY-MM-DD` when the entry is a DAY, not a moment (a follow-up, a date-only
   * deadline). Written as an all-day event that keeps nobody busy: as an instant
   * it landed at 01:00 or 02:00 at night in Berlin, and a day early in New York (#4281).
   */
  day?: string;
}

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const icsDay = (day: string) => day.replace(/-/g, '');

// The personal subscription feed (#915). Deliberately PII-minimal: title and
// time only, no join links, no names — if the feed token leaks, this is all it
// buys. X-WR-CALNAME labels the subscription in the calendar app, so it names
// the feed owner's product (`productNameForOrg` of their organization).
export function buildFeedIcs(product: string, events: FeedEvent[]): string {
  const name = compactProduct(product);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${name}//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    // How often a client should ask again; without it Outlook decides alone.
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...events.flatMap((e) => {
      const end = meetingEnd(e.start, e);
      return [
        'BEGIN:VEVENT',
        // Frozen domain — see the UID comment in buildMeetingIcs above.
        `UID:${e.uid}@crm.ersah.in`,
        `DTSTAMP:${toICSDate(new Date())}`,
        ...(e.day
          ? [`DTSTART;VALUE=DATE:${icsDay(e.day)}`, `DTEND;VALUE=DATE:${icsDay(nextDay(e.day))}`, 'TRANSP:TRANSPARENT']
          : [`DTSTART:${toICSDate(e.start)}`, `DTEND:${toICSDate(end)}`]),
        `SUMMARY:${escapeText(e.title)}`,
        'END:VEVENT',
      ];
    }),
    'END:VCALENDAR',
  ];
  return serialize(lines);
}
