import nodemailer, { type Transporter } from 'nodemailer';
import type Mail from 'nodemailer/lib/mailer';
import addressparser from 'nodemailer/lib/addressparser';
import type { MailLane } from '@/lib/mailDeliveryRule';
import { type RecipientAllowlist, parseRecipientAllowlist, type MailRoute, mailRouteFor } from '@/lib/mailSinkRule';
import { isAuthRejection, smtpReplyCodeOf } from '@/lib/mailOpsRule';
import { noteRelayAuthRejected } from '@/lib/mailOpsSignal';
import { BULK_GROUP_CATEGORIES } from '@/lib/emailGroups';

// Bounded waits so an unreachable or wedged SMTP host fails fast instead of
// hanging the request that triggered the send — without these, the admin email
// panel (which verifies both channels) blocks until the platform's own timeout.
const SMTP_TIMEOUTS = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
} as const;

const smtpPort = Number(process.env.SMTP_PORT) || 587;

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: smtpPort,
  secure: smtpPort === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  ...SMTP_TIMEOUTS,
});

// ---------------------------------------------------------------------------
// Two outbound channels (#1203).
//
// A reputable relay is what gets mail that MUST reach a human into the inbox —
// a verification link, an invitation, a password reset, a message notification.
// Those go to people who may not be engaged with us at all, and one that lands
// in spam costs a user. But relays meter: Brevo's free tier is 300/day across
// everything, and this app's own scheduled mail (hourly unread digests, daily
// reminders and activity digests, weekly digests and analytics, announcements
// to every user) eats that budget without any of it being urgent.
//
// So: critical mail rides the relay, bulk/system mail keeps going out over our
// own server, ideally under a separate From identity so the two reputations
// stay independent (a digest marked as spam must not drag the password-reset
// mail down with it).
//
// The bulk channel is OPTIONAL. With SMTP_BULK_HOST unset every category falls
// back to the primary transport, which is exactly today's behaviour — so
// preview and topic environments need no extra configuration.
// ---------------------------------------------------------------------------
const bulkSmtpPort = Number(process.env.SMTP_BULK_PORT) || 587;

const bulkConfigured = Boolean(process.env.SMTP_BULK_HOST && process.env.SMTP_BULK_USER);

const bulkTransporter = bulkConfigured
  ? nodemailer.createTransport({
      host: process.env.SMTP_BULK_HOST,
      port: bulkSmtpPort,
      secure: bulkSmtpPort === 465,
      auth: {
        user: process.env.SMTP_BULK_USER,
        pass: process.env.SMTP_BULK_PASS,
      },
      ...SMTP_TIMEOUTS,
    })
  : null;

// Categories that ride the bulk channel. Everything else — including any call
// site that passes no category at all — stays on the primary transport. That
// default is deliberate: an uncategorised mail is more likely to be something
// a person is waiting for than a digest, and quietly downgrading its
// deliverability is the kind of regression nobody notices until it matters.
//
// This used to be a hand-maintained list, and it had already drifted from the
// group taxonomy it is supposed to mirror. It is now DERIVED from the groups
// marked `bulk: true` in src/lib/emailGroups.ts, so "which mail is automated
// volume?" is answered in exactly one place.
//
// One deliberate exception, unioned in below: 'retention-reminder' belongs to an
// ESSENTIAL group (a legally required notice — never unsubscribable, no List-*
// headers, no footer) that nevertheless belongs on the bulk relay. Which
// transport carries a mail is a *deliverability* decision; whether a person may
// opt out of it is a *consent* decision. They are allowed to disagree, and
// silently moving a dated blast back onto the relay that carries password
// resets would spend the reputation the channel split exists to protect.
//
// Diff vs. the hard-coded set this replaced (asserted in
// e2e/email-groups-footer.unit.spec.ts): every previous entry is still here,
// plus three additions the taxonomy already classes as automated volume —
//   + 'weekly-report'            (task_reminders; was on primary by oversight)
//   + 'meeting-series-reminder'  (new category, split out of 'meeting-reminder')
//   + 're-engagement'           (new category; that mail had none at all)
export const LEGACY_BULK_CHANNEL = new Set(['retention-reminder']);

export const BULK_CATEGORIES = new Set<string>([...BULK_GROUP_CATEGORIES, ...LEGACY_BULK_CHANNEL]);

export type MailTransport = 'primary' | 'bulk';

export function transportFor(category?: string): MailTransport {
  return bulkTransporter && category && BULK_CATEGORIES.has(category) ? 'bulk' : 'primary';
}

// ---------------------------------------------------------------------------
// Delivery modes (#2941).
//
// `request` is the transport every send has always used: one SMTP connection
// per message, opened inside the caller's request or cron tick. Two more exist
// for the mail outbox that follows this change, and NOTHING uses them yet:
//   • `drain`  — pooled, ONE connection (`maxConnections: 1`), reused for up to
//                50 messages. The queue drain sends through it, so a burst is one
//                session at the relay instead of a dozen handshakes, and its
//                pace is the budget's, never the pool's.
//   • `urgent` — short timeouts (3 s connect, 3 s greeting, 5 s socket) for the
//                critical lane sent inline: a person waiting at a sign-in screen
//                gets an answer quickly, and a slow relay sends the mail to the
//                queue instead of holding the request.
// Built on first use, per channel, so a process that never drains opens no pool.
// ---------------------------------------------------------------------------
export type DeliveryMode = 'request' | 'drain' | 'urgent';

const URGENT_TIMEOUTS = {
  connectionTimeout: 3_000,
  greetingTimeout: 3_000,
  socketTimeout: 5_000,
} as const;

function channelServer(channel: MailTransport) {
  const bulk = channel === 'bulk';
  // Read now, not at module load: these transports are built on first use, and
  // must describe the server the environment names at that moment.
  const port = (bulk ? Number(process.env.SMTP_BULK_PORT) : Number(process.env.SMTP_PORT)) || 587;
  return {
    host: bulk ? process.env.SMTP_BULK_HOST : process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: bulk ? process.env.SMTP_BULK_USER : process.env.SMTP_USER,
      pass: bulk ? process.env.SMTP_BULK_PASS : process.env.SMTP_PASS,
    },
  };
}

const modeTransports = new Map<string, Transporter>();

// Set by the test seam below only: `request` mode is then built from the
// environment on first use like the other two, instead of being the module's
// load-time transport.
let requestFromEnv = false;

/**
 * Forget the lazily built transports, so the next send builds them from the
 * CURRENT SMTP_* environment — `request` mode included from then on. Test seam
 * only: the mail queue spec points this process at a fake SMTP server it
 * controls, after this module was loaded with another environment.
 */
export function resetMailTransportsForTests(): void {
  for (const t of modeTransports.values()) t.close?.();
  modeTransports.clear();
  requestFromEnv = true;
}

/** Does a bulk relay exist? The load-time answer, or — once the test seam has
 *  re-pointed this process (`requestFromEnv`) — the current environment's. */
function bulkChannelExists(): boolean {
  return requestFromEnv ? Boolean(process.env.SMTP_BULK_HOST && process.env.SMTP_BULK_USER) : !!bulkTransporter;
}

function smtpTransport(channel: MailTransport, mode: DeliveryMode): Transporter {
  // `transportFor()` only ever answers 'bulk' when the bulk channel exists.
  const ch: MailTransport = channel === 'bulk' && bulkChannelExists() ? 'bulk' : 'primary';
  if (mode === 'request' && !requestFromEnv) return ch === 'bulk' ? bulkTransporter! : transporter;
  const key = `${ch}:${mode}`;
  let t = modeTransports.get(key);
  if (!t) {
    t =
      mode === 'drain'
        ? nodemailer.createTransport({ ...channelServer(ch), pool: true, maxConnections: 1, maxMessages: 50, ...SMTP_TIMEOUTS })
        : mode === 'urgent'
          ? nodemailer.createTransport({ ...channelServer(ch), ...URGENT_TIMEOUTS })
          : nodemailer.createTransport({ ...channelServer(ch), ...SMTP_TIMEOUTS });
    modeTransports.set(key, t);
  }
  return t;
}

// ---------------------------------------------------------------------------
// The mail sink (#2953, src/lib/mailSinkRule.ts).
//
// With MAIL_SINK_HOST set (a per-PR topic environment), every mail whose
// recipients are not all on MAIL_RECIPIENT_ALLOWLIST goes to that SMTP server —
// a Mailpit container on the box that keeps the message for a look and relays
// nothing — instead of the real relay. Chosen per mail from its recipients
// alone, never from whether the sink answers: a sink that is down fails the
// send like any relay failure (the mail is queued and retried against the
// sink), and nothing ever falls back to the relay. No auth and no TLS: the sink
// listens on the box's loopback or a private docker network only.
// Unset, this is a no-op and every mail takes `smtpTransport()` as before.
// ---------------------------------------------------------------------------
let allowlistMemo: { raw: string; list: RecipientAllowlist } | null = null;

function recipientAllowlist(): RecipientAllowlist {
  const raw = process.env.MAIL_RECIPIENT_ALLOWLIST ?? '';
  if (!allowlistMemo || allowlistMemo.raw !== raw) allowlistMemo = { raw, list: parseRecipientAllowlist(raw) };
  return allowlistMemo.list;
}

/** Every address a prepared mail is addressed to — to, cc, bcc and an explicit
 *  envelope — parsed by nodemailer's OWN address parser, so the route is
 *  judged on exactly the addresses nodemailer will hand the server (it splits
 *  on `;` too, and reads `a@x b@y` as the single address `a@x`). A copy to a
 *  stranger cannot ride an allowlisted `to`. */
function envelopeRecipients(prepared: Pick<PreparedEmail, 'to' | 'message'>): string[] {
  const out: string[] = [];
  const collect = (v: unknown): void => {
    if (!v) return;
    if (typeof v === 'string') {
      for (const a of addressparser(v, { flatten: true })) out.push(typeof a.address === 'string' ? a.address : '');
    } else if (Array.isArray(v)) v.forEach(collect);
    else if (typeof v === 'object' && typeof (v as { address?: unknown }).address === 'string') out.push((v as { address: string }).address);
    else out.push(''); // unreadable: counts as a recipient that is not allowlisted
  };
  collect(prepared.to);
  collect(prepared.message?.to);
  collect(prepared.message?.cc);
  collect(prepared.message?.bcc);
  const envelope = prepared.message?.envelope as { to?: unknown; cc?: unknown; bcc?: unknown } | undefined;
  if (envelope) {
    collect(envelope.to);
    collect(envelope.cc);
    collect(envelope.bcc);
  }
  return out;
}

/** Which way this mail goes: the relay, or the environment's sink. */
export function mailRoute(prepared: Pick<PreparedEmail, 'to' | 'message'>): MailRoute {
  return mailRouteFor(envelopeRecipients(prepared), process.env.MAIL_SINK_HOST, recipientAllowlist());
}

function sinkTransport(mode: DeliveryMode): Transporter {
  const key = `sink:${mode}`;
  let t = modeTransports.get(key);
  if (!t) {
    const server = {
      host: process.env.MAIL_SINK_HOST,
      port: Number(process.env.MAIL_SINK_PORT) || 1025,
      secure: false,
      ignoreTLS: true,
    };
    const timeouts = mode === 'urgent' ? URGENT_TIMEOUTS : SMTP_TIMEOUTS;
    t =
      mode === 'drain'
        ? nodemailer.createTransport({ ...server, pool: true, maxConnections: 1, maxMessages: 50, ...timeouts })
        : nodemailer.createTransport({ ...server, ...timeouts });
    modeTransports.set(key, t);
  }
  return t;
}

/** The transport one prepared mail goes out on: the sink when the route says
 *  so, otherwise its channel's transport for this delivery mode. */
export function transportForMail(prepared: PreparedEmail, mode: DeliveryMode): Transporter {
  return mailRoute(prepared) === 'sink' ? sinkTransport(mode) : smtpTransport(prepared.transport, mode);
}

/** The relay rejected our credentials: the operator alert's signal (#2953). */
export function noteAuthFailure(reason: string, err: unknown): void {
  if (isAuthRejection(reason, smtpReplyCodeOf(err))) noteRelayAuthRejected();
}

// A From header with a display name ("Internship CRM <noreply@…>") looks less
// like bulk/spam than a bare address.
//
// The display name is the caller's brand when it gave one. A name already
// written into SMTP_FROM ("Name <addr>") is only the DEFAULT now: it used to be
// returned verbatim, which silently dropped every tenant's brand name — so on
// such a deployment a marketing recipient got the internship name on every mail.
export function fromIdentity(brandName?: string | null, transport: MailTransport = 'primary'): { name: string; address: string } {
  // Bulk mail may carry its own sender identity (e.g. noreply@ersah.in) so that
  // digest complaints never touch the domain the password-reset mail is signed
  // with. Falls back to the primary address when unset, which keeps a
  // single-identity setup working unchanged.
  const configured =
    (transport === 'bulk' ? process.env.SMTP_BULK_FROM : undefined) ||
    process.env.SMTP_FROM ||
    (transport === 'bulk' ? process.env.SMTP_BULK_USER : undefined) ||
    process.env.SMTP_USER ||
    '';
  const angled = configured.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  const address = (angled ? angled[2] : configured).trim();
  const configuredName = angled?.[1].trim() || null;
  const name = brandName || configuredName || process.env.MAIL_FROM_NAME || 'Internship CRM';
  return { name, address };
}

export function fromHeader(brandName?: string | null, transport: MailTransport = 'primary'): string {
  const { name, address } = fromIdentity(brandName, transport);
  return address ? `${name} <${address}>` : '';
}

/**
 * One mail, fully built and ready for the wire (#2941): everything
 * `prepareEmail()` decided (consent, footer, headers, sender, channel, lane)
 * and nothing that still needs the database. The outbox (a later PR) seals it
 * into a queued row and hands it back to `deliverPrepared()`.
 */
export interface PreparedEmail {
  subscriberId?: string;
  to: string;
  subject: string;
  category?: string;
  transport: MailTransport;
  lane: MailLane;
  message: Mail.Options;
  // What the queue needs to re-run the preference gate and to place the row
  // (#2944): the group, the recipient's account and org, and the world when
  // the preference read learned it. Optional, so a hand-built mail (the e2e
  // spec's) still type-checks.
  group?: string | null;
  userId?: string | null;
  orgId?: string | null;
  world?: string | null;
}

/**
 * A primary-channel mail moved onto the bulk relay (#1690): the same message
 * under the bulk From identity — the bulk relay signs for its own domain
 * (`SMTP_BULK_FROM`), so a primary From on it would fail DMARC alignment. The
 * display name (the tenant's brand) is kept. Null when no bulk relay is
 * configured (one channel: nothing to fail over to) or the mail is not a
 * primary one.
 */
export function failoverEnvelope<E extends { transport: MailTransport; message: { from?: unknown } }>(e: E): E | null {
  if (!bulkChannelExists() || e.transport !== 'primary') return null;
  const bulk = fromIdentity(null, 'bulk');
  const from = e.message.from;
  let name: string | null = null;
  if (from && typeof from === 'object' && typeof (from as { name?: unknown }).name === 'string') name = (from as { name: string }).name;
  else if (typeof from === 'string' && from) name = addressparser(from, { flatten: true })[0]?.name || null;
  const nextFrom = !bulk.address ? from : name ? { name, address: bulk.address } : bulk.address;
  return { ...e, transport: 'bulk', message: { ...e.message, from: nextFrom } };
}

// Connectivity-only check (auth + reachability), no message sent — used by the
// opt-in `/api/health?smtp=1` probe so SMTP outages (#483) surface as a clear
// signal instead of only being visible per-user as "email never arrived".
// The bulk channel's own connectivity check. `configured: false` is not a
// failure — it means every category rides the primary transport, which is a
// valid (and the default) setup.
export async function verifyBulkSmtpConnection(): Promise<{ configured: boolean; ok: boolean; error?: string }> {
  if (!bulkTransporter) return { configured: false, ok: true };
  try {
    await bulkTransporter.verify();
    return { configured: true, ok: true };
  } catch (e) {
    return { configured: true, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// What the two channels are set to send as — shown in the admin email panel so
// the split is verifiable at a glance rather than by reading the env file.
export function mailChannelInfo() {
  return {
    primary: { host: process.env.SMTP_HOST || null, from: fromHeader(null, 'primary') || null },
    bulk: bulkTransporter
      ? { host: process.env.SMTP_BULK_HOST || null, from: fromHeader(null, 'bulk') || null }
      : null,
    bulkCategories: [...BULK_CATEGORIES],
  };
}

export async function verifySmtpConnection(): Promise<{ ok: boolean; error?: string }> {
  if (!process.env.SMTP_USER) return { ok: false, error: 'SMTP not configured' };
  try {
    await transporter.verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
