import { sweepFailures } from '@/lib/jobs/sweepFailures';
import { prisma } from '@/lib/prisma';
import { orgIdsEntitledTo } from '@/lib/subscription';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notify';
import { notificationLink } from '@/lib/notificationLink';
import { capabilitiesMemo } from '@/lib/shellCapabilities';
import { settingByOrg } from '@/lib/settingsOrg';
import { emailAllowed } from '@/lib/notificationPrefs';
import { makeConsentRenewToken } from '@/lib/consentRenew';
import { dueForReminder, makeLeaveToken } from '@/lib/reEngagement';
import { RETENTION_GRACE_DAYS } from '@/lib/retention';
import { pruneInBatches } from '@/lib/retentionPrune';
import { tenantAdminIds } from '@/lib/tenantAdmins';
import { defaultOrgId } from '@/lib/defaultOrg';
import { getDictionary } from '@/i18n/dictionaries';
import { emailDictionaryMemo, emailDictionary } from '@/i18n/emailDictionary';
import { mailHtml } from '@/lib/mailText';
import { interpolate } from '@/lib/interpolate';
import { loadSkillEdges, skillLabels } from '@/lib/skillsResolve';
import { CONSENTING_POOL_WHERE, type RequisitionMatch, matchCandidate } from '@/lib/requisitionMatchRule';
import { stageProgressOf } from '@/lib/matching/requisitionFit';
import { recordRequisitionFits } from '@/lib/requisitionFitStore';
import { defaultLocale, type Locale, isLocale } from '@/i18n/config';
import { bulkMissingRequirements } from '@/lib/documentRequirements';
import { emailGroupAllowedForCategory } from '@/lib/emailGroups';
import { type ResolvedStage, resolvePipelineStages } from '@/lib/pipelineStages';
import { notifyEvent } from '@/lib/notifications/router';
import { sameTenant } from '@/lib/orgScope';
import { activeRelationWhere, PAUSED } from '@/lib/relationLifecycle';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { createOriginBook } from './links';
import { createBrandBook, resolveLocale, worldHeading, ctaBlock, worldAccent, escapeMailText, emailBrand, brandHeader } from './layout';
import { sendEmail } from './send';
import { recordOptOut } from './unsubscribe';

// Retention re-consent (GDPR Art. 5(1)(e) + 7): when a candidate's consent is
// older than the retention limit, email them a renewal link, notify them and
// admins in-app, and stamp the send so it isn't repeated. If they don't renew
// within the grace period they surface in the admin retention review for manual
// erasure — nothing is deleted automatically.
/**
 * One in-app summary per org, to that org's admins only, carrying that org's
 * own count (#2542). `counts` is keyed by the subject's org (NULL = the default
 * org's, folded in by tenantAdminIds). Orgs with a zero count hear nothing.
 */
async function notifyAdminsPerOrg(
  counts: Map<string | null, number>,
  type: 'retention.adminSummary' | 're_engagement.adminSummary',
  link: string,
): Promise<void> {
  const byOrg = new Map<string, number>();
  const fallback = await defaultOrgId();
  for (const [org, n] of counts) {
    const key = org || fallback;
    byOrg.set(key, (byOrg.get(key) ?? 0) + n);
  }
  for (const [org, count] of byOrg) {
    if (count <= 0) continue;
    const adminIds = await tenantAdminIds(org);
    await Promise.all(adminIds.map((id) => notify(id, type, { count }, link)));
  }
}

export async function checkRetentionReminders() {
  // Each candidate is held to their OWN org's retention limit (#2628) — the
  // job sweeps every tenant with none bound. The query takes the shortest limit
  // any org has (the latest cutoff, so nobody due is missed) and each row is
  // then checked against its own org's.
  const monthsOf = settingByOrg('retentionMonths');
  const retentionMonthsOf = async (orgId: string | null) => parseInt(await monthsOf(orgId), 10) || 12;
  const cutoffFor = (m: number) => {
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - m);
    return cutoff;
  };
  const orgIds = (await prisma.organization.findMany({ select: { id: true } })).map((o) => o.id);
  const months = Math.min(...(await Promise.all([null, ...orgIds].map(retentionMonthsOf))));
  const dueCutoff = cutoffFor(months);

  const candidates = await prisma.user.findMany({
    where: {
      role: 'MENTEE',
      consentAt: { not: null, lt: dueCutoff },
      retentionReminderSentAt: null,
    },
    select: { id: true, orgId: true, fullName: true, email: true, consentAt: true, preferredLanguage: true },
  });
  const users: (typeof candidates[number] & { months: number })[] = [];
  for (const u of candidates) {
    const own = await retentionMonthsOf(u.orgId);
    if (u.consentAt && u.consentAt < cutoffFor(own)) users.push({ ...u, months: own });
  }

  // WORLDS (#2590): the renewal link opens the product the CANDIDATE's account
  // lives in — a legal notice that lands on a site where the person has no
  // account cannot be acted on, and this job sweeps every tenant. Resolved from
  // each candidate's own organization, read for the batch BEFORE the first
  // `retentionReminderSentAt` stamp so a failed read stamps nobody.
  const origins = createOriginBook();
  await origins.prefetch(users.map((u) => u.orgId));
  const brandOf = createBrandBook();
  const dictionaryOf = emailDictionaryMemo();

  // Counted per org (#2542): each org's admins hear how many of THEIR
  // candidates are up for review — the summary used to be one platform-wide
  // count sent to every tenant's admins.
  const remindedByOrg = new Map<string | null, number>();

  let reminded = 0;
  for (const u of users) {
    const renewUrl = `${await origins.urlFor(u.orgId)}/consent/renew?token=${makeConsentRenewToken(u.id)}`;
    // Legal/retention notice — always sent (not gated by marketing opt-out).
    try {
      const brand = await brandOf(u.orgId);
      const loc = resolveLocale(u.preferredLanguage);
      const copy = (await dictionaryOf(loc, u.orgId)).personMail;
      const M = copy.retention;
      const heading = esc(M.heading);
      await sendEmail({
        category: 'retention-reminder',
        locale: loc,
        to: u.email,
        // No userId (essential mail, no footer), so the org names the sender.
        orgId: u.orgId,
        subject: M.subject,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            ${worldHeading(brand, heading, `<h2 style="color:#2563eb;">${heading}</h2>`)}
            <p>${mailHtml(copy.greeting, { name: u.fullName })}</p>
            <p>${mailHtml(M.body, { months: String(u.months) })}</p>
            ${ctaBlock({ accent: worldAccent(brand) }, renewUrl, esc(M.cta))}
            <p style="color:#6b7280;font-size:12px;">${esc(M.footer)}</p>
          </div>`,
      });
    } catch (e) {
      logger.error('checkRetentionReminders email failed', { userId: u.id, error: e });
    }
    await notify(u.id, 'retention.confirm', {}, `/consent/renew?token=${makeConsentRenewToken(u.id)}`);
    await prisma.user.update({ where: { id: u.id }, data: { retentionReminderSentAt: new Date() } });
    reminded += 1;
    remindedByOrg.set(u.orgId, (remindedByOrg.get(u.orgId) ?? 0) + 1);
  }

  // Let each org's admins know how many of their candidates are up for review.
  await notifyAdminsPerOrg(remindedByOrg, 'retention.adminSummary', '/admin/retention');

  return { checked: users.length, reminded, retentionMonths: months, graceDays: RETENTION_GRACE_DAYS };
}

/**
 * "You said to write again — here we are" (#834).
 *
 * Idempotent by `reEngageNotifiedAt`: a tick that runs twice, or a container
 * that restarts mid-run, must not mail the same person twice. The stamp is
 * written per person immediately after their message, not in a batch at the
 * end, so a crash halfway through resumes rather than repeats.
 *
 * Consent is re-checked here (via dueForReminder) rather than trusted from the
 * date that was set months ago: someone can withdraw in between, and the whole
 * promise of the one-click link is that withdrawing actually stops the mail.
 */
export async function checkReEngagementReminders(opts: { userIds?: readonly string[]; since?: Date } = {}) {
  // `userIds`: "Re-invite the bench" (#1778) — the same message, the same
  // consent check and the same stamp, for the given people only.
  const people = await dueForReminder(new Date(), opts);

  // WORLDS (#2590): the one-click "leave the pool" link opens the product the
  // PERSON's account lives in. `dueForReminder()` selects no organization, so it
  // is read here for the whole batch in one query (not one per person), and the
  // origin is resolved per person from it — before the first `reEngageNotifiedAt`
  // stamp, so a failed read stamps nobody.
  const accountOf = new Map(
    people.length
      ? (
          await prisma.user.findMany({
            where: { id: { in: people.map((p) => p.id) } },
            select: { id: true, orgId: true, preferredLanguage: true },
          })
        ).map((u) => [u.id, u] as const)
      : [],
  );
  const origins = createOriginBook();
  await origins.prefetch([...accountOf.values()].map((u) => u.orgId));


  let reminded = 0;
  for (const p of people) {
    const orgId = accountOf.get(p.id)?.orgId ?? null;
    const locale = resolveLocale(accountOf.get(p.id)?.preferredLanguage);
    const leaveUrl = `${await origins.urlFor(orgId)}/re-engage?token=${makeLeaveToken(p.id)}`;
    try {
      const M = (await emailDictionary(locale, orgId)).reEngagementEmail;
      await sendEmail({
        to: p.email,
        // The bespoke leave link in the body stays: it revokes the
        // RE_ENGAGEMENT_POOL *consent*, which is a stronger and different action
        // than "stop this group of mail". The group footer is additive.
        category: 're-engagement',
        userId: p.id,
        // One host per mail (#2495): the footer follows the org the leave link
        // above was resolved from.
        orgId,
        locale,
        subject: M.subject,
        html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${p.fullName ? `<p>${esc(interpolate(M.greeting, { name: p.fullName }))}</p>` : ''}
          <p>${esc(M.body)}</p>
          ${p.reEngageNote ? `<p><em>${esc(p.reEngageNote)}</em></p>` : ''}
          <p>${esc(M.leave)} <a href="${leaveUrl}">${esc(M.leaveLink)}</a>.</p>
        </div>`,
      });
    } catch (e) {
      logger.error('checkReEngagementReminders email failed', { userId: p.id, error: e });
    }
    await notify(p.id, 're_engagement.due', {}, '/portal');
    await prisma.user.update({ where: { id: p.id }, data: { reEngageNotifiedAt: new Date() } });
    reminded += 1;
  }

  // Per org (#2542): each org's admins get THEIR pool's count, not the
  // platform's.
  const remindedByOrg = new Map<string | null, number>();
  for (const p of people) {
    const org = accountOf.get(p.id)?.orgId ?? null;
    remindedByOrg.set(org, (remindedByOrg.get(org) ?? 0) + 1);
  }
  await notifyAdminsPerOrg(remindedByOrg, 're_engagement.adminSummary', '/admin/re-engagement');
  return { checked: people.length, reminded };
}

// Only an OPEN requisition is hiring: DRAFT is unpublished, and ON_HOLD /
// FILLED / CANCELLED are all "do not send me candidates" (#1387).
const ALERTABLE_REQUISITION_STATUS = 'OPEN';

// The fit score (#2042) a requisition match needs before it is worth an e-mail.
// A nudge threshold only: the admin list and the applicant board still show
// every match, ordered — a low score never removes anybody from a list.
const ALERT_MIN_FIT = 40;

// Premium open-position match alerts (Faz 1, #530). For every company holding
// the COMPANY_NEED_MATCH_ALERTS entitlement, scan the consenting talent pool
// (the same publicProfile-only visibility as talent-pool search) for candidates
// matching an open position, and notify the company's users once per candidate.
// Repeat notifications are prevented by the CompanyNeedAlert dedupe row (the
// unique [companyId, menteeId] insert is the marker — createMany/skipDuplicates
// makes "insert-or-skip" atomic, so a candidate only ever alerts a company once).
//
// Positions come from Requisition ONLY (#1875). Until then the job also read
// the legacy CompanyNeed table (#1387 added Requisition as a second source);
// the admin form no longer writes CompanyNeed and the deploy converts every
// remaining row into a Requisition (backfill 0012, keyed on
// legacyCompanyNeedId), so a converted role still alerts — through the title
// fallback below, since a converted row has no required skills. The
// [companyId, menteeId] dedupe key is unchanged, so nobody already alerted is
// alerted again.
//
// WHO IS ENTITLED (#1733): a company whose ORG may use the feature (its plan or
// an org grant — orgIdsEntitledTo(), the set form of entitled()), OR a company
// with a legacy per-company CompanyEntitlement row (grandfathered, the same
// rule hasFeature() applies).
export async function checkRequisitionMatches() {
  const entitledOrgIds = await orgIdsEntitledTo('COMPANY_NEED_MATCH_ALERTS');
  const companies = await prisma.company.findMany({
    where: {
      AND: [
        { OR: [{ orgId: { in: entitledOrgIds } }, { entitlements: { some: { feature: 'COMPANY_NEED_MATCH_ALERTS' } } }] },
        { requisitions: { some: { status: ALERTABLE_REQUISITION_STATUS } } },
        // A suspended company keeps its open rows; candidates' names stop reaching it.
        { verificationStatus: 'VERIFIED' },
      ],
    },
    select: {
      id: true,
      orgId: true,
      name: true,
      requisitions: {
        where: { status: ALERTABLE_REQUISITION_STATUS },
        // `openings`/`filled` so a role that is open-but-fully-staffed can be
        // dropped: the API accepts status OPEN with filled === openings, and
        // Prisma cannot compare two columns in a `where`, so it is filtered
        // below in JS.
        select: {
          id: true,
          orgId: true,
          title: true,
          openings: true,
          filled: true,
          city: true,
          workMode: true,
          skills: { select: { skillId: true, required: true } },
        },
      },
      users: {
        where: { role: 'COMPANY', isActive: true },
        select: {
          id: true,
          orgId: true,
          email: true,
          fullName: true,
          preferredLanguage: true,
          emailNotifications: true,
          notificationPrefs: true,
        },
      },
    },
  });
  if (companies.length === 0) return { companies: 0, alerts: 0 };

  // The consenting talent pool — publicProfile opt-in AND an active
  // TALENT_POOL_VISIBILITY consent (#527), same visibility rule as talent-pool
  // search.
  const pool = await prisma.user.findMany({
    where: CONSENTING_POOL_WHERE,
    select: {
      id: true,
      orgId: true,
      fullName: true,
      targetPosition: true,
      city: true,
      skills: true,
      skillRows: { select: { skillId: true } },
      // The fit score's stage dimension (#2042).
      menteeRelations: { where: activeRelationWhere(), select: { pipelineStatus: true }, take: 1 },
    },
  });
  if (pool.length === 0) return { companies: companies.length, alerts: 0 };
  const stagesOfOrg = new Map<string, Promise<ResolvedStage[]>>();
  const stagesFor = (orgId: string | null) => {
    const key = orgId ?? '';
    let hit = stagesOfOrg.get(key);
    if (!hit) {
      hit = resolvePipelineStages(orgId);
      stagesOfOrg.set(key, hit);
    }
    return hit;
  };
  // A company is matched against ITS OWN tenant's pool only: this cron binds no
  // tenant context, and an alert naming another tenant's (or world's) candidate
  // is a leak with a /p/<id> link attached. NULL is the default org either side.
  const defaultId = await defaultOrgId();
  const brandOf = createBrandBook();
  const capabilitiesOf = capabilitiesMemo();

  // WORLDS (#2590): the "view profile" link opens the product the COMPANY USER's
  // account lives in, resolved per user from their own organization. Read for
  // every company user up front, before the first dedupe row is inserted (an
  // inserted row is a candidate this company will never be alerted about again).
  const origins = createOriginBook();
  await origins.prefetch(companies.flatMap((company) => company.users.map((u) => u.orgId)));
  const dictionaryOf = emailDictionaryMemo();
  let alerts = 0;
  // Recipients who opted out of match alerts, each on record (#2054).
  let skipped = 0;

  for (const company of companies) {
    // Matching the talent pool against open roles is placement work: an org
    // without the module (a MARKETING sales book) gets no alert at all —
    // skipped before any dedupe row is written, not re-branded.
    if (!(await capabilitiesOf(company.orgId)).includes('placements')) continue;
    // Two kinds of open position (#1821):
    //   - a Requisition with required skills is matched on its CANONICAL skills
    //     (`RequisitionSkill`, #1815) against the candidate's `UserSkill` rows —
    //     `requisitionSkillMatch`, adjacency-aware. This used to be impossible:
    //     the free-text skills could only be substring-matched in both
    //     directions, so "Go" or "R" matched almost every title and the
    //     required skills were left out on purpose. Canonical ids remove that
    //     objection: "Go" is one skill, not two letters.
    //   - a Requisition without skills falls back to its title, against the
    //     candidate's target position only (every row converted from the
    //     legacy CompanyNeed table lands here, #1875).
    const openReqs = company.requisitions.filter((r) => r.filled < r.openings);
    // Still reachable after the OR filter above: a company can match on having
    // open requisitions and then have every one of them fully staffed.
    if (openReqs.length === 0) continue;
    const skillOrg = company.orgId ?? defaultId;
    const allSkillIds = openReqs.flatMap((r) => r.skills.map((x) => x.skillId));
    const edges = allSkillIds.length ? await loadSkillEdges(skillOrg, allSkillIds) : [];
    const stages = await stagesFor(company.orgId);

    for (const cand of pool) {
      if (!sameTenant(cand.orgId, company.orgId, defaultId)) continue;
      // The one requisition rule (#1401) decides who matches; the fit score
      // (#2042) picks the role this candidate fits BEST and is what the mail
      // shows. Below ALERT_MIN_FIT the requisition match is not worth a nudge.
      // The alert stays a nudge: no stage moves, no application is created.
      const candidate = {
        id: cand.id,
        targetPosition: cand.targetPosition,
        skillIds: cand.skillRows.map((r) => r.skillId),
        city: cand.city,
        stageProgress: stageProgressOf(cand.menteeRelations[0]?.pipelineStatus, stages),
      };
      let best: { requisition: (typeof openReqs)[number]; match: RequisitionMatch } | null = null;
      for (const r of openReqs) {
        const m = matchCandidate(
          {
            title: r.title,
            requiredSkillIds: r.skills.map((x) => x.skillId),
            niceSkillIds: r.skills.filter((x) => !x.required).map((x) => x.skillId),
            city: r.city,
            workMode: r.workMode,
          },
          candidate,
          edges
        );
        if (m && m.fit.score >= ALERT_MIN_FIT && (!best || m.fit.score > best.match.fit.score)) best = { requisition: r, match: m };
      }
      const matched = !!best;
      if (!matched) continue;

      // Atomic dedupe: the insert succeeds only the first time; count 0 means
      // this company was already alerted about this candidate — skip silently.
      const created = await prisma.companyNeedAlert.createMany({
        data: [{ companyId: company.id, menteeId: cand.id }],
        skipDuplicates: true,
      });
      if (created.count === 0) continue;

      alerts += 1;
      // What the company was nudged with is kept, per pair (#2042).
      if (best) {
        await recordRequisitionFits(best.requisition.orgId, best.requisition.id, [{ menteeId: cand.id, fit: best.match.fit }]);
      }
      const link = `/p/${cand.id}`;
      for (const u of company.users) {
        await notify(u.id, 'need_match.newCandidate', { candidateName: cand.fullName }, link);
        // 'company-need-alert' is `opportunities`, not `digests` — the stray
        // legacy 'digest' conjunct that used to stand here was reading another
        // group's key and dropping alerts the surfaces showed as ON. It now
        // lives in opportunities.legacy.
        if (!emailGroupAllowedForCategory(u, 'company-need-alert')) {
          // Honoured — and on record (#2054).
          await recordOptOut(u.email, 'company-need-alert', 'A candidate matches your open position (not sent: opted out)');
          skipped++;
        } else {
          const base = await origins.urlFor(u.orgId);
          // In the recipient's language (#1821), naming the skills that matched
          // so the company sees WHY — exact ones, then "related" ones with the
          // required skill they stand in for.
          const locale = resolveLocale(u.preferredLanguage);
          const M = (await dictionaryOf(locale, u.orgId)).notifications.needMatchEmail;
          let skillsLine = '';
          if (best && best.match.via === 'skills') {
            const ids = [...best.match.direct, ...best.match.adjacent.flatMap((x) => [x.skillId, x.via])];
            const names = await skillLabels(skillOrg, ids, locale);
            const name = (id: string) => escapeMailText(names.get(id) ?? id);
            const parts = [
              ...best.match.direct.map(name),
              ...best.match.adjacent.map((x) => M.related.replace('{skill}', name(x.skillId)).replace('{via}', name(x.via))),
            ];
            skillsLine = `<p>${M.skills.replace('{skills}', parts.join(', '))}</p>`;
          }
          // The fit score and the role it is for (#2042) — a rule-satisfaction
          // figure, said as one, never a prediction.
          const fitLine = best
            ? `<p>${M.fit.replace('{score}', String(best.match.fit.score)).replace('{position}', escapeMailText(best.requisition.title))}</p>`
            : '';
          // Names and positions are what somebody typed: escaped like every other value.
          const body = mailHtml(
            M.body,
            {
              candidate: cand.fullName,
              company: company.name,
              position: cand.targetPosition ? ` (${cand.targetPosition})` : '',
            },
            ['candidate'],
          );
          // Through the router (#1711): the channel table and quiet hours are its.
          await brandOf(u.orgId).then((brand) => notifyEvent(u.id, 'need_match.newCandidate', { candidateName: cand.fullName }, {
            channels: ['email'],
            // One host per mail (#2495): the footer follows the same org as `base`.
            orgId: u.orgId,
            dedupeKey: `need-match:${company.id}:${cand.id}`,
            email: {
              category: 'company-need-alert',
              locale,
              subject: M.subject,
              html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                ${worldHeading(brand, M.heading, `<h2 style="color:#2563eb;">${M.heading}</h2>`)}
                <p>${mailHtml(M.greeting, { name: u.fullName })}</p>
                <p>${body}</p>
                ${fitLine}
                ${skillsLine}
                <p><a href="${base}${link}">${M.cta}</a></p>
              </div>`,
            },
          })).then((told) => {
            skipped += told.skipped;
          }).catch((error) => {
            logger.error('checkRequisitionMatches email failed', { companyId: company.id, userId: u.id, error });
          });
        }
      }
    }
  }

  return { companies: companies.length, alerts, skipped };
}

// Weekly missing-document reminders (#811). Completion is derived live from
// requirements + uploaded documents; this job stores only per-week delivery
// claims so overlapping/manual cron runs cannot notify the same recipient twice.
export async function sendWeeklyMissingDocumentReminders(now = new Date()) {
  const weekStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = weekStart.getUTCDay();
  weekStart.setUTCDate(weekStart.getUTCDate() - ((day + 6) % 7));

  const orgs = await prisma.organization.findMany({
    where: { documentRequirements: { some: { active: true, mandatory: true } } },
    select: { id: true },
  });
  // WORLDS (#2590): each RECIPIENT's link opens the product their own account
  // lives in — the mentee and the mentors on their relations are resolved
  // separately from their own `orgId`, one batched read per page below.
  const origins = createOriginBook();
  const capabilitiesOf = capabilitiesMemo();
  let claims = 0;
  let notified = 0;
  let emailed = 0;

  const remindTenant = async (org: { id: string }) => {
    let page = 1;
    let eligibleUserCount = 0;
    do {
      const result = await bulkMissingRequirements({ orgId: org.id, role: 'MENTEE', page, pageSize: 100, locale: defaultLocale });
      eligibleUserCount = result.eligibleUserCount;
      const mentees = await prisma.user.findMany({
        where: { id: { in: result.rows.map((row) => row.user.id) }, isActive: true },
        select: {
          id: true, fullName: true, email: true, orgId: true, preferredLanguage: true, emailNotifications: true, notificationPrefs: true,
          menteeRelations: {
            where: { status: 'ACTIVE', mentor: { isActive: true } },
            select: { id: true, lifecycleState: true, mentor: { select: { id: true, fullName: true, email: true, orgId: true, preferredLanguage: true, emailNotifications: true, notificationPrefs: true } } },
          },
        },
      });
      const byId = new Map(mentees.map((mentee) => [mentee.id, mentee]));
      // Before this page's claims, so a failed read leaves them unwritten.
      await origins.prefetch(
        mentees.flatMap((mentee) => [mentee.orgId, ...mentee.menteeRelations.map((relation) => relation.mentor.orgId)]),
      );

      for (const row of result.rows) {
        const mentee = byId.get(row.user.id);
        if (!mentee) continue;
        // A paused pair is not chased (#1772): a mentee whose only live
        // pairings are all paused gets no reminder, and a paused pairing's
        // mentor is not copied. A mentee with no pairing at all still is —
        // role-based requirements do not depend on one.
        const unpaused = mentee.menteeRelations.filter((relation) => relation.lifecycleState !== PAUSED);
        if (mentee.menteeRelations.length > 0 && unpaused.length === 0) continue;
        const recipients = [
          { ...mentee, relationId: null },
          ...unpaused.map((relation) => ({ ...relation.mentor, relationId: relation.id })),
        ]
          .filter((recipient, index, all) => all.findIndex((candidate) => candidate.id === recipient.id) === index);
        for (const requirement of row.missing) {
          for (const recipient of recipients) {
            const claim = await prisma.documentRequirementReminder.createMany({
              data: [{ requirementId: requirement.id, menteeId: mentee.id, recipientId: recipient.id, weekStart }],
              skipDuplicates: true,
            });
            if (claim.count === 0) continue;
            claims++;
            const locale: Locale = isLocale(recipient.preferredLanguage) ? recipient.preferredLanguage : defaultLocale;
            const t = getDictionary(locale).documentRequirements;
            const label = requirement.labels[locale] || requirement.labels.en || requirement.key;
            const isMentee = recipient.id === mentee.id;
            // A MARKETING rep's record is /sales/leads/<id>, never the mentor
            // module their shell would bounce them out of (notificationLink).
            const link = isMentee
              ? '/portal/profile#documents'
              : notificationLink(
                  'MENTOR',
                  'relation',
                  { relationId: recipient.relationId ?? undefined },
                  { capabilities: await capabilitiesOf(org.id) },
                );
            await notify(
              recipient.id,
              isMentee ? 'missing_document.self' : 'missing_document.mentor',
              isMentee ? { requirement: label } : { mentee: mentee.fullName, requirement: label },
              link
            );
            notified++;

            if (!recipient.email || !emailAllowed(recipient, 'documents') || !emailGroupAllowedForCategory(recipient, 'document-reminder')) continue;
            try {
              const brand = await emailBrand(recipient.orgId);
              const base = await origins.urlFor(recipient.orgId);
              // Through the router (#1711), the same event as the bell above; the
              // weekly claim row already made this send once per week.
              const mail = {
                channels: ['email'] as const,
                orgId: recipient.orgId,
                email: {
                category: 'document-reminder',
                locale: recipient.preferredLanguage,
                fromName: brand.name,
                subject: t.reminderSubject.replace('{requirement}', label),
                html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
                  ${brandHeader(brand, t.reminderHeading)}
                  <p>${esc(t.reminderGreeting.replace('{name}', recipient.fullName))}</p>
                  <p>${esc(t.reminderBody.replace('{requirement}', label).replace('{mentee}', mentee.fullName))}</p>
                  ${ctaBlock(brand, `${base}${link}`, t.reminderCta)}
                </div>`,
                },
              };
              if (isMentee) await notifyEvent(recipient.id, 'missing_document.self', { requirement: label }, mail);
              else await notifyEvent(recipient.id, 'missing_document.mentor', { mentee: mentee.fullName, requirement: label, relationId: recipient.relationId ?? undefined }, mail);
              emailed++;
            } catch (error) {
              logger.error('Missing document reminder email failed', { menteeId: mentee.id, recipientId: recipient.id, requirementId: requirement.id, error });
            }
          }
        }
      }
      page++;
    } while ((page - 1) * 100 < eligibleUserCount);
  };

  const failures = sweepFailures('documents.missingReminders');
  for (const org of orgs) await failures.step({ orgId: org.id }, () => remindTenant(org));
  failures.rethrow();
  return { organizations: orgs.length, claims, notified, emailed, weekStart };
}

// How long a delivery-log row is kept (#1211). The log exists to answer "did
// our mail go out?", and that question is asked within hours of a problem —
// but every row holds a recipient address, so keeping them forever would build
// a second, unmanaged store of personal data next to the one the retention
// rules already govern.
export const EMAIL_LOG_RETENTION_DAYS = 90;

/**
 * Prune the delivery ledger. Called by the daily retention job (#1678), which
 * registers it as the `emailLog` entry of the one retention registry — this is
 * no longer a line inside the 09:00 mail tick.
 *
 * Batched since #1678, and the reason is the first run rather than the steady
 * state: after a year of unpruned growth a single `DELETE ... WHERE createdAt <
 * ?` locks every matched row for the length of the statement, and every mail
 * being logged queues behind it. The steady state is a few hundred rows a day
 * either way.
 */
export async function pruneEmailLog(
  retentionDays: number = EMAIL_LOG_RETENTION_DAYS,
  opts: { batchSize?: number; budget?: number } = {}
) {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const { processed, capped } = await pruneInBatches({
    batchSize: opts.batchSize,
    budget: opts.budget,
    selectIds: async (take) =>
      (
        await prisma.emailLog.findMany({
          where: { createdAt: { lt: cutoff } },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
          take,
        })
      ).map((r) => r.id),
    handleBatch: async (ids) => (await prisma.emailLog.deleteMany({ where: { id: { in: ids } } })).count,
  });
  return { deleted: processed, cutoff, capped };
}
