import { numbersLine } from '@/lib/mailTable';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { directKeyFor } from '@/lib/conversations';
import { logger } from '@/lib/logger';
import { settingByOrg } from '@/lib/settingsOrg';
import { capabilitiesMemo } from '@/lib/shellCapabilities';
import { interactionReminderApplies } from '@/lib/salesSurface';
import { markReadUrl } from '@/lib/emailActionToken';
import { SWITCHED_OFF_SELECT, accountSwitchedOff } from '@/lib/switchedOffAccount';
import { notBenched } from '@/lib/participantState';
import { emailAllowed } from '@/lib/notificationPrefs';
import { type MenteeActivity, getMentorMenteeActivity, getSystemMenteeActivity } from '@/lib/activityReport';
import { programGrantsFor } from '@/lib/authzScope';
import { programPeopleWhere, programRelationWhere } from '@/lib/programScopeRule';
import { orgWhere } from '@/lib/tenantFilter';
import { activeAdminsByOrg } from '@/lib/tenantAdmins';
import { getLastContacts } from '@/lib/lastContact';
import { overdueBefore } from '@/lib/taskDue';
import { visibleToViewer } from '@/lib/todoVisibility';
import { formatDate } from '@/lib/relativeTime';
import { type Dictionary, getDictionary } from '@/i18n/dictionaries';
import { emailDictionaryMemo, emailDictionary } from '@/i18n/emailDictionary';
import type { Locale } from '@/i18n/config';
import { IS_DEMO_MODE } from '@/lib/demoMode';
import { dedupeKeyFor, utcDayKey, classifySmtpError, recipientHash } from '@/lib/mailDeliveryRule';
import { emailGroupAllowedForCategory } from '@/lib/emailGroups';
import { closedNow, notifyEvent } from '@/lib/notifications/router';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { createOriginBook } from './links';
import { createBrandBook, resolveLocale, worldHeading, ctaBlock, worldAccent, emailBrand } from './layout';
import { recordOptOut } from './unsubscribe';
import { sendEmail } from './send';
import { RUNNING_PROJECT_WHERE } from '@/lib/runningProject';

// Weekly per-mentor digest: stale mentees, upcoming meetings, new applications.
export async function sendWeeklyMentorDigests() {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const in7d = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const mentors = await prisma.user.findMany({
    where: { role: 'MENTOR', isActive: true, ...notBenched() },
    select: {
      id: true,
      orgId: true,
      email: true,
      fullName: true,
      emailNotifications: true,
      notificationPrefs: true,
      // #1720: this select did not fetch the language at all — the real bug
      // behind "the digest is always English". It does now.
      preferredLanguage: true,
      mentorRelations: {
        select: {
          id: true,
          menteeId: true,
          startDate: true,
          meetings: { where: { scheduledAt: { gt: now, lte: in7d } }, select: { id: true } },
        },
      },
    },
  });

  // One grouped read for every mentor's relations rather than one per mentor —
  // and the same definition of contact the attention queue uses, so the digest
  // and the dashboard cannot disagree about who is stale (lib/lastContact.ts).
  const lastContacts = await getLastContacts(
    mentors.flatMap((m) => m.mentorRelations.map((r) => ({ id: r.id, menteeId: r.menteeId }))),
  );

  // WORLDS (#2590): one digest per mentor across EVERY tenant, so the dashboard
  // button is resolved per mentor from that mentor's own organization — a
  // marketing-world mentor's digest must not send them to the internship host.
  const origins = createOriginBook();
  await origins.prefetch(mentors.map((m) => m.orgId));
  const capabilitiesOf = capabilitiesMemo();
  const digestOn = settingByOrg('weeklyDigest');
  const brandOf = createBrandBook();

  let sent = 0;
  // Opt-outs honoured this run (#2054): `sent` keeps meaning "actually sent".
  let skipped = 0;
  const dictionaryOf = emailDictionaryMemo();
  for (const m of mentors) {
    if (m.mentorRelations.length === 0) continue;
    if (!emailAllowed(m, 'digest') || !emailGroupAllowedForCategory(m, 'mentor-digest')) {
      // Honoured — and on record (#2054).
      await recordOptOut(m.email, 'mentor-digest', 'Weekly mentor digest (not sent: opted out)');
      skipped++;
      continue;
    }
    // Mentorship work (stale mentees, /mentor): a sales rep is a MENTOR row
    // with a book of leads, and gets no mentoring summary — skipped, not
    // re-branded, as checkMentorInteractionReminders does.
    if (!interactionReminderApplies(await capabilitiesOf(m.orgId))) continue;
    // The organization's own switch in the settings.
    if ((await digestOn(m.orgId)) === 'false') continue;
    const stale = m.mentorRelations.filter((r) => {
      const contact = lastContacts.get(r.id);
      return !contact || contact.at < fourteenDaysAgo;
    }).length;
    const upcoming = m.mentorRelations.reduce((n, r) => n + r.meetings.length, 0);
    const newApplications = m.mentorRelations.filter((r) => r.startDate >= weekAgo).length;

    // LOCALE (#1720): the recipient is a registered mentor, so their stored
    // `preferredLanguage` decides — no other source is needed or wanted.
    const mLocale = resolveLocale(m.preferredLanguage);
    const D = (await dictionaryOf(mLocale, m.orgId)).notifications.mentorDigestEmail;
    // The count is bolded, so each line is split on its {n} rather than
    // replaced — the number is not at the same position in all three languages.
    const countLine = (template: string, n: number) => {
      const [before, after = ''] = template.split('{n}');
      return `<li>${esc(before)}<strong>${n}</strong>${esc(after)}</li>`;
    };
    try {
      const base = await origins.urlFor(m.orgId);
      const brand = await brandOf(m.orgId);
      await notifyEvent(m.id, 'digest.mentorWeekly', {}, {
        channels: ['email'],
        orgId: m.orgId ?? null,
        dedupeKey: dedupeKeyFor({ kind: 'digest', digest: 'mentor-weekly', userId: m.id, day: utcDayKey(new Date()) }),
        email: {
          category: 'mentor-digest',
          locale: mLocale,
          subject: D.subject,
          html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            ${worldHeading(brand, esc(D.heading), `<h2 style="color:#2563eb;">${esc(D.heading)}</h2>`)}
            <p>${esc(D.greeting.replace('{name}', m.fullName))}</p>
            <ul>
              ${countLine(D.stale, stale)}
              ${countLine(D.upcoming, upcoming)}
              ${countLine(D.newApplications, newApplications)}
            </ul>
            ${ctaBlock({ accent: worldAccent(brand) }, `${base}/mentor`, esc(D.cta))}
          </div>`,
        },
      });
      sent++;
    } catch (e) {
      logger.error('Mentor digest failed', { error: e });
    }
  }
  return { mentors: mentors.length, sent, skipped };
}

/** How many people the daily table names; a mail of hundreds is cut off by the mailbox. */
const ACTIVITY_DIGEST_LIMIT = 25;

// Renders the per-mentee rows of the daily activity digest email. The list comes
// most active first; the rest is one line that counts them. Page-view /
// time-on-site columns are only meaningful for mentees who opted into activity
// tracking; they simply read 0 for those who didn't.
// `copy` is the digest block the caller already resolved for its recipient
// (vertical included, #2558); without it the table reads the base dictionary.
export function activityDigestTable(
  items: MenteeActivity[],
  locale?: string | null,
  copy?: Dictionary['notifications']['activityDigestEmail'],
  /** The recipient's page for one person; without it the name is plain text. */
  hrefOf?: (item: MenteeActivity) => string | null,
): string {
  const A = copy ?? getDictionary(resolveLocale(locale)).notifications.activityDigestEmail;
  const C = A.columns;
  // Name and last sign-in on one line, the day's numbers wrapping below it: one
  // column per number made the mail wider than a phone.
  const rest = items.slice(ACTIVITY_DIGEST_LIMIT);
  const more = rest.length
    ? `<p style="color:#6b7280;font-size:13px;">${esc(A.more.replace('{n}', String(rest.length)).replace('{quiet}', String(items.filter((m) => !m.active).length)))}</p>`
    : '';
  const rows = items
    .slice(0, ACTIVITY_DIGEST_LIMIT)
    .map((m) => {
      const login =
        m.daysSinceLogin === null
          ? A.loginNever
          : m.daysSinceLogin <= 0
            ? A.loginToday
            : A.loginDaysAgo.replace('{n}', String(m.daysSinceLogin));
      const flag = m.daysSinceLogin !== null && m.daysSinceLogin >= 7 ? ' ⚠️' : '';
      // Rounded once, before the split: 1 h 59 min 40 s is 2 h, never "1 h 60 min".
      const total = Math.round(m.timeOnSiteSec / 60);
      const hours = Math.floor(total / 60);
      const mins = total % 60;
      const onSite = `${
        hours > 0
          ? A.onSiteHours.replace('{h}', String(hours)).replace('{m}', String(mins))
          : A.onSiteMinutes.replace('{m}', String(mins))
      }, ${A.onSitePages.replace('{n}', String(m.pageViews))}`;
      const href = hrefOf?.(m);
      const name = href ? `<a href="${esc(href)}" style="color:#2563eb;">${esc(m.menteeName)}</a>` : esc(m.menteeName);
      const details = numbersLine([
        [C.onSite, onSite],
        [C.goals, m.goalsCompleted],
        [C.interactions, m.interactions],
        [C.meetings, m.meetings],
        [C.stage, m.pipelineChanges],
        [C.messages, `${m.messagesSent}/${m.messagesReceived}`],
      ]);
      return `<tr>
        <td style="padding:8px 8px 2px 0;">${name}${flag}</td>
        <td style="padding:8px 0 2px;text-align:right;white-space:nowrap;">${esc(login)}</td>
      </tr><tr>
        <td colspan="2" style="padding:0 0 8px;border-bottom:1px solid #eee;line-height:1.6;">${details}</td>
      </tr>`;
    })
    .join('');
  return `<table style="border-collapse:collapse;width:100%;font-size:13px;">
    <thead><tr style="text-align:left;color:#6b7280;">
      <th style="padding:6px 8px 6px 0;">${esc(C.mentee)}</th><th style="padding:6px 0;text-align:right;">${esc(C.login)}</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>${more}`;
}

// The overdue to-dos that ride ALONG with the daily digest (#2440).
//
// It is a block in a mail that is already going out — no new send, no new
// recipient, nothing mailed *because* a to-do is late. What counts as late is
// src/lib/taskDue.ts's answer and not a `lt: new Date()` written here: a to-do
// due TODAY is not late, and `overdueBefore()` is that rule as a query bound.
//
// The caller passes the reach: a mentor's own mentees by id, an admin's
// organisation by orgId — ProjectTask carries no orgId of its own and this runs
// in a cron with no tenant context, so the scope has to be said out loud. Reach
// is not permission, though: within it the same privacy rule applies that
// /api/todos applies to a page, and it is the one in src/lib/todoVisibility.ts.
const OVERDUE_DIGEST_LIMIT = 10;

// How far down the late-to-do list the block looks before it prints the first
// ten. The privacy filter below runs in JS — it compares two columns of the same
// row — so the query has to bring back more than it prints, or ten private lines
// at the top would hide the eleventh, readable one. It also makes "and N more"
// an actual count instead of the "and 1 more" that `take: LIMIT + 1` could say.
const OVERDUE_DIGEST_SCAN = 100;

async function overdueTodoBlock(
  reach: Prisma.ProjectTaskWhereInput,
  locale: Locale,
  recipientId: string,
  copy?: Dictionary['notifications']['activityDigestEmail'],
  withHeading = true,
): Promise<string> {
  const rows = await prisma.projectTask.findMany({
    where: {
      ...reach,
      done: false,
      archivedAt: null,
      dueDate: { lt: overdueBefore() },
      // What a closed project left undone is nobody's overdue work.
      AND: [{ OR: [{ projectId: null }, { project: { is: RUNNING_PROJECT_WHERE } }] }],
    },
    orderBy: { dueDate: 'asc' },
    take: OVERDUE_DIGEST_SCAN,
    select: {
      id: true,
      title: true,
      dueDate: true,
      // The three columns the privacy rule reads (src/lib/todoVisibility.ts).
      projectId: true,
      createdById: true,
      assigneeId: true,
      assignee: { select: { fullName: true } },
      company: { select: { name: true } },
    },
  });
  // A line somebody wrote for themselves on their own list is theirs: /api/todos
  // hides it from their mentor and from an admin alike, and a mail may not carry
  // what no page will show. Same predicate as the team list, one copy (#2440).
  const visible = visibleToViewer(rows, recipientId);
  if (visible.length === 0) return '';
  const A = copy ?? getDictionary(locale).notifications.activityDigestEmail;
  const items = visible
    .slice(0, OVERDUE_DIGEST_LIMIT)
    .map((row) => {
      const line = A.overdueLine
        .replace('{name}', row.assignee?.fullName ?? '')
        .replace('{title}', row.company ? `${row.title} (${row.company.name})` : row.title)
        // The stored value names a UTC day (src/lib/taskDue.ts § rule 2).
        .replace('{date}', row.dueDate ? formatDate(row.dueDate, locale, { timeZone: 'UTC' }) : '');
      return `<li style="margin:2px 0;">${esc(line)}</li>`;
    })
    .join('');
  const rest = visible.length > OVERDUE_DIGEST_LIMIT
    ? `<p style="color:#6b7280;font-size:12px;">${esc(A.overdueMore.replace('{n}', String(visible.length - OVERDUE_DIGEST_LIMIT)))}</p>`
    : '';
  const heading = withHeading
    ? `<h3 style="margin:20px 0 6px;color:#b91c1c;font-size:15px;">${esc(A.overdueHeading)}</h3>`
    : '';
  return `${heading}
    <ul style="margin:0;padding-left:18px;font-size:13px;color:#374151;">${items}</ul>${rest}`;
}

type DigestRecipient = {
  id: string;
  orgId: string | null;
  email: string;
  fullName: string;
  preferredLanguage: string | null;
};

// What an org without mentorship gets instead of the daily digest: the overdue
// to-dos alone, in its own brand and linking to /todos — /todos is not a
// mentorship feature, and this digest was the only mail that reminded anyone.
async function sendOverdueTodoMail(
  u: DigestRecipient,
  reach: Prisma.ProjectTaskWhereInput,
  base: string,
  brand: Awaited<ReturnType<typeof emailBrand>>
): Promise<boolean> {
  const locale = resolveLocale(u.preferredLanguage);
  const block = await overdueTodoBlock(reach, locale, u.id, undefined, false);
  if (!block) return false;
  const A = (await emailDictionary(locale, u.orgId)).notifications.activityDigestEmail;
  await notifyEvent(u.id, 'digest.overdueTodos', {}, {
    channels: ['email'],
    orgId: u.orgId ?? null,
    dedupeKey: dedupeKeyFor({ kind: 'digest', digest: 'activity-todo', userId: u.id, day: utcDayKey(new Date()) }),
    email: {
      category: 'activity-digest',
      locale: u.preferredLanguage,
      subject: A.todoSubject,
      html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
        ${worldHeading(brand, esc(A.todoSubject), `<h2 style="color:#2563eb;">${esc(A.todoSubject)}</h2>`)}
        <p>${esc(A.todoGreeting.replace('{name}', u.fullName))}</p>
        ${block}
        ${ctaBlock({ accent: worldAccent(brand) }, `${base}/todos`, esc(A.todoCta))}
      </div>`,
    },
  });
  return true;
}

/** How many sales attention lines a daily round-up lists before "and N more". */
const SALES_DIGEST_LIMIT = 15;

/**
 * The daily round-up a rep of an org WITHOUT mentorship gets instead of the
 * mentee-activity digest (#3968): the records on their own book that the
 * /sales dashboard puts in its attention queue — the same `getAttentionItems()`
 * call with the same SALES_ATTENTION_REASONS, so the mail can never list a
 * record the dashboard does not, nor nag about the "no contact in N days" rule
 * the sales surface deliberately leaves out — followed by the overdue to-dos
 * this branch already mailed on their own. Sent only when either half has
 * something; one per rep per UTC day (the router dedupes on the key).
 */
async function sendSalesDailyMail(
  u: DigestRecipient,
  todoReach: Prisma.ProjectTaskWhereInput | null,
  base: string,
  brand: Awaited<ReturnType<typeof emailBrand>>,
): Promise<boolean> {
  const { getAttentionItems } = await import('@/lib/mentorAttention');
  const { SALES_ATTENTION_REASONS, salesLeadHref } = await import('@/lib/salesSurface');
  const locale = resolveLocale(u.preferredLanguage);
  const dict = await emailDictionary(locale, u.orgId);
  const A = dict.notifications.activityDigestEmail;
  const L = dict.mentor.attention;
  const queue = await getAttentionItems(u.id, { reasons: SALES_ATTENTION_REASONS, orgId: u.orgId ?? undefined });
  // The dashboard's own labels (MentorAttentionQueue), one per sales reason:
  // `satisfies` makes a reason added to SALES_ATTENTION_REASONS a type error here.
  const label = {
    overdue: L.overdue,
    trial_expired: L.trialExpired,
    trial_no_end_date: L.trialNoEndDate,
    next_action_due: L.nextActionDue,
    close_date_passed: L.closeDatePassed,
    usage_drop: L.usageDrop,
    trial_inactive: L.trialInactive,
    free_quota_exceeded: L.freeQuotaExceeded,
    cancellation_pending: L.cancellationPending,
    decision_window_closing: L.decisionWindowClosing,
  } satisfies Record<(typeof SALES_ATTENTION_REASONS)[number], string>;
  const labelOf = (item: (typeof queue.items)[number], r: (typeof queue.items)[number]['reasons'][number]): string => {
    const raw = (label as Partial<Record<string, string>>)[r] ?? '';
    if (r === 'cancellation_pending' && item.contractEndsAt) return raw.replace('{date}', formatDate(item.contractEndsAt, locale, { timeZone: 'UTC' }));
    if (r === 'decision_window_closing' && item.decisionWindowEndsAt) return raw.replace('{date}', formatDate(item.decisionWindowEndsAt, locale, { timeZone: 'UTC' }));
    if (r === 'close_date_passed' && item.expectedCloseOn) return raw.replace('{date}', formatDate(item.expectedCloseOn, locale, { timeZone: 'UTC' }));
    return raw;
  };
  const lines = queue.items
    .slice(0, SALES_DIGEST_LIMIT)
    .map((item) => {
      const why = item.reasons.map((r) => labelOf(item, r)).filter(Boolean).join(' · ');
      return `<li style="margin:4px 0;"><a href="${base}${salesLeadHref(item.relationId)}" style="color:${worldAccent(brand)};">${esc(item.menteeName)}</a> <span style="color:#6b7280;">— ${esc(why)}</span></li>`;
    })
    .join('');
  const more = queue.items.length > SALES_DIGEST_LIMIT
    ? `<p style="color:#6b7280;font-size:12px;">${esc(A.salesMore.replace('{n}', String(queue.items.length - SALES_DIGEST_LIMIT)))}</p>`
    : '';
  const attention = lines ? `<h3 style="margin:16px 0 4px;">${esc(A.salesHeading)}</h3><ul style="padding-left:18px;">${lines}</ul>${more}` : '';
  const todos = todoReach ? await overdueTodoBlock(todoReach, locale, u.id, A) : '';
  if (!attention && !todos) return false;
  await notifyEvent(u.id, 'digest.overdueTodos', {}, {
    channels: ['email'],
    orgId: u.orgId ?? null,
    dedupeKey: dedupeKeyFor({ kind: 'digest', digest: 'activity-sales', userId: u.id, day: utcDayKey(new Date()) }),
    email: {
      category: 'activity-digest',
      locale: u.preferredLanguage,
      subject: A.salesSubject,
      html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
        ${worldHeading(brand, esc(A.salesSubject), `<h2 style="color:#2563eb;">${esc(A.salesSubject)}</h2>`)}
        <p>${esc(A.salesGreeting.replace('{name}', u.fullName))}</p>
        ${attention}
        ${todos}
        ${ctaBlock({ accent: worldAccent(brand) }, `${base}/sales`, esc(A.salesCta))}
      </div>`,
    },
  });
  return true;
}

// Daily mentee-activity digest. Each mentor gets a summary of THEIR mentees'
// activity in the last 24h; each admin gets their own org's summary. Respects the
// 'digest' email preference. Recipients with no mentees / no data are skipped.
export async function sendDailyActivityDigests() {
  const now = new Date();
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  let sent = 0;
  // Opt-outs honoured this run (#2054): `sent` keeps meaning "actually sent".
  let skipped = 0;

  const mentors = await prisma.user.findMany({
    where: { role: 'MENTOR', isActive: true, ...notBenched() },
    // #1720: `preferredLanguage` was missing here too — every recipient of this
    // digest is a registered user, so their own preference is the whole answer.
    select: { id: true, orgId: true, email: true, fullName: true, emailNotifications: true, notificationPrefs: true, preferredLanguage: true },
  });
  // WORLDS (#2590): both digests below go to people of EVERY tenant, so the
  // button is resolved per recipient from that recipient's own organization —
  // never one origin for the batch.
  const origins = createOriginBook();
  await origins.prefetch(mentors.map((m) => m.orgId));
  // Mentee activity is mentorship work: an org without the module (a MARKETING
  // sales book) gets neither half of this digest — skipped, not re-branded —
  // and only the overdue to-dos of the same reach (sendOverdueTodoMail).
  const capabilitiesOf = capabilitiesMemo();
  const brandOf = createBrandBook();
  const dictionaryOf = emailDictionaryMemo();
  for (const m of mentors) {
    if (!emailAllowed(m, 'digest') || !emailGroupAllowedForCategory(m, 'activity-digest')) {
      await recordOptOut(m.email, 'activity-digest', 'Daily activity digest (not sent: opted out)');
      skipped++;
      continue;
    }
    if (!interactionReminderApplies(await capabilitiesOf(m.orgId))) {
      // A sales rep (#3968): their attention queue and overdue to-dos in one mail.
      try {
        const leads = await prisma.mentorshipRelation.findMany({ where: { mentorId: m.id }, select: { menteeId: true } });
        if (leads.length === 0) continue;
        const reach = { assigneeId: { in: leads.map((l) => l.menteeId) } };
        if (await sendSalesDailyMail(m, reach, await origins.urlFor(m.orgId), await brandOf(m.orgId))) sent++;
      } catch (e) {
        logger.error('Sales daily mail failed', { error: e });
      }
      continue;
    }
    const items = await getMentorMenteeActivity(m.id, since);
    if (items.length === 0) continue;
    const mLocale = resolveLocale(m.preferredLanguage);
    const A = (await dictionaryOf(mLocale, m.orgId)).notifications.activityDigestEmail;
    // Their own mentees, the same people the table above is about.
    const overdue = await overdueTodoBlock(
      { assigneeId: { in: items.map((i) => i.menteeId) } },
      mLocale,
      m.id,
      A,
    );
    try {
      const base = await origins.urlFor(m.orgId);
      const brand = await brandOf(m.orgId);
      await notifyEvent(m.id, 'digest.activity', {}, {
        channels: ['email'],
        orgId: m.orgId ?? null,
        dedupeKey: dedupeKeyFor({ kind: 'digest', digest: 'activity-mentor', userId: m.id, day: utcDayKey(new Date()) }),
        email: {
          category: 'activity-digest',
          locale: mLocale,
          subject: A.subject,
          html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
            ${worldHeading(brand, esc(A.heading), `<h2 style="color:#2563eb;">${esc(A.heading)}</h2>`)}
            <p>${esc(A.greetingMentor.replace('{name}', m.fullName))}</p>
            ${activityDigestTable(items, mLocale, A, (i) => (i.relationId ? `${base}/mentor/mentees/${i.relationId}` : null))}
            ${overdue}
            ${ctaBlock({ accent: worldAccent(brand) }, `${base}/mentor/mentee-activity`, esc(A.cta))}
            <p style="color:#9ca3af;font-size:12px;">${esc(A.trackingNote)}</p>
          </div>`,
        },
      });
      sent++;
    } catch (e) {
      logger.error('Mentor activity digest failed', { error: e });
    }
  }

  // Each org's admins get THEIR org's mentees and nobody else's (#2542): this
  // used to compute one platform-wide list and mail it to every admin of every
  // tenant, i.e. one product's mentee names in the other product's inbox. A
  // NULL-org admin is the default org's (orgWhere), the rule tenantWhere()
  // applies on every screen.
  // PROGRAM_ADMINs included: each one's table is narrowed below (#1577).
  const adminsByOrg = await activeAdminsByOrg({
    id: true, orgId: true, email: true, fullName: true, emailNotifications: true, notificationPrefs: true, preferredLanguage: true,
  }, { includeProgramAdmins: true });
  const admins = [...adminsByOrg.values()].flat();
  await origins.prefetch(admins.map((a) => a.orgId));
  for (const [orgId, orgAdmins] of adminsByOrg) {
    const orgFilter = await orgWhere(orgId);
    const brand = await brandOf(orgId);
    // Mentee activity is mentorship work: an org without the module (a MARKETING
    // sales book) gets no activity table — skipped, not re-branded — only the
    // overdue to-dos of its own people (sendOverdueTodoMail).
    if (!interactionReminderApplies(await capabilitiesOf(orgId))) {
      for (const a of orgAdmins) {
        if (!emailAllowed(a, 'digest') || !emailGroupAllowedForCategory(a, 'activity-digest')) {
          await recordOptOut(a.email, 'activity-digest', 'Daily activity digest (not sent: opted out)');
          skipped++;
          continue;
        }
        // A PROGRAM_ADMIN's to-dos: the people of its programmes only (#3485).
        const todoGrants = await programGrantsFor({ id: a.id, role: 'ADMIN', orgId });
        const todoPeople = (todoGrants ? { AND: [orgFilter, programPeopleWhere(todoGrants)] } : orgFilter) as Prisma.UserWhereInput;
        try {
          if (await sendOverdueTodoMail(a, { assignee: { is: todoPeople } }, await origins.urlFor(a.orgId), brand)) sent++;
        } catch (e) {
          logger.error('Overdue to-do mail failed', { error: e });
        }
      }
      continue;
    }
    const adminItems = await getSystemMenteeActivity(since, orgFilter);
    if (adminItems.length === 0) continue;
    for (const a of orgAdmins) {
      if (!emailAllowed(a, 'digest') || !emailGroupAllowedForCategory(a, 'activity-digest')) {
        await recordOptOut(a.email, 'activity-digest', 'Daily activity digest (not sent: opted out)');
        skipped++;
        continue;
      }
      // A PROGRAM_ADMIN's table holds its own programmes' mentees only (#1577).
      const grants = await programGrantsFor({ id: a.id, role: 'ADMIN', orgId });
      const items = grants ? await getSystemMenteeActivity(since, orgFilter, programRelationWhere(grants) as Prisma.MentorshipRelationWhereInput) : adminItems;
      if (items.length === 0) continue;
      const aLocale = resolveLocale(a.preferredLanguage);
      const A = (await dictionaryOf(aLocale, a.orgId)).notifications.activityDigestEmail;
      // Their own organisation's to-dos, by the same org rule as the table —
      // a PROGRAM_ADMIN's narrowed to its programmes' people (#3485).
      const todoPeople = (grants ? { AND: [orgFilter, programPeopleWhere(grants)] } : orgFilter) as Prisma.UserWhereInput;
      const overdue = await overdueTodoBlock({ assignee: { is: todoPeople } }, aLocale, a.id, A);
      try {
        const base = await origins.urlFor(a.orgId);
        await notifyEvent(a.id, 'digest.activity', {}, {
          channels: ['email'],
          orgId: a.orgId ?? null,
          dedupeKey: dedupeKeyFor({ kind: 'digest', digest: 'activity-admin', userId: a.id, day: utcDayKey(new Date()) }),
          email: {
            category: 'activity-digest',
            locale: aLocale,
            subject: A.subjectAll,
            html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
              ${worldHeading(brand, esc(A.heading), `<h2 style="color:#2563eb;">${esc(A.heading)}</h2>`)}
              <p>${esc(A.greetingAdmin.replace('{name}', a.fullName))}</p>
              ${activityDigestTable(items, aLocale, A, (i) => `${base}/admin/candidates/${i.menteeId}`)}
              ${overdue}
              ${ctaBlock({ accent: worldAccent(brand) }, `${base}/admin/mentee-activity`, esc(A.cta))}
            </div>`,
          },
        });
        sent++;
      } catch (e) {
        logger.error('Admin activity digest failed', { error: e });
      }
    }
  }

  return { mentors: mentors.length, admins: admins.length, sent, skipped };
}

// The weekly analytics report (#541) is a report subscription now (#1905):
// every reader of the old Monday mail was seeded a `pipeline-summary`
// subscription (src/lib/jobs/reportSubscriptions.ts → seedLegacyWeeklyReports),
// sent by the hourly subscription job. docs/report-subscriptions.md.

// Unread-message digest (#667): once an hour, gather messages that have been
// unread for over UNREAD_DIGEST_AFTER_MIN minutes and not yet digested, group by
// recipient, and send ONE summary email (opt-in). Complements the instant in-app
// notification without spamming per message. Idempotent via Message.digestedAt,
// so a message is never included in more than one digest.
const UNREAD_DIGEST_AFTER_MIN = 60;

// How far back the digest looks (#2951). A message is only stamped digested
// once its recipient's digest actually left (SENT, or QUEUED and on its way),
// so a recipient whose digest did not go — opted out, refused for good — keeps
// unstamped messages. This window bounds both what each hourly run re-reads
// for them and the backlog a later digest could carry: a week-old unread line
// is not news any more.
const UNREAD_DIGEST_LOOKBACK_DAYS = 7;

export async function sendUnreadMessageDigests() {
  const now = new Date();
  const cutoff = new Date(now.getTime() - UNREAD_DIGEST_AFTER_MIN * 60 * 1000);
  const lookback = new Date(now.getTime() - UNREAD_DIGEST_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  // #1720: `preferredLanguage` was not selected here either — the highest-volume
  // mail in the app went out in English to everyone. Both sides of a relation
  // are loaded through this select, and the digest is rendered once per
  // recipient, so each half reads its own language.
  const userSelect = { id: true, orgId: true, fullName: true, email: true, emailNotifications: true, notificationPrefs: true, preferredLanguage: true, timezone: true, ...SWITCHED_OFF_SELECT } as const;
  const msgs = await prisma.message.findMany({
    // relationId is nullable since #768; the digest covers mentorship threads
    // only, so conversation-only messages are skipped (and left un-digested for
    // the conversation-layer digest to pick up later).
    where: { readAt: null, digestedAt: null, deletedForEveryoneAt: null, createdAt: { lt: cutoff, gte: lookback }, relationId: { not: null } },
    orderBy: { createdAt: 'asc' },
    include: {
      relation: { include: { mentor: { select: userSelect }, mentee: { select: userSelect } } },
    },
  });

  // Group unread messages by recipient (the participant who is NOT the sender).
  type Recipient = NonNullable<(typeof msgs)[number]['relation']>['mentor'];
  const byRecipient = new Map<
    string,
    { recipient: Recipient; items: { relationId: string; from: string; preview: string }[]; ids: string[] }
  >();
  const allIds: string[] = [];
  // What is stamped digested at the end (#2951): muted lines (a mute is a
  // decision, not a postponement) and the lines of every recipient whose
  // digest actually left. Nothing else — a digest that did not go out keeps
  // its lines for the next run.
  const stampIds: string[] = [];

  // Muted threads (#1609): a recipient who muted the pair's conversation gets
  // no digest line for it. Read once for the batch. A mentorship thread's
  // messages may not carry the conversation id yet (it is adopted lazily,
  // #1156), so the pair's directKey identifies the thread as well. The skipped
  // lines are still marked digested below — a mute is not a postponement, and
  // unmuting must not deliver a backlog of old digests.
  const recipientIds = [...new Set(msgs.flatMap((m) => (m.relation ? [m.senderId === m.relation.mentorId ? m.relation.menteeId : m.relation.mentorId] : [])))];
  const mutedRows = recipientIds.length
    ? await prisma.conversationParticipant.findMany({
        where: { userId: { in: recipientIds }, mutedUntil: { gt: now } },
        select: { userId: true, conversationId: true, conversation: { select: { directKey: true } } },
      })
    : [];
  const mutedThreads = new Set(
    mutedRows.flatMap((r) => [`c:${r.conversationId}|${r.userId}`, ...(r.conversation.directKey ? [`d:${r.conversation.directKey}|${r.userId}`] : [])]),
  );

  for (const m of msgs) {
    const rel = m.relation;
    // Defensive: the query filters relationId out, so this cannot normally fire.
    if (!rel) continue;
    allIds.push(m.id);
    const recipient = m.senderId === rel.mentorId ? rel.mentee : rel.mentor;
    const sender = m.senderId === rel.mentorId ? rel.mentor : rel.mentee;
    // A switched-off account (#4498): not mailed, and not stamped either — the
    // line ages out of the lookback, or is digested if the account comes back.
    if (accountSwitchedOff(recipient)) continue;
    // No address: nobody can ever be mailed this line, so it is settled.
    if (!recipient?.email) {
      stampIds.push(m.id);
      continue;
    }
    if (
      (m.conversationId && mutedThreads.has(`c:${m.conversationId}|${recipient.id}`)) ||
      mutedThreads.has(`d:${directKeyFor(rel.mentorId, rel.menteeId)}|${recipient.id}`)
    ) {
      stampIds.push(m.id);
      continue;
    }
    const entry = byRecipient.get(recipient.id) ?? { recipient, items: [], ids: [] };
    entry.ids.push(m.id);
    entry.items.push({
      relationId: rel.id,
      // In the recipient's language too — a deleted sender should not be the one
      // English word in an otherwise Turkish digest (#1720).
      from:
        sender?.fullName ??
        getDictionary(resolveLocale(recipient.preferredLanguage)).notifications.unreadDigestEmail.unknownSender,
      preview: m.body.slice(0, 120),
    });
    byRecipient.set(recipient.id, entry);
  }

  // WORLDS (#2590): the digest's message and mark-as-read links open the product
  // the RECIPIENT's account lives in, resolved per recipient from their own
  // `orgId`. Read for the whole batch before anything is marked digested.
  const origins = createOriginBook();
  await origins.prefetch([...byRecipient.values()].map((entry) => entry.recipient.orgId));
  const brandOf = createBrandBook();

  // An environment that can never deliver (demo, no SMTP) settles every line as
  // before: a retry there is the same SKIPPED, written to the ledger again
  // every hour.
  const neverDelivers = IS_DEMO_MODE || !process.env.SMTP_USER;
  let sent = 0;
  for (const { recipient, items, ids } of byRecipient.values()) {
    // The mail's taxonomy home is `digests`, and that is the only thing checked
    // here. The legacy 'messages' key existing opt-outs are recorded under maps
    // to direct_messages, so as a conjunct it suppressed a digest the surfaces
    // showed as ON; it is listed in digests.legacy instead.
    if (!emailGroupAllowedForCategory(recipient, 'unread-digest')) continue;
    // Quiet hours or a blackout day (#4516): the lines stay unstamped and wait
    // for the first hourly run after the window.
    if (await closedNow(recipient, recipient.orgId, now)) {
      byRecipient.delete(recipient.id);
      continue;
    }
    // LOCALE (#1720): a message recipient is always a registered participant of
    // the relation, so their own stored preference is the only input.
    const rLocale = resolveLocale(recipient.preferredLanguage);
    const base = await origins.urlFor(recipient.orgId);
    const U = getDictionary(rLocale).notifications.unreadDigestEmail;
    const one = items.length === 1;
    const rows = items
      .map((it) => {
        const safe = it.preview.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string));
        // Deliberately NO per-line reaction links here, unlike the live
        // notification. A five-item digest would carry 25 extra links, and a
        // high link count is one of the strongest spam signals there is —
        // exactly what this whole change set exists to avoid. The digest is a
        // "what did I miss" summary; reacting belongs on the message email.
        return `<li style="margin-bottom:8px;"><strong>${it.from}:</strong> ${safe || esc(U.attachment)} — <a href="${base}/messages/${it.relationId}">${esc(U.open)}</a></li>`;
      })
      .join('');
    // One link that clears the whole summary. Every item here belongs to the
    // same recipient, so marking each distinct thread read covers all of them.
    const relationIds = [...new Set(items.map((it) => it.relationId))];
    const markAllHtml = relationIds
      .map(
        (relationId, i) =>
          `<a href="${markReadUrl(relationId, recipient.id, base)}" style="color:#6b7280;">${esc(
            relationIds.length === 1 ? U.markOne : U.markNth.replace('{n}', String(i + 1)),
          )}</a>`,
      )
      .join(' · ');
    try {
      const brand = await brandOf(recipient.orgId);
      const delivery = await sendEmail({
        to: recipient.email!,
        userId: recipient.id,
        orgId: recipient.orgId,
        category: 'unread-digest',
        // One digest per recipient per hour on the queue (#2951): a run that
        // fires twice in the hour queues it once.
        dedupeKey: dedupeKeyFor({
          kind: 'digest',
          digest: 'unread',
          userId: recipient.id,
          day: now.toISOString().slice(0, 13),
        }),
        locale: rLocale,
        // One and many are separate keys, not an appended "s": Turkish puts the
        // count before an uninflected noun and German inflects the noun itself.
        subject: one ? U.subjectOne : U.subjectMany.replace('{n}', String(items.length)),
        html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
          ${worldHeading(brand, esc(U.heading), `<h2 style="color:#2563eb;">${esc(U.heading)}</h2>`)}
          <p>${esc(
            (one ? U.greetingOne : U.greetingMany.replace('{n}', String(items.length))).replace(
              '{name}',
              recipient.fullName,
            ),
          )}</p>
          <ul style="padding-left:18px;">${rows}</ul>
          <p style="font-size:13px;color:#6b7280;">${markAllHtml}</p>
          <p style="font-size:12px;color:#9ca3af;">${esc(U.footer)}</p>
        </div>`,
      });
      // SENT, or QUEUED and on its way: these lines are digested. SKIPPED is
      // not — the lines wait for a run whose digest leaves (#2951).
      if (delivery !== 'SKIPPED') stampIds.push(...ids);
      if (delivery !== 'SKIPPED') sent++;
    } catch (e) {
      // A permanent refusal (a 5xx for this mailbox) is final: stamp the lines,
      // or the next hourly run builds a fresh digest under a new hour key and
      // bounces off the same mailbox again for the whole lookback week — the
      // reputation damage this queue exists to prevent. Only a failure that a
      // later run could get past leaves them unstamped. Never the relay's text:
      // it can echo the address.
      const cls = classifySmtpError(e);
      if (!cls.retryable) stampIds.push(...ids);
      logger.error('Unread message digest failed', {
        kind: cls.kind,
        reason: cls.reason,
        settled: !cls.retryable,
        rcpt: recipientHash(recipient.email ?? '').slice(0, 16),
      });
    }
  }

  // Stamp what was settled above — and ONLY that (#2951). This used to stamp
  // every considered message, so a recipient whose digest failed lost those
  // lines for good. An opted-out recipient's lines stay unstamped too and age
  // out of the lookback window; switching the digest back on brings at most a
  // week of them.
  if (neverDelivers) stampIds.push(...[...byRecipient.values()].flatMap((entry) => entry.ids));
  const toStamp = [...new Set(stampIds)];
  for (let i = 0; i < toStamp.length; i += 1000) {
    await prisma.message.updateMany({ where: { id: { in: toStamp.slice(i, i + 1000) } }, data: { digestedAt: now } });
  }
  return { sent, considered: allIds.length, digested: toStamp.length };
}
