import { prisma } from '@/lib/prisma';
import { getOrgBranding } from '@/lib/orgBranding';
import { mailAccentFor } from '@/lib/accent';
import { resolveTimeZone, sameWallClock, formatInTimeZone, type ZonedPerson, readingsByZone } from '@/lib/timezone';
import { getDictionary } from '@/i18n/dictionaries';
import { type Locale, isLocale, defaultLocale } from '@/i18n/config';
import { DEFAULT_VERTICAL } from '@/lib/verticals';
import { appOriginForOrg } from '@/lib/orgLinkOrigin';
import { brandAssetPath } from '@/lib/brandRule';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { appUrl } from './links';

// Resolved branding for a transactional email (#546). When no orgId is given
// (single-tenant, or a caller without tenant context) this returns the product
// defaults, so behavior is unchanged. An unset accent falls back to the
// world default (mailAccentFor — the product blue in every world).
//
// Exported for the routes that assemble their own mail body (announcements, the
// deliverability probe): one brand rule, not a second lookup per route.
export async function emailBrand(orgId?: string | null) {
  const b = await getOrgBranding(orgId ?? null);
  // The origin every link in this org's mail points at (#2495): its own
  // product host when one is mapped and served, else NEXT_PUBLIC_APP_URL.
  // Carried on the brand because the brand is already "who is this mail
  // from" — the same org decides the logo and the host its links open.
  const appUrl = await appOriginForOrg(orgId);
  return {
    name: b.name,
    accent: b.color || mailAccentFor(b.vertical),
    // An uploaded mark (#2922) stands in for a logo URL the tenant never set:
    // absolute, on the org's own host, so a mail client can load it.
    logoUrl: b.logoUrl ?? (b.markVersion ? `${appUrl}${brandAssetPath(b.markVersion, 'mark-128')}` : null),
    supportEmail: b.supportEmail,
    vertical: b.vertical,
    appUrl,
  };
}

// A small brand header (logo if the tenant set one, otherwise the heading text).
// Every value here is tenant-supplied (Organization.brandName / brandLogoUrl /
// brandColor), so all three are attribute-escaped: unescaped, a `"` in a brand
// name or logo URL closes the attribute and the rest of the string becomes
// markup in every transactional email that org sends. `brandLogoUrl` is also
// scheme-checked on write (isSafeBrandLogoUrl) and `brandColor` must be a hex
// value; escaping here is the second layer, for rows written before those
// checks existed.
export function brandHeader(brand: { name: string; accent: string; logoUrl: string | null }, heading: string): string {
  const logo = brand.logoUrl
    ? `<img src="${esc(brand.logoUrl)}" alt="${esc(brand.name)}" style="max-height:40px;margin-bottom:12px;" />`
    : '';
  return `${logo}<h2 style="color: ${esc(brand.accent)};">${heading}</h2>`;
}

// A branded button shared by the notification templates below. The table cell is
// for Outlook on Windows, which ignores padding on an <a> and would show a tight
// strip of colour behind the words: it takes the cell's `mso-padding-alt`, every
// other client keeps the link's own padding, so the whole button stays clickable.
// One line, because a body may be rendered `white-space:pre-wrap`.
export function ctaBlock(brand: { accent: string }, url: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;"><tr><td bgcolor="${brand.accent}" style="background-color:${brand.accent};border-radius:6px;mso-padding-alt:12px 24px;"><a href="${url}" style="display:inline-block;color:#fff;padding:12px 24px;text-decoration:none;border-radius:6px;">${label}</a></td></tr></table>`;
}

// For the builders that predate per-org branding (#546): a default-world reader
// keeps the markup that mail always had, byte for byte (the same line the
// sender name draws, recipientSenderName); a reader of another world gets their
// own org's header and accent (docs/worlds.md).
export function worldHeading(brand: Awaited<ReturnType<typeof emailBrand>>, heading: string, legacy: string): string {
  return brand.vertical === DEFAULT_VERTICAL ? legacy : brandHeader(brand, heading);
}

export function worldAccent(brand: Awaited<ReturnType<typeof emailBrand>>): string {
  return brand.vertical === DEFAULT_VERTICAL ? '#2563eb' : esc(brand.accent);
}

// Per-org brands for a cron pass over many organizations — one lookup per
// distinct org per run, never one brand for the whole batch (createOriginBook's
// rule, below).
export function createBrandBook() {
  const brands = new Map<string, ReturnType<typeof emailBrand>>();
  return (orgId: string | null | undefined) => {
    const key = orgId ?? '';
    let hit = brands.get(key);
    if (!hit) brands.set(key, (hit = emailBrand(orgId ?? null)));
    return hit;
  };
}

// --- Which clock is this email on? (#1210) ----------------------------------

// Every emailed time is rendered on exactly one clock — the recipient's saved
// zone, or the deployment default when they have none — and until now nothing
// in the email said so. A reader whose zone was guessed wrong could not tell a
// wrong time from a wrong assumption about them, and had nowhere to go with it.
// This is the small print that closes the loop: name the zone, and link to the
// one place it can be corrected.
//
// Localised since #1720. It used to be deliberately English, on the grounds that
// a translated footer under an untranslated body reads as a bug — the bodies
// that carry it are translated now, so the rule points the other way: pass the
// same `locale` the body was rendered with. Omitting it still yields English,
// which is correct for the templates that have not been translated yet.
//
// `origin` (#2590): the account page it links to is the RECIPIENT'S product's,
// so the builder that already resolved the recipient's origin hands it over.
// Optional and trailing: the sync callers/specs that pass nothing keep the
// internship origin.
export function timeZoneNote(timeZone?: string | null, locale?: string | null, origin?: string): string {
  const zone = resolveTimeZone(timeZone);
  const T = getDictionary(resolveLocale(locale)).notifications.emailTimes;
  return `<p style="color:#9ca3af;font-size:12px;line-height:1.5;margin-top:20px;">
    ${esc(T.zoneNote.replace('{zone}', zone))}
    <a href="${origin ?? appUrl()}/account#timezone" style="color:#9ca3af;text-decoration:underline;">${esc(T.zoneNoteLink)}</a>.
  </p>`;
}

// "in about 7 minutes" / "in about a minute", in the recipient's language.
// Turkish and German both need the singular to be a different sentence, not a
// stripped "s", so the two cases are separate keys rather than a suffix.
export function inMinutesText(minutes: number, locale?: string | null): string {
  const T = getDictionary(resolveLocale(locale)).notifications.emailTimes;
  return minutes === 1 ? T.inOneMinute : T.inMinutes.replace('{n}', String(minutes));
}

// The second reading: the clock the organizer set the time on. Printed only when
// it is a genuinely different clock — an organizer in Berlin and an invitee in
// Paris read the identical time, and repeating it would be noise, not
// confirmation. `sameWallClock` compares offsets *at this instant*, so two zones
// that agree today and diverge across a DST change are handled correctly.
export function organizerTimeLine(
  at: Date,
  organizerTimeZone: string | null | undefined,
  recipientTimeZone: string | null | undefined,
  organizerName?: string | null,
  locale?: string | null
): string {
  if (!organizerTimeZone || sameWallClock(organizerTimeZone, recipientTimeZone, at)) return '';
  const loc = resolveLocale(locale);
  const T = getDictionary(loc).notifications.emailTimes;
  const who = organizerName
    ? esc(T.organizerTime.replace('{name}', organizerName))
    : esc(T.organizerTimeGeneric);
  return `<p style="color:#6b7280;font-size:14px;">${who}: ${formatInTimeZone(at, organizerTimeZone, { dateStyle: 'medium', timeStyle: 'short' }, dateLocale(loc))}</p>`;
}

// The same instant on everyone *else's* clock — one line per distinct clock, so
// a five-person project meeting spanning three zones prints three lines and not
// five. Only zones that actually differ from the reader's are listed: telling
// someone in Istanbul that it is also 17:00 in Istanbul for two colleagues adds
// nothing. Empty when the whole team reads the same time, which is the common
// case and should stay silent.
export function participantClocks(
  at: Date,
  viewerTimeZone: string | null | undefined,
  others: ZonedPerson[],
  locale?: string | null
): string {
  const elsewhere = others.filter((p) => !sameWallClock(p.timezone, viewerTimeZone, at));
  if (elsewhere.length === 0) return '';
  const loc = resolveLocale(locale);
  const T = getDictionary(loc).notifications.emailTimes;
  // The readings themselves take the locale as well; a translated heading over
  // rows still reading "Thu, 10 Sept" is worse than leaving both in English.
  const rows = readingsByZone(at, elsewhere, dateLocale(loc))
    .map((r) => `<li>${esc(r.names.join(', '))} — ${esc(r.when)} (${esc(r.offsetLabel)})</li>`)
    .join('');
  return `<p style="color:#6b7280;font-size:14px;margin-bottom:4px;">${esc(T.others)}</p>
    <ul style="color:#6b7280;font-size:14px;margin-top:0;padding-left:20px;">${rows}</ul>`;
}

// LOCALE (#1720): an explicit `locale` wins; otherwise the recipient's stored
// preference (every caller passes `userId`), else the default.
export async function assignedEmailLocale(locale: string | null | undefined, userId: string | null | undefined): Promise<Locale> {
  if (isLocale(locale ?? undefined)) return locale as Locale;
  if (!userId) return defaultLocale;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { preferredLanguage: true } }).catch(() => null);
  return resolveLocale(u?.preferredLanguage);
}

// --- Mentor applications (#904/#905/#933) -----------------------------------
// The only transactional emails in this file localized to the recipient: the
// applicant is never a signed-in User with an account-level language, so the
// `locale` captured on submit (src/app/apply-as-mentor/page.tsx) is all we have.
export function resolveLocale(locale?: string | null): Locale {
  return isLocale(locale ?? undefined) ? (locale as Locale) : defaultLocale;
}

// The app's locale codes are 'en' | 'tr' | 'de'; Intl wants a BCP-47 tag. Every
// helper in lib/timezone.ts defaults to 'en-GB', and bare 'en' resolves to
// en-US — which would silently flip every English mail to "Sep 10, 2026, 5:00 PM"
// while the rest of the product writes 24-hour times. #1720 is about writing the
// mails in the recipient's language, not about re-formatting the English ones,
// so English keeps the tag it always had and only tr/de change.
export function dateLocale(locale: Locale): string {
  return locale === 'en' ? 'en-GB' : locale;
}

// The title fallback (a requisition without required skills) lives with the
// rest of the match rule in src/lib/requisitionMatchRule.ts (#1401), shared
// with the admin's matching-candidates list.

export function escapeMailText(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}
