import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { startOfUtcDay } from '@/lib/calendarDay';
import { logger } from '@/lib/logger';
import { notify } from '@/lib/notify';
import { notificationLink, type NotificationRole } from '@/lib/notificationLink';
import { capabilitiesMemo } from '@/lib/shellCapabilities';
import { interactionReminderApplies, dormantCheckInApplies } from '@/lib/salesSurface';
import { notBenched } from '@/lib/participantState';
import { settingsOrgOfRow } from '@/lib/settingsOrg';
import { withSettingsCache, resolveSettingRaw } from '@/lib/settingsResolver';
import { emailAllowed, notificationCategoryAllowed } from '@/lib/notificationPrefs';
import { findDormantFirstContacts } from '@/lib/dormantFirstContact';
import { getLastContacts } from '@/lib/lastContact';
import { emailDictionaryMemo } from '@/i18n/emailDictionary';
import { mailHtml } from '@/lib/mailText';
import { interpolate } from '@/lib/interpolate';
import { nextActionDueBefore, isNextActionReminderDue } from '@/lib/nextActionRule';
import { isLocale, defaultLocale, type Locale } from '@/i18n/config';
import { utcWeekStart } from '@/lib/week';
import { SUBMITTED_WEEKLY_REPORT_STATUSES } from '@/lib/weeklyReports';
import { utcDayKey } from '@/lib/mailDeliveryRule';
import { emailGroupAllowedForCategory } from '@/lib/emailGroups';
import { DEFAULT_VERTICAL } from '@/lib/verticals';
import { type ResolvedStage, resolvePipelineStages } from '@/lib/pipelineStages';
import { isStageOverdue } from '@/lib/stageClock';
import { resolveStageEscalations, resolveSlaDayRule } from '@/lib/stageSla';
import { openBreach, claimEscalation, escalationRecipients, resolveBreaches } from '@/lib/slaBreach';
import { mentorAlreadyTold, SLA_LEVEL_MENTOR, escalationDue, daysOverdue } from '@/lib/slaLadderRule';
import { notifyEvent } from '@/lib/notifications/router';
import { deliverCheckInOnChat } from '@/lib/chat/dormantInChat';
import { activeRelationWhere } from '@/lib/relationLifecycle';
import { PORTAL_LINKS } from '@/lib/portalLinks';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { createOriginBook } from './links';
import { resolveLocale, ctaBlock, createBrandBook, worldHeading, emailBrand, brandHeader } from './layout';

export async function checkMentorInteractionReminders() {
  return withSettingsCache(checkMentorInteractionRemindersInner);
}

async function checkMentorInteractionRemindersInner() {
  // `reminderDays` is each relation's OWN org's (#2628) and, inside it, its own
  // programme's (#1621): this job sweeps every tenant with none bound, and an
  // unqualified read is the global row — not the number any tenant admin set.
  // Resolved per relation, inside the loop; the bound settings cache makes that
  // one query per distinct (org, programme), not one per relation.
  const staleCutoffFor = async (orgId: string | null, programId: string | null) => {
    const days = parseInt(
      await resolveSettingRaw('reminderDays', { orgId: await settingsOrgOfRow(orgId), programId }),
      10,
    ) || 14;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    return cutoff;
  };

  const allActive = await prisma.mentorshipRelation.findMany({
    // Not a paused pair (#1772): nobody is expected to log anything during a pause.
    // A mentor whose account is off cannot act on it (#4498), and marking the pair
    // "told" would take the bell away from the mentor who takes it over.
    where: { ...activeRelationWhere(), mentor: { isActive: true } },
    include: {
      mentor: true,
      mentee: true,
    },
  });
  // Mentorship work only (#2580 review): a vertical without the `mentorship`
  // module — a MARKETING sales book — gets neither this mail nor the bell, the
  // same line the sales attention queue draws by leaving `inactive` out.
  const capabilitiesOf = capabilitiesMemo();
  const activeRelations: typeof allActive = [];
  for (const relation of allActive) {
    if (interactionReminderApplies(await capabilitiesOf(relation.orgId))) activeRelations.push(relation);
  }

  // "Contact" is not "a row in InteractionLog": a mentor who is mid-thread with
  // a mentee in the app's messaging has been in touch, and nagging them to log
  // it is how this reminder taught mentors to ignore it. Same rule and same
  // implementation as the in-app attention queue (lib/lastContact.ts).
  const lastContacts = await getLastContacts(
    activeRelations.map((relation) => ({ id: relation.id, menteeId: relation.menteeId })),
  );

  const remindersToSend: typeof activeRelations = [];

  // People who signed up, got their first message and were never heard from
  // again would otherwise be reminded about daily, forever. The mentor already
  // did their part there, so they are dropped from this nudge exactly as they
  // are dropped from the in-app attention queue (see lib/dormantFirstContact.ts).
  const dormant = await findDormantFirstContacts(
    activeRelations.map((relation) => ({
      id: relation.id,
      orgId: relation.orgId,
      menteeId: relation.menteeId,
      pipelineStatus: relation.pipelineStatus,
      stageDeadline: relation.stageDeadline,
    })),
  );

  for (const relation of activeRelations) {
    if (dormant.has(relation.id)) continue;
    const lastContact = lastContacts.get(relation.id);
    const stale = !lastContact || lastContact.at < (await staleCutoffFor(relation.orgId, relation.cohortId));
    if (stale) {
      remindersToSend.push(relation);
      // In-app notification once per staleness episode (#573): only when we
      // haven't already flagged this stretch of inactivity. In-app bell items
      // are always created (consistent with deadline/retention notifications);
      // email opt-out is handled separately below.
      if (!relation.stalenessReminderSentAt) {
        await notify(
          relation.mentorId,
          'stale_mentee.noContact',
          { menteeName: relation.mentee.fullName },
          `/mentor/mentees/${relation.id}`
        );
        await prisma.mentorshipRelation.update({
          where: { id: relation.id },
          data: { stalenessReminderSentAt: new Date() },
        });
      }
    } else if (relation.stalenessReminderSentAt) {
      // Mentee is active again — clear the flag so a future staleness episode
      // re-notifies the mentor.
      await prisma.mentorshipRelation.update({
        where: { id: relation.id },
        data: { stalenessReminderSentAt: null },
      });
    }
  }

  // One email per MENTOR, not per relation. This job runs daily, so a mentor
  // with 7 stale mentees used to get 7 separate mails every single day — and
  // unlike every other scheduled job it never consulted the recipient's
  // preferences, so there was no way to turn them off. Grouped + opt-out aware
  // ('deadlines', the same category as the stage-deadline nudge): one summary
  // listing each mentee and how long it has been.
  const byMentor = new Map<string, typeof remindersToSend>();
  for (const relation of remindersToSend) {
    const list = byMentor.get(relation.mentorId) ?? [];
    list.push(relation);
    byMentor.set(relation.mentorId, list);
  }

  // WORLDS (#2590): this job sweeps EVERY tenant with no session, and its
  // recipients are mentors of different products. The dashboard link is resolved
  // per MENTOR from that mentor's own organization (one batched read up front,
  // before anything is stamped) — never once for the run.
  const origins = createOriginBook();
  await origins.prefetch([...byMentor.values()].map((relations) => relations[0].mentor.orgId));

  const dictionaryOf = emailDictionaryMemo();
  let emailed = 0;
  for (const relations of byMentor.values()) {
    const mentor = relations[0].mentor;
    if (!mentor.email || !emailAllowed(mentor, 'deadlines') || !emailGroupAllowedForCategory(mentor, 'interaction-reminder')) continue;
    const base = await origins.urlFor(mentor.orgId);
    const loc = resolveLocale(mentor.preferredLanguage);
    const copy = (await dictionaryOf(loc, mentor.orgId)).mentorshipMail;
    const M = copy.interactionReminder;

    // Each name opens that person's record, on the recipient's own product.
    const capabilities = await capabilitiesOf(mentor.orgId);
    const rows = relations
      .map((relation) => {
        const lastDate = lastContacts.get(relation.id)?.at;
        const daysSince = lastDate
          ? Math.floor((Date.now() - lastDate.getTime()) / (1000 * 60 * 60 * 24))
          : null;
        const since = daysSince !== null
          ? daysSince === 1 ? M.sinceOne : interpolate(M.sinceMany, { n: String(daysSince) })
          : M.never;
        return `<li style="margin-bottom:6px;"><a href="${base}${notificationLink('MENTOR', 'relation', { relationId: relation.id }, { capabilities })}" style="color:#2563eb;"><strong>${esc(relation.mentee.fullName)}</strong></a> — ${esc(since)}</li>`;
      })
      .join('');

    try {
      // Through the router (#1711): the channel table, quiet hours and the ledger
      // are its. One summary per mentor and day, however often the job runs.
      const told = await notifyEvent(mentor, 'stale_mentee.noContact', { menteeName: relations[0].mentee.fullName }, {
        channels: ['email'],
        orgId: mentor.orgId,
        dedupeKey: `interaction-reminder:${new Date().toISOString().slice(0, 10)}`,
        email: {
          category: 'interaction-reminder',
          locale: loc,
          subject: relations.length === 1
            ? interpolate(M.subjectOne, { name: relations[0].mentee.fullName })
            : interpolate(M.subjectMany, { n: String(relations.length) }),
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
              <h2 style="color: #2563eb;">${esc(M.heading)}</h2>
              <p>${mailHtml(copy.greeting, { name: mentor.fullName })}</p>
              <p>${esc(M.intro)}</p>
              <ul style="padding-left:18px;">${rows}</ul>
              <p>${esc(M.outro)}</p>
              ${ctaBlock({ accent: '#2563eb' }, `${base}/mentor`, esc(M.cta))}
            </div>
          `,
        },
      });
      emailed += told.queued + told.sent;
    } catch (e) {
      logger.error('checkMentorInteractionReminders email failed', { mentorId: relations[0].mentorId, error: e });
    }
  }

  return {
    checked: activeRelations.length,
    reminded: remindersToSend.length,
    emailed,
  };
}

// The stage-SLA escalation ladder (#1722). Every relation past its stage
// deadline has ONE open SlaBreach for that deadline; this sweep opens it
// (level 1: the mentor is told — the reminder this job always sent, still once
// per deadline), climbs it (level 2: the org's administrators, once the stage's
// `escalateAfterDays` have passed without a move, unless acknowledged or
// snoozed) and closes the ones that no longer stand. The rule is
// src/lib/slaLadderRule.ts; the table's only writer is src/lib/slaBreach.ts.
// A stage move closes its breach on the spot (stageChangeEffects.ts) — this
// sweep is the backstop for everything else that ends one.
//
// THE FIRST RUN AFTER THE DEPLOY sends nothing it already sent: a breach that
// opens on a relation whose `deadlineReminderSentAt` is set adopts level 1
// silently (`mentorAlreadyTold`). Every write of a new deadline clears that
// stamp, so it can only mean "this deadline was reminded about". The stamp is
// still written when level 1 is sent, so it keeps meaning that.
//
// Both channels of both rungs go through the same 'deadlines' gate: the bell
// through notifyEvent() (category 'deadlines'), the mail inline through
// sendEmail() under 'stage-deadline' after the same preference checks —
// the router's e-mail channel only enqueues a job no worker consumes yet
// (see src/lib/securityNotices.ts, which made the same call).
//
// PER RELATION HERE IS CORRECT, and that is a decision rather than an oversight
// (#2287 asked for it to be settled rather than left ambiguous). The cap the
// dormant and weekly-report sweeps had to fix was "one HUMAN, N identical
// messages": a mentee with two ACTIVE mentorships received the same mail twice.
// This sweep's recipient is the MENTOR (or an admin), and each message is about
// a different mentee — same person, different content, no duplicate.
// Collapsing them would drop a deadline on the floor. If volume ever needs
// fixing it is a digest, not a per-person cap.
export async function checkStageDeadlineReminders() {
  const now = new Date();
  // Whether a deadline is still actionable is the ONE stage-clock rule every
  // surface reads (`isStageOverdue`, src/lib/stageClock.ts, #1724), fed the
  // tenant's own stages (#1884) and the re-engagement pool as `paused`.
  // Stages and escalation settings are resolved once per org per run; the job
  // has no session, so the relation's own orgId decides.
  const stagesByOrg = new Map<string, Promise<ResolvedStage[]>>();
  const stagesOf = (orgId: string | null) => {
    const key = orgId ?? '';
    let hit = stagesByOrg.get(key);
    if (!hit) {
      hit = resolvePipelineStages(orgId);
      stagesByOrg.set(key, hit);
    }
    return hit;
  };
  // Per relation SCOPE, not per org (#3204): a cohort or mentor override may
  // carry its own rung (or inherit the org's) — memoised per scope per run.
  const escalationsByScope = new Map<string, Promise<Map<string, number>>>();
  const escalationsOf = (rel: { orgId: string | null; cohortId: string | null; mentorId: string }) => {
    const key = `${rel.orgId ?? ''}|${rel.cohortId ?? ''}|${rel.mentorId}`;
    let hit = escalationsByScope.get(key);
    if (!hit) {
      hit = resolveStageEscalations({ orgId: rel.orgId, cohortId: rel.cohortId, mentorId: rel.mentorId });
      escalationsByScope.set(key, hit);
    }
    return hit;
  };
  const brandOf = createBrandBook();
  const dictionaryOf = emailDictionaryMemo();
  // One business-day rule per programme for the tick (#1638).
  const dayRules = new Map<string, ReturnType<typeof resolveSlaDayRule>>();
  const dayRuleOf = (rel: { orgId: string | null; cohortId: string | null }) => {
    const key = `${rel.orgId ?? ''}|${rel.cohortId ?? ''}`;
    let hit = dayRules.get(key);
    if (!hit) {
      hit = resolveSlaDayRule({ orgId: rel.orgId, cohortId: rel.cohortId });
      dayRules.set(key, hit);
    }
    return hit;
  };

  const candidates = await prisma.mentorshipRelation.findMany({
    // Not a paused pair (#1772): its clock is frozen (stageClockPatch), this is the second guard.
    where: { ...activeRelationWhere(), stageDeadline: { lt: startOfUtcDay(now) } },
    include: {
      mentor: {
        select: {
          id: true,
          email: true,
          fullName: true,
          emailNotifications: true,
          notificationPrefs: true,
          preferredLanguage: true,
        },
      },
      mentee: { select: { id: true, fullName: true, reEngageAt: true } },
      slaBreaches: {
        where: { resolvedAt: null },
        select: { id: true, dueAt: true, level: true, acknowledgedAt: true, snoozedUntil: true },
      },
    },
  });

  let reminded = 0;
  let adopted = 0;
  let escalated = 0;
  // The breaches that still stand after this pass; every other open one closes.
  const standing = new Set<string>();

  for (const rel of candidates) {
    const overdue = isStageOverdue(
      { stageDeadline: rel.stageDeadline, pipelineStatus: rel.pipelineStatus, paused: rel.mentee.reEngageAt != null },
      await stagesOf(rel.orgId),
      now.getTime()
    );
    if (!overdue || !rel.stageDeadline) continue;
    const dueAt = rel.stageDeadline;

    // The open breach for THIS deadline. One for an older deadline (moved by
    // hand without a stage move) is not standing and closes below.
    let breach = rel.slaBreaches.find((b) => b.dueAt.getTime() === dueAt.getTime()) ?? null;
    if (!breach) {
      const opened = await openBreach({ orgId: rel.orgId, relationId: rel.id, stageKey: rel.pipelineStatus, dueAt, now });
      if (opened) {
        if (mentorAlreadyTold(rel.deadlineReminderSentAt)) {
          adopted++;
        } else {
          // A MARKETING rep's record is /sales/leads/<id> (#2580); notificationLink
          // keeps /mentor/mentees/<id> for everyone else.
          await notifyEvent(
            rel.mentor,
            'deadline.stagePassed',
            { menteeName: rel.mentee.fullName, relationId: rel.id },
            { channels: ['inApp'], orgId: rel.orgId, dedupeKey: `sla-breach:${opened.id}:1` }
          );
          if (emailAllowed(rel.mentor, 'deadlines') && emailGroupAllowedForCategory(rel.mentor, 'stage-deadline')) {
            const preferredLanguage = rel.mentor.preferredLanguage ?? undefined;
            const locale = isLocale(preferredLanguage) ? preferredLanguage : defaultLocale;
            const emailText = (await dictionaryOf(locale, rel.orgId)).notifications.deadlineEmail;
            const subject = emailText.subject.replace('{mentee}', rel.mentee.fullName);
            const greeting = mailHtml(emailText.greeting, { mentor: rel.mentor.fullName });
            const body = mailHtml(emailText.body, { mentee: rel.mentee.fullName }, ['mentee']);
            // Say which day mode produced the date, so a mentor questioning it can see why (#1638).
            const dayNote = (await dayRuleOf(rel)).mode === 'business' ? `<p style="color:#6b7280;font-size:13px;">${esc(emailText.businessDays)}</p>` : '';
            // Through the router (#1711), the same event and key as the bell above:
            // the mail is the copy built here, sent as-is, once per breach rung.
            await brandOf(rel.orgId).then((brand) => notifyEvent(
              rel.mentor,
              'deadline.stagePassed',
              { menteeName: rel.mentee.fullName, relationId: rel.id },
              {
                channels: ['email'],
                // The record's org — the same one that picks the bell's link above.
                orgId: rel.orgId,
                dedupeKey: `sla-breach:${opened.id}:1`,
                email: {
                  category: 'stage-deadline',
                  locale: rel.mentor.preferredLanguage,
                  subject,
                  html: `${worldHeading(brand, esc(subject), '')}<p>${greeting}</p><p>${body}</p>${dayNote}`,
                },
              },
            )).catch((error) => {
              logger.error('checkStageDeadlineReminders email failed', { relationId: rel.id, mentorId: rel.mentorId, error });
            });
          }
          await prisma.mentorshipRelation.update({ where: { id: rel.id }, data: { deadlineReminderSentAt: now } });
          reminded++;
        }
        breach = { id: opened.id, dueAt, level: SLA_LEVEL_MENTOR, acknowledgedAt: null, snoozedUntil: null };
      } else {
        // Another tick opened it between our read and our insert; it is
        // standing, and that tick owns its first rung.
        const existing = await prisma.slaBreach.findFirst({
          where: { relationId: rel.id, dueAt, resolvedAt: null },
          select: { id: true, dueAt: true, level: true, acknowledgedAt: true, snoozedUntil: true },
        });
        if (!existing) continue;
        breach = existing;
      }
    }
    standing.add(breach.id);

    const escalateAfterDays = (await escalationsOf(rel)).get(rel.pipelineStatus);
    if (!escalationDue(breach, escalateAfterDays, now)) continue;
    if (!(await claimEscalation(breach.id, breach.level, now))) continue;
    escalated++;
    const days = daysOverdue(dueAt, now);
    const admins = await escalationRecipients(rel.orgId, rel);
    await notifyEvent(
      admins,
      'deadline.slaEscalated',
      { menteeName: rel.mentee.fullName, mentorName: rel.mentor.fullName, days: String(days), relationId: rel.id, menteeId: rel.menteeId },
      { channels: ['inApp'], orgId: rel.orgId, dedupeKey: `sla-breach:${breach.id}:${breach.level + 1}` }
    );
    for (const admin of admins) {
      if (!emailAllowed(admin, 'deadlines') || !emailGroupAllowedForCategory(admin, 'stage-deadline')) continue;
      const preferredLanguage = admin.preferredLanguage ?? undefined;
      const locale = isLocale(preferredLanguage) ? preferredLanguage : defaultLocale;
      const emailText = (await dictionaryOf(locale, rel.orgId)).notifications.slaEscalationEmail;
      const subject = emailText.subject.replace('{mentee}', rel.mentee.fullName).replace('{days}', String(days));
      const greeting = emailText.greeting.replace('{admin}', esc(admin.fullName));
      const body = emailText.body
        .replace('{mentee}', `<strong>${esc(rel.mentee.fullName)}</strong>`)
        .replace('{mentor}', esc(rel.mentor.fullName))
        .replace('{days}', String(days));
      // Through the router (#1711), the same event and key as the bell above.
      await brandOf(rel.orgId).then((brand) => notifyEvent(
        admin,
        'deadline.slaEscalated',
        { menteeName: rel.mentee.fullName, mentorName: rel.mentor.fullName, days: String(days), relationId: rel.id, menteeId: rel.menteeId },
        {
          channels: ['email'],
          orgId: rel.orgId,
          dedupeKey: `sla-breach:${breach.id}:${breach.level + 1}`,
          email: {
            category: 'stage-deadline',
            locale: admin.preferredLanguage,
            subject,
            html: `${worldHeading(brand, esc(subject), '')}<p>${greeting}</p><p>${body}</p>`,
          },
        },
      )).catch((error) => {
        logger.error('SLA escalation email failed', { relationId: rel.id, adminId: admin.id, error });
      });
    }
  }

  // Close every open breach that did not stand this pass: the deadline was
  // cleared or moved, the relation left ACTIVE, its stage stopped the clock,
  // or the mentee went into the pool.
  const open = await prisma.slaBreach.findMany({ where: { resolvedAt: null }, select: { id: true } });
  const resolved = await resolveBreaches({ ids: open.filter((b) => !standing.has(b.id)).map((b) => b.id) }, now);

  // The owner's own follow-up dates (#2563) ride on this same job: the issue
  // asked for no second timer and no new notification category, and "a record
  // needs you on a date" is exactly what the 'deadlines' / 'stage-deadline'
  // pair already means (the trial ladder made the same call, #2412).
  const nextActions = await checkNextActionReminders(now);

  return { reminded, adopted, escalated, resolved, nextActions };
}

// Remind each owner once on the day of the next action they wrote on a record
// (#2563). The rule — calendar day in UTC, on-or-before today, caught up after
// a missed tick, re-armed only by moving the date — is lib/nextActionRule.ts.
//
// CLAIM FIRST, THEN SEND. The guard is a conditional `updateMany` on the exact
// date that was read (`nextActionAt` unchanged AND `nextActionRemindedAt`
// still null), the shape `checkStageDeadlineReminders` above lacks and the
// trial sweep's claim rows have: two overlapping ticks cannot both win, and an
// owner who moved the date between the read and the claim gets the NEW date's
// reminder on its own day rather than a stale one now. A failed mail after a
// won claim is not retried — the same trade the other sweeps make; the bell
// row is written first and the record reaches the attention queue the next
// day regardless, so the follow-up is not lost in silence.
//
// A failed BELL write is different: nothing reached the owner at all, so the
// claim is released (conditionally, on the exact stamp this tick wrote) and
// the next tick tries again, mail included. Every record runs in its own
// try/catch — one bad row must not skip the rest of the tick, nor reject the
// all-jobs `/api/cron` batch this sweep rides inside.
export async function checkNextActionReminders(now = new Date()) {
  const due = await prisma.mentorshipRelation.findMany({
    where: {
      // Not a paused pair (#1772): the follow-up waits for the resume like everything else.
      ...activeRelationWhere(),
      nextActionAt: { lt: nextActionDueBefore(now) },
      nextActionRemindedAt: null,
      // An owner whose account is off is not reminded, and the date stays unclaimed
      // for whoever takes the record over (#4498).
      mentor: { isActive: true },
    },
    select: {
      id: true,
      orgId: true,
      menteeId: true,
      nextActionAt: true,
      nextActionNote: true,
      nextActionRemindedAt: true,
      company: { select: { name: true } },
      mentee: { select: { fullName: true } },
      mentor: {
        select: {
          id: true,
          role: true,
          orgId: true,
          email: true,
          fullName: true,
          emailNotifications: true,
          notificationPrefs: true,
          preferredLanguage: true,
        },
      },
    },
  });

  // WORLDS (#2590): the owner's own organization decides which product the
  // reminder's link opens. Read for the whole batch BEFORE the first claim below,
  // so a failure here costs nothing (no record has been marked reminded yet) and
  // the next tick simply tries again.
  const origins = createOriginBook();
  await origins.prefetch(due.map((rel) => rel.mentor.orgId));

  let reminded = 0;
  let failures = 0;
  const capabilitiesOf = capabilitiesMemo();
  const brandOf = createBrandBook();
  const dictionaryOf = emailDictionaryMemo();
  for (const rel of due) {
    if (!isNextActionReminderDue(rel, now)) continue;
    const claim = await prisma.mentorshipRelation.updateMany({
      where: { id: rel.id, nextActionAt: rel.nextActionAt, nextActionRemindedAt: null },
      data: { nextActionRemindedAt: now },
    });
    // Another tick won, or the owner changed the date in between. Quiet: one
    // of the contenders is supposed to lose.
    if (claim.count === 0) continue;
    const owner = rel.mentor;
    // What the bell and the mail call this record: the account for a funnel
    // record with a company, else the person — the trial sweep's fallback.
    const name = rel.company?.name ?? rel.mentee.fullName;
    const link = notificationLink(
      owner.role as NotificationRole,
      'relation',
      { relationId: rel.id, menteeId: rel.menteeId },
      { capabilities: await capabilitiesOf(rel.orgId) },
    );
    try {
      if (notificationCategoryAllowed(owner, 'deadlines')) {
        await notify(owner.id, 'deadline.nextActionDue', { name }, link);
      }
    } catch (error) {
      failures += 1;
      logger.error('Next action reminder bell failed', { relationId: rel.id, userId: owner.id, error: String(error) });
      // Give the reminder back so the next tick retries it. Conditional on our
      // own stamp: an owner who moved the date meanwhile already re-armed it.
      await prisma.mentorshipRelation
        .updateMany({
          where: { id: rel.id, nextActionAt: rel.nextActionAt, nextActionRemindedAt: now },
          data: { nextActionRemindedAt: null },
        })
        .catch((releaseError) => {
          logger.error('Next action reminder claim release failed', { relationId: rel.id, error: String(releaseError) });
        });
      continue;
    }
    reminded += 1;

    if (emailAllowed(owner, 'deadlines') && emailGroupAllowedForCategory(owner, 'stage-deadline')) {
      try {
        const locale = isLocale(owner.preferredLanguage ?? undefined) ? (owner.preferredLanguage as Locale) : defaultLocale;
        const text = (await dictionaryOf(locale, rel.orgId)).notifications.nextActionEmail;
        const noteHtml = rel.nextActionNote
          ? `<p><strong>${esc(text.noteLabel)}</strong> ${esc(rel.nextActionNote)}</p>`
          : '';
        const base = await origins.urlFor(owner.orgId);
        const brand = await brandOf(owner.orgId);
        const subject = text.subject.replace('{name}', name);
        // Through the router (#1711): the copy built here, sent as-is.
        await notifyEvent(owner.id, 'deadline.nextActionDue', { name, relationId: rel.id, menteeId: rel.menteeId }, {
          channels: ['email'],
          orgId: owner.orgId,
          email: {
            category: 'stage-deadline',
            locale: owner.preferredLanguage,
            subject,
            html: `${worldHeading(brand, esc(subject), '')}<p>${esc(text.greeting.replace('{owner}', owner.fullName))}</p><p>${esc(text.body.replace('{name}', name))}</p>${noteHtml}${
              brand.vertical === DEFAULT_VERTICAL
                ? `<p><a href="${base}${link}">${esc(text.cta)}</a></p>`
                : ctaBlock(brand, `${base}${link}`, esc(text.cta))
            }`,
          },
        });
      } catch (error) {
        failures += 1;
        logger.error('Next action reminder email failed', { relationId: rel.id, userId: owner.id, error: String(error) });
      }
    }
  }

  return { checked: due.length, reminded, failures };
}

// Friday reminder for the current UTC week. The unique relation/week claim is
// created before either channel is sent, so overlapping cron runs cannot send
// the same reminder twice.
//
// `relationIds` narrows the run to a coordinator's chase-up selection
// (/admin/weekly-reports, #1918). It narrows only: the eligibility rules and the
// per-week claim below are the same ones, so a chase-up after Friday's run —
// or a second click — sends nothing new for that week.
export async function sendWeeklyReportReminders(now = new Date(), options: { relationIds?: string[] } = {}) {
  const weekStart = utcWeekStart(now);
  if (options.relationIds && options.relationIds.length === 0) return { checked: 0, reminded: 0, emailed: 0, remindedRelationIds: [] as string[] };
  const relations = await prisma.mentorshipRelation.findMany({
    where: {
      ...(options.relationIds ? { id: { in: options.relationIds } } : {}),
      // Not a paused pair (#1772): reports are still accepted, just never chased during a pause.
      ...activeRelationWhere(), pipelineStatus: 'INTERNSHIP_IN_PROGRESS_450', mentee: { isActive: true, ...notBenched() },
      weeklyReports: { none: { weekStart, status: { in: [...SUBMITTED_WEEKLY_REPORT_STATUSES] } } },
    },
    select: {
      id: true, orgId: true,
      mentee: { select: { id: true, orgId: true, fullName: true, email: true, preferredLanguage: true, emailNotifications: true, notificationPrefs: true } },
    },
  });
  if (relations.length === 0) return { checked: 0, reminded: 0, emailed: 0, remindedRelationIds: [] as string[] };

  // ONE reminder per PERSON per week (#2287), not per relation. The eligibility
  // query returns a row per ACTIVE relation, so a mentee holding two of them
  // used to get two identical mails and two identical bell items every Friday,
  // indefinitely — the same defect as the dormant budget below, without the
  // "we will not write again" promise attached to it.
  //
  // The collapse happens BEFORE the claim, by picking one relation per mentee,
  // and the pick is deterministic (lowest id): two overlapping ticks then
  // choose the SAME relation, so the existing @@unique([relationId, weekStart])
  // settles the race atomically. Deduplicating after the claim would need a
  // unique on the person, which this change deliberately does not add yet (see
  // the schema comment on WeeklyReportReminder.recipientId).
  const byMentee = new Map<string, (typeof relations)[number]>();
  for (const relation of [...relations].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (!byMentee.has(relation.mentee.id)) byMentee.set(relation.mentee.id, relation);
  }
  const candidates = [...byMentee.values()];

  // Someone already reminded this week through a DIFFERENT relation — one that
  // has since been completed, or simply a run that picked differently — must
  // not be reminded again. The relation-keyed unique cannot see that; the
  // recipient column is what makes the question answerable at all.
  const alreadyReminded = new Set(
    (
      await prisma.weeklyReportReminder.findMany({
        where: { weekStart, recipientId: { in: candidates.map((relation) => relation.mentee.id) } },
        select: { recipientId: true },
      })
    )
      .map((row) => row.recipientId)
      .filter((id): id is string => !!id)
  );

  const toRemind = candidates.filter((relation) => !alreadyReminded.has(relation.mentee.id));
  // WORLDS (#2590): each mentee's portal link is resolved from THAT mentee's own
  // organization (a Friday run reminds people of every tenant). Read before the
  // claims below, so a failed read leaves nobody claimed-but-unmailed.
  const origins = createOriginBook();
  const dictionaryOf = emailDictionaryMemo();
  await origins.prefetch(toRemind.map((relation) => relation.mentee.orgId));
  const claims = toRemind.map((relation) => ({ id: randomUUID(), relationId: relation.id, recipientId: relation.mentee.id, weekStart }));
  if (claims.length > 0) await prisma.weeklyReportReminder.createMany({ data: claims, skipDuplicates: true });
  const claimedIds = new Set((await prisma.weeklyReportReminder.findMany({ where: { id: { in: claims.map((claim) => claim.id) } }, select: { relationId: true } })).map((claim) => claim.relationId));
  let reminded = 0;
  let emailed = 0;
  const remindedRelationIds: string[] = [];
  for (const relation of toRemind) {
    if (!claimedIds.has(relation.id)) continue;
    remindedRelationIds.push(relation.id);
    const preferredLanguage = relation.mentee.preferredLanguage ?? undefined;
    const locale = isLocale(preferredLanguage) ? preferredLanguage : defaultLocale;
    const copy = (await dictionaryOf(locale, relation.mentee.orgId)).weeklyReports;
    const formattedWeek = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(weekStart);
    reminded++;
    // One router call for both channels (#1711): the bell row and the mail are
    // the same event, so the category switch, the e-mail group, the channel
    // matrix and quiet hours are judged once, in the router, instead of by two
    // hand-written conjuncts here. The week's claim above stays the idempotency
    // guard; the router's key only keeps a retried tick from writing twice.
    const brand = await emailBrand(relation.orgId);
    const base = await origins.urlFor(relation.mentee.orgId);
    const told = await notifyEvent(relation.mentee.id, 'weekly_report_reminder.due', {}, {
      orgId: relation.mentee.orgId ?? relation.orgId ?? null,
      dedupeKey: `weekly-report:${utcDayKey(weekStart)}`,
      email: {
        category: 'weekly-report',
        fromName: brand.name,
        locale: relation.mentee.preferredLanguage,
        subject: copy.reminderSubject,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">${brandHeader(brand, copy.reminderHeading)}<p>${copy.reminderGreeting.replace('{name}', esc(relation.mentee.fullName))}</p><p>${copy.reminderBody.replace('{date}', formattedWeek)}</p>${ctaBlock(brand, `${base}${PORTAL_LINKS.weeklyReports}`, copy.reminderCta)}</div>`,
      },
    });
    // The mail leaves through the router's e-mail job; `queued` is the mail.
    emailed += told.queued;
  }
  return { checked: relations.length, reminded, emailed, remindedRelationIds };
}

/**
 * "Are you still interested?" — the check-in for dormant first contacts (#1508).
 *
 * A lot of people register, get one message and are never heard from again.
 * lib/dormantFirstContact.ts drops them from the mentor's queue precisely so
 * nobody keeps chasing them by hand; this is the other half of that bargain —
 * the system asks them itself, twice, and then stops. Twice is the whole
 * budget: a third mail to somebody who has ignored two is not persistence, it
 * is what gets a sending domain marked as spam, and the cost of that is borne
 * by every meeting invitation and password reset the product sends.
 *
 * The cadence is day 14 and day 45. The first is anchored on `dormantSince`,
 * which the sweep only stamps once the outreach is already DORMANT_GRACE_DAYS
 * (14) old — so being flagged IS being due, and the job never has to re-derive
 * when the mentor last reached out. (It must not: an outreach is often an
 * in-app message rather than a logged interaction, and reading only the
 * interaction log is exactly the bug that left a mentee who had been written to
 * four times sitting in the queue.) The second is measured from the FIRST
 * NUDGE rather than from the outreach, which is what keeps the backlog sane: on
 * the day this ships, everybody whose outreach was months ago is due for nudge
 * one, and an outreach-anchored second nudge would follow it the very next
 * morning.
 *
 * No in-app notification: the entire premise is a person who does not sign in.
 * The mail is the channel that can reach them — or chat, where they linked one
 * (#1946): then the same claimed nudge goes there instead of the mail, never
 * as well. A bell item nobody will ever look at is not a second attempt.
 */
// No DORMANT_FIRST_NUDGE_DAYS here: the first nudge's timing is DORMANT_GRACE_DAYS
// in lib/dormantFirstContact.ts, spent before the flag is even stamped. Two
// constants for one delay is how they drift apart.
export const DORMANT_SECOND_NUDGE_GAP_DAYS = 31;

export const DORMANT_MAX_NUDGES = 2;

// A ceiling on one tick, not on the feature: the first run after this ships
// faces the whole accumulated backlog at once, and a few hundred near-identical
// mails leaving in one minute is exactly the shape of traffic that gets a
// domain throttled. The remainder simply goes out on the following days.
export const DORMANT_NUDGE_MAX_PER_RUN = 50;

const DAY_MS = 24 * 60 * 60 * 1000;

export async function sendDormantCheckIns(now = new Date()) {
  const flagged = await prisma.mentorshipRelation.findMany({
    where: {
      // Not a paused pair (#1772): "still interested?" is the wrong question when the programme paused.
      ...activeRelationWhere(),
      dormantSince: { not: null },
      dormantNudgeCount: { lt: DORMANT_MAX_NUDGES },
      // Not inactive, not on the bench (#1778): nobody on the bench is nudged.
      mentee: { isActive: true, ...notBenched() },
    },
    select: {
      id: true,
      orgId: true,
      dormantSince: true,
      dormantNudgeCount: true,
      dormantNudgeSentAt: true,
      mentee: {
        select: { id: true, orgId: true, fullName: true, email: true, preferredLanguage: true, emailNotifications: true, notificationPrefs: true },
      },
    },
    // Longest-dormant first, so a capped run always drains the oldest backlog
    // rather than a random slice of it.
    orderBy: { dormantSince: 'asc' },
  });

  // THE CAPABILITY GATE (#2970). The check-in is mentorship work; in a vertical
  // without `mentorship` (MARKETING) the MENTEE is a lead, and the product must
  // never write to a lead on its own — not even as a draft. Filtered before
  // anything is claimed, so a lead's two-nudge budget is never spent here.
  const capabilitiesOf = capabilitiesMemo();
  const relations: typeof flagged = [];
  for (const relation of flagged) {
    if (dormantCheckInApplies(await capabilitiesOf(relation.orgId))) relations.push(relation);
  }

  let sent = 0;
  let checked = 0;

  // WORLDS (#2590): the check-in's button opens the product the MENTEE's account
  // lives in. Resolved from each mentee's own organization, read for the whole
  // batch before the first nudge is claimed (a claim spends one of the person's
  // two-ever budget, so nothing may fail between claiming and having the link).
  const origins = createOriginBook();
  const dictionaryOf = emailDictionaryMemo();
  await origins.prefetch(relations.map((relation) => relation.mentee.orgId));

  // THE CAP IS A PROMISE TO A PERSON, AND IT IS COUNTED PER PERSON (#2287).
  //
  // It is still SPENT on the relation (`dormantNudgeCount`, the atomic claim
  // below), because that is what makes two overlapping ticks safe. But what the
  // product owes is "at most two, ever, to this human, and the second one says
  // nobody will write again" — docs/dormant-first-contacts.md declares that
  // non-negotiable on sender-reputation grounds. A mentee holding two ACTIVE
  // mentorships holds two independent budgets, so read per relation the promise
  // breaks by a clean multiple: four mails, two of which already said there
  // would be no more.
  //
  // #2283 put an in-memory Set here. That deduplicates ONE TICK, which is not
  // the same thing: the second relation's budget is untouched, so the extra
  // mail is deferred to tomorrow's run rather than cancelled. The fix is to ask
  // the question of the person — the SUM of what their relations have spent,
  // and the LATEST nudge any of them sent, which is also the right clock for
  // the spacing rule. Both come out of rows that already exist, so this needs
  // no column and no migration.
  //
  // While "one mentee, at most one ACTIVE mentor" (#419) holds, the sum equals
  // the relation's own count and nothing here behaves differently. That is the
  // point: it is defence in depth, and it becomes load-bearing the day #1799
  // raises that limit above one deliberately.
  const menteeIds = [...new Set(relations.map((relation) => relation.mentee.id))];
  const spend = menteeIds.length
    ? await prisma.mentorshipRelation.groupBy({
        by: ['menteeId'],
        // ACTIVE only, matching the eligibility query: a completed mentorship's
        // spent budget is not a reason to stay silent in a new one.
        where: { menteeId: { in: menteeIds }, status: 'ACTIVE' },
        _sum: { dormantNudgeCount: true },
        _max: { dormantNudgeSentAt: true },
      })
    : [];
  const spentByMentee = new Map(spend.map((row) => [row.menteeId, row._sum.dormantNudgeCount ?? 0]));
  const lastNudgeByMentee = new Map(spend.map((row) => [row.menteeId, row._max.dormantNudgeSentAt]));
  for (const relation of relations) {
    if (sent >= DORMANT_NUDGE_MAX_PER_RUN) break;
    checked += 1;
    // The claim below is still guarded on THIS relation's own count; the
    // decision to send is made on the person's.
    const count = relation.dormantNudgeCount;
    const spent = spentByMentee.get(relation.mentee.id) ?? count;
    if (spent >= DORMANT_MAX_NUDGES) continue;
    const lastNudgeAt = lastNudgeByMentee.get(relation.mentee.id) ?? relation.dormantNudgeSentAt;
    if (spent > 0) {
      // Every nudge after the first is spaced from the one before it — the last
      // one this PERSON got, whichever relation sent it. This is also what
      // stops a second relation in the SAME run: the map is updated on the
      // claim, so the gap is zero days and the branch below refuses.
      if (!lastNudgeAt) continue;
      const days = Math.floor((now.getTime() - lastNudgeAt.getTime()) / DAY_MS);
      if (days < DORMANT_SECOND_NUDGE_GAP_DAYS) continue;
    } else if (!relation.dormantSince || relation.dormantSince > now) {
      // Flagged is due (see the note above); a stamp in the future can only
      // come from a caller passing a `now` in the past, and is not due.
      continue;
    }

    // Preferences are read BEFORE the claim on purpose: claiming first would
    // spend an opted-out person's two-nudge budget on mail that was never sent,
    // so opting back in later would buy them silence rather than the check-in.
    if (!emailAllowed(relation.mentee, 'announcements') || !emailGroupAllowedForCategory(relation.mentee, 'dormant-check-in')) {
      continue;
    }

    // Claim before sending, guarded on the count we read: two overlapping ticks
    // (or a retried container) can then never write the same person twice. A
    // mid-send failure loses one nudge, which is the far better failure than
    // sending it again.
    const claimed = await prisma.mentorshipRelation.updateMany({
      where: { id: relation.id, dormantNudgeCount: count },
      data: { dormantNudgeCount: count + 1, dormantNudgeSentAt: now },
    });
    if (claimed.count === 0) continue;
    spentByMentee.set(relation.mentee.id, spent + 1);
    lastNudgeByMentee.set(relation.mentee.id, now);

    // "Final" is the person's last nudge, not the relation's.
    const isFinal = spent + 1 >= DORMANT_MAX_NUDGES;
    // The episode is part of the name: an answer resets the counter, so the next
    // silence counts from 1 again and must not read as the nudge already sent.
    const nudgeKey = `dormant:${relation.id}:${relation.dormantSince?.toISOString() ?? 'none'}:${count + 1}`;
    // CHAT IS A CHANNEL, NOT A THIRD NUDGE (#1946): the nudge just claimed is
    // delivered as a chat card INSTEAD of this mail when the mentee linked a
    // chat identity; the mail below only goes when the card did not. One
    // claim, one message, whichever channel — the two-ever cap above is the
    // one counter for both.
    if (await deliverCheckInOnChat(relation.mentee.id, isFinal, nudgeKey)) {
      sent += 1;
      continue;
    }

    const locale = isLocale(relation.mentee.preferredLanguage ?? undefined)
      ? (relation.mentee.preferredLanguage as Locale)
      : defaultLocale;
    const copy = (await dictionaryOf(locale, relation.orgId)).dormantCheckIn;
    const brand = await emailBrand(relation.orgId);
    const base = await origins.urlFor(relation.mentee.orgId);
    // Through the router (#1711), the copy built here sent as-is. The key is the
    // chat card's (`dormant:<relation>:<episode>:<n>`): one claimed nudge, one delivery
    // per channel, so a rerun of this tick cannot queue the mail twice.
    await notifyEvent(relation.mentee.id, isFinal ? 'dormant.checkIn.final' : 'dormant.checkIn.first', {}, {
      channels: ['email'],
      orgId: relation.mentee.orgId ?? relation.orgId ?? null,
      dedupeKey: nudgeKey,
      email: {
        category: 'dormant-check-in',
        locale: relation.mentee.preferredLanguage,
        fromName: brand.name,
        subject: copy.subject,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">${brandHeader(brand, copy.heading)}<p>${copy.greeting.replace('{name}', esc(relation.mentee.fullName))}</p><p>${isFinal ? copy.finalBody : copy.firstBody}</p><p style="color:#666;font-size:13px;">${copy.hint}</p>${ctaBlock(brand, `${base}/portal`, copy.cta)}</div>`,
      },
    })
      .then(() => { sent += 1; })
      .catch((error) => logger.error('Dormant check-in email failed', { relationId: relation.id, error: String(error) }));
  }

  return { checked, sent };
}
