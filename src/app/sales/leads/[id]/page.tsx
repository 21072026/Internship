import { RecordTitle } from '@/components/RecordTitle';
import Link from 'next/link';
import { ATTEMPT_INTERACTION_WHERE } from '@/lib/interactionOutcome';
import { AffiliateSourceBadge } from '@/components/AffiliateSourceBadge';
import { affiliatePartnerNames, affiliatePartnerNameFor } from '@/lib/affiliateLeadSource';
import { notFound } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { LeadTrailNav } from '@/components/sales/LeadTrail';
import { authOptions } from '@/lib/auth';
import { closeDayText } from '@/lib/dealForecast';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { formatInTimeZone } from '@/lib/timezone';
import { intlLocaleFor } from '@/lib/intlLocale';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface } from '@/lib/salesSurface';
import { isSalesDispatcher } from '@/lib/salesDispatcher';
import { salesBookWhere, salesTeamReadWhere } from '@/lib/salesBookRule';
import { canWriteSalesRecord, salesTeamDetailAllowed, salesTeamReadAllowed } from '@/lib/salesBook';
import { canSeeNextAction } from '@/lib/nextActionRule';
import { getLastContacts } from '@/lib/lastContact';
import { resolvePipelineStages, stageLabel } from '@/lib/pipelineStages';
import { boardColumnPaint } from '@/lib/boardColumnTone';
import { formatDate } from '@/lib/relativeTime';
import { getServerDictionary } from '@/i18n/server';
import { getDictionary } from '@/i18n/dictionaries';
import { locales } from '@/i18n/config';
import { followUpInteractionType, handoffActionFromNote, handoffNoteText, isHandoffAction } from '@/lib/leadHandoffRule';
import { Card, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { SalesRecordPanels } from '@/components/sales/SalesRecordPanels';
import { PlanMeetingButton } from '@/app/sales/calendar/PlanMeetingDialog';
import { LeadNoteCard, SalesInteractionsCard, type LeadSystemEvent } from '@/components/sales/SalesInteractionsCard';
import { StageBadge } from '@/components/ui/StageBadge';
import { LeadEnquiryCard } from '@/components/sales/LeadEnquiryCard';
import { LeadStageControl } from '@/components/sales/LeadStageControl';
import { LeadContactEditor } from '@/components/sales/LeadContactEditor';
import { realEmail } from '@/lib/leadEmail';
import { LeadPageHandoff } from '@/components/sales/LeadPageHandoff';
import { earlierPeriods, currentSuccessor } from '@/lib/leadJourney';
import { followUpEventsFor, notesForYou, type FollowUpEventView } from '@/lib/followUpEvents';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { leadTodos } from '@/lib/leadTodos';
import { LeadTodosCard } from '@/components/sales/LeadTodosCard';
import { mayNoteLead, noteRecipients } from '@/lib/leadNotes';
import { imagesByEvent } from '@/lib/followUpImageRule';
import { markAssignmentSeen } from '@/lib/assignedToYou';
import { RefreshRouterCache } from '@/components/RefreshRouterCache';
import { LEAD_CONTACT_SELECT, leadContactOf } from '@/lib/leadContact';

// One of the rep's own records (#2580): who the lead is, the account behind it,
// its stage, the follow-up, trial-end and estimated-value (#2422) editors, what happened last and a
// form to log the next call or meeting. The follow-up (what comes next) and the
// interactions (what already happened) sit side by side at the top (#3737).
//
// Found as `id AND the rep's tenant AND` the viewer's read: their own book
// (`mentorId = self`; any owner for the sales dispatcher, #3656), or — while
// the team read is allowed (src/lib/salesBookRule.ts: an admin, the dispatcher,
// a rep while the org's `salesTeamBookForReps` is on) — any record of the org.
// Another tenant's record, an id that does not exist, or a colleague's while
// the team read is off are the same 404 (no loading.tsx above this page, so
// notFound() is the status line too).
//
// Whether the viewer may WORK it is a separate answer (canWriteSalesRecord):
// for anyone else the page is read-only — a banner names the owner (with a way
// to message them), no editor renders, and the owner's own data stays the
// owner's: the contact's e-mail and phone, the follow-up and the notice period
// (canSeeNextAction), the deal value. The routes re-check ownership on every
// write anyway.
// The card folds to its first rows and opens with "Show all (n)", so n has to be
// all of them: at 20 the older history of a long-worked lead was not on the page.
const INTERACTION_LIMIT = 200;

function Field({ label, value, hint, testId }: { label: string; value?: string | null; hint?: string; testId?: string }) {
  if (!value) return null;
  return (
    <div data-testid={testId}>
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="text-sm text-gray-900 dark:text-gray-100 break-words">{value}</dd>
      {hint && <dd className="mt-0.5 text-xs text-gray-500">{hint}</dd>}
    </div>
  );
}

export default async function SalesLeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session) notFound();
  const capabilities = await shellCapabilities(session.user.orgId);
  if (!hasSalesSurface(session.user.role, capabilities)) notFound();

  const tenant = await tenantWhere(session);
  const [dispatcher, teamRead] = await Promise.all([isSalesDispatcher(session.user.id), salesTeamReadAllowed(session)]);
  const read = teamRead ? salesTeamReadWhere(true) : salesBookWhere({ userId: session.user.id, dispatcher });
  const relation = await prisma.mentorshipRelation.findFirst({
    where: withinTenant({ id, ...read }, tenant),
    select: {
      id: true,
      orgId: true,
      mentorId: true,
      menteeId: true,
      cohortId: true,
      mentor: { select: { fullName: true } },
      status: true,
      lifecycleState: true,
      pipelineStatus: true,
      startDate: true,
      nextActionAt: true,
      nextActionNote: true,
      nextActionTime: true,
      nextActionType: true,
      trialStartedAt: true,
      trialEndsAt: true,
      contractEndsAt: true,
      // The record's estimated monthly value (#2422) — its own row, read by
      // name here and on the owner/ADMIN value route only.
      value: { select: { valueMinor: true, currency: true, source: true, expectedCloseOn: true, probability: true } },
      mentee: { select: { id: true, fullName: true, email: true, phone: true, source: { select: { name: true } } } },
      // Through the tenant filter too: a record pointing at another tenant's
      // company (a bad import) shows no account rather than a foreign one.
      companyId: true,
      contact: { select: LEAD_CONTACT_SELECT },
      previousRelationId: true,
    },
  });
  if (!relation) notFound();
  // The owner opened it: it leaves their "Assigned to you" card (#3874). Not
  // under impersonation — an admin looking over the rep's shoulder has not seen it for them.
  // When this visit is the one that marked it, the client router cache still
  // holds /sales and /sales/board with the card on them — a Back press would
  // show that copy (#3894) — so the page drops the cache once.
  const justSeen =
    relation.mentorId === session.user.id && !session.user.impersonatorId
      ? await markAssignmentSeen(relation.id, session.user.id)
      : false;
  // Who may WORK this record — every editor below, the hand-off (#3657), the
  // contact log (#3748), the trial end: the rule the write routes apply.
  const writable = await canWriteSalesRecord(session, relation);
  // A colleague's record, read whole where the org lets the team (#4105,
  // salesTeamDetailAllowed): everything the owner reads, no editor.
  const teamDetail = !writable && (await salesTeamDetailAllowed(session));
  const ownersView = writable || teamDetail || canSeeNextAction({ id: session.user.id, role: session.user.role }, relation);
  // A free note (#3978): who may work the record, or who owned it before and
  // handed it on — they also read the notes, even where the follow-up is not theirs.
  const noting = await mayNoteLead(session, relation);
  // Whom the note may be sent to (#3996) — the same list the write checks.
  const recipients = noting.allowed && relation.orgId ? await noteRecipients(relation.orgId, relation, session.user.id) : [];

  const [company, lastContact, interactions, earlier, successor, followUpEvents, unseenNotes, stageMoves, meetings, viewer, attemptCount, todos] = await Promise.all([
    relation.companyId
      ? prisma.company.findFirst({
          where: withinTenant({ id: relation.companyId }, tenant),
          // The lead's contact is the account's primary one unless the lead is
          // bound to another person (src/lib/leadContact.ts): the lead row
          // carries a stand-in address (src/lib/leadEmail.ts).
          select: { id: true, name: true, industry: true, contactName: true, contactEmail: true, contactPhone: true, contactPosition: true },
        })
      : null,
    getLastContacts([{ id: relation.id, menteeId: relation.menteeId }]).then((m) => m.get(relation.id)?.at ?? null),
    prisma.interactionLog.findMany({
      where: { relationId: relation.id },
      orderBy: { date: 'desc' },
      take: INTERACTION_LIMIT,
      select: { id: true, date: true, type: true, subject: true, notes: true, outcome: true, callDirection: true, callMinutes: true },
    }),
    earlierPeriods(relation),
    relation.status === 'ACTIVE' ? null : currentSuccessor(relation),
    // The follow-up's history (#3819) carries the owner's notes: only for the
    // viewers who may read the follow-up itself.
    // Anyone else reads only the notes sent to them or written by them (#4065).
    ownersView
      ? followUpEventsFor(relation.id)
      : noting.allowed
        ? followUpEventsFor(relation.id, { notesOnly: true })
        : followUpEventsFor(relation.id, { involving: session.user.id }),
    // A note sent to this viewer that they have not opened the lead since
    // (#4065): shown once on top. Stamped seen by the viewer themself only —
    // an admin looking over their shoulder has not read it for them.
    notesForYou(relation.id, session.user.id, !session.user.impersonatorId),
    // The stage history (#3820), read from the audit rows every stage move
    // already writes — no second record. Stages are on the page for every
    // reader; the reason note is not shown here.
    prisma.statusChange.findMany({
      where: { relationId: relation.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: INTERACTION_LIMIT,
      select: { id: true, fromStatus: true, toStatus: true, createdAt: true, changedBy: { select: { fullName: true } } },
    }),
    // Meetings planned on this record (#3837), read from the Meeting rows the
    // planner already writes — no InteractionLog row: planning a meeting is
    // not a contact (the last-contact rule, the counters and the billing meter
    // read that log; same reasoning as #3819).
    prisma.meeting.findMany({
      where: { relationId: relation.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: INTERACTION_LIMIT,
      select: { id: true, title: true, scheduledAt: true, createdAt: true, createdById: true, status: true, cancelledAt: true, cancelledById: true },
    }),
    // A meeting's time reads in the viewer's own zone.
    prisma.user.findUnique({ where: { id: session.user.id }, select: { timezone: true } }),
    // How often this lead was tried and not reached (#3902), over every row, not only the listed ones.
    prisma.interactionLog.count({ where: { relationId: relation.id, ...ATTEMPT_INTERACTION_WHERE } }),
    // What else is to be done here (#4273): the owner's work, read like the follow-up.
    ownersView ? leadTodos(relation.id, session.user.id) : [],
  ]);
  // The earlier owners' follow-up history (#3870) — under the same gate as this
  // record's: the notes are working prose, shown only to who may read the follow-up.
  const earlierFollowUps = await Promise.all(earlier.map((p) => (ownersView ? followUpEventsFor(p.relationId) : [])));
  // The images each history line set (#3932): only where the follow-up is readable.
  const imageRows = ownersView
    ? await prisma.followUpImage.findMany({
        where: { relationId: { in: [relation.id, ...earlier.map((p) => p.relationId)] }, attachedAt: { not: null } },
        select: { id: true, relationId: true, attachedAt: true },
        orderBy: { attachedAt: 'asc' },
      })
    : [];
  const imagesOn = (relationId: string, events: FollowUpEventView[]) =>
    imagesByEvent(events, imageRows.filter((r) => r.relationId === relationId));
  const currentImageMap = imagesOn(relation.id, followUpEvents);
  const earlierImageMaps = earlier.map((p, idx) => imagesOn(p.relationId, earlierFollowUps[idx]));
  // The banner's link only when this viewer may open the current record (the same read as this page).
  const successorOpens =
    !!successor &&
    !!(await prisma.mentorshipRelation.findFirst({ where: withinTenant({ id: successor.relationId, ...read }, tenant), select: { id: true } }));

  const { locale, t } = await getServerDictionary();
  const s = t.sales.lead;
  const stages = await resolvePipelineStages(session.user.orgId, locale);
  const stagePaint = boardColumnPaint(
    relation.pipelineStatus,
    stages.map((st) => st.key),
    stages.find((st) => st.key === relation.pipelineStatus)?.color,
  );
  const date = (value: Date) => formatDate(value, locale);
  const iso = (value: Date | null) => (value ? value.toISOString() : null);
  // One follow-up as a phrase: its day, its note, or both.
  const followUpText = (at: Date | null, note: string | null) =>
    [at ? date(at) : null, note].filter(Boolean).join(' — ') || s.followUpEvent.noDate;
  const followUpLine = (e: FollowUpEventView, images?: Map<string, string[]>): LeadSystemEvent => {
    const someone = s.followUpEvent.someone;
    const fill = (tpl: string, from: string, to: string) => tpl.replace('{from}', () => from).replace('{to}', () => to);
    const headline =
      e.kind === 'ASSIGNED'
        ? fill(s.followUpEvent.assigned, '', followUpText(e.toAt, e.toNote))
        : e.kind === 'CHANGED'
          ? fill(s.followUpEvent.changed, followUpText(e.fromAt, e.fromNote), followUpText(e.toAt, e.toNote))
          : e.kind === 'COMPLETED'
            ? s.followUpEvent.completed
            : e.kind === 'CLEARED'
              ? s.followUpEvent.cleared
              : e.kind === 'NOTE'
                ? s.followUpEvent.note
                : fill(s.followUpEvent.handedOff, e.fromName ?? someone, e.toName ?? someone);
    const detail =
      e.kind === 'NOTE'
        ? e.toNote
        : e.kind === 'HANDED_OFF'
        ? e.fromAt || e.fromNote
          ? fill(s.followUpEvent.handedOffFollowUpFrom, followUpText(e.fromAt, e.fromNote), followUpText(e.toAt, e.toNote))
          : fill(s.followUpEvent.handedOffFollowUp, '', followUpText(e.toAt, e.toNote))
        : e.kind === 'COMPLETED' || e.kind === 'CLEARED'
          ? e.fromAt || e.fromNote
            ? followUpText(e.fromAt, e.fromNote)
            : null
          : null;
    // A note sent to a colleague (#3996) says to whom.
    const author = e.actorName ?? someone;
    const by = e.kind === 'NOTE' && e.toName ? s.followUpEvent.noteSentTo.replace('{by}', () => author).replace('{to}', () => e.toName!) : author;
    return { id: e.id, source: e.kind === 'NOTE' ? 'note' : 'followUp', at: e.createdAt.toISOString(), headline, detail, by, imageIds: images?.get(e.id) };
  };
  const systemEvents: LeadSystemEvent[] = followUpEvents.map((e) => followUpLine(e, currentImageMap));
  for (const m of stageMoves) {
    systemEvents.push({
      id: m.id,
      source: 'stage',
      at: m.createdAt.toISOString(),
      headline: s.followUpEvent.stageMoved
        .replace('{from}', () => stageLabel(stages, m.fromStatus, locale))
        .replace('{to}', () => stageLabel(stages, m.toStatus, locale)),
      detail: null,
      by: m.changedBy?.fullName ?? t.common.systemActor,
    });
  }
  // Who planned / cancelled each meeting: plain ids on the row, one lookup.
  const meetingPeople = new Map(
    (
      await prisma.user.findMany({
        where: withinTenant({ id: { in: [...new Set(meetings.flatMap((m) => [m.createdById, m.cancelledById ?? '']).filter(Boolean))] } }, tenant),
        select: { id: true, fullName: true },
      })
    ).map((u) => [u.id, u.fullName]),
  );
  const meetingWhen = (at: Date | null) =>
    at ? formatInTimeZone(at, viewer?.timezone, undefined, intlLocaleFor(locale)) : null;
  for (const m of meetings) {
    const when = meetingWhen(m.scheduledAt);
    // The title is the owner's wording: on a colleague's record only the time.
    const detail = ownersView ? m.title : null;
    systemEvents.push({
      id: `meeting-${m.id}`,
      source: 'meeting',
      at: m.createdAt.toISOString(),
      headline: when ? s.followUpEvent.meetingPlanned.replace('{when}', () => when) : s.followUpEvent.meetingPlannedNoTime,
      detail,
      by: meetingPeople.get(m.createdById) ?? t.common.systemActor,
    });
    if (m.status === 'CANCELLED' && m.cancelledAt) {
      systemEvents.push({
        id: `meeting-cancel-${m.id}`,
        source: 'meeting',
        at: m.cancelledAt.toISOString(),
        headline: when ? s.followUpEvent.meetingCancelled.replace('{when}', () => when) : s.followUpEvent.meetingCancelledNoTime,
        detail,
        by: (m.cancelledById && meetingPeople.get(m.cancelledById)) || t.common.systemActor,
      });
    }
  }
  // Never the `@import.local` stand-in: the account's address, else none.
  const person = leadContactOf(relation.contact, company, relation.mentee);
  const leadEmail = realEmail(relation.mentee.email, person.email);
  // A colleague's record: the contact's name only — unless the org lets the team
  // read the whole record (#4095/#4105, salesTeamContactsForReps), still read-only.
  const contactShown = writable || teamDetail;
  const contact = {
    ...person,
    email: contactShown ? person.email ?? leadEmail : null,
    phone: contactShown ? person.phone : null,
  };
  // What the prospect wrote on the public form (#4213): their own words may hold
  // a phone or an address, so it follows the contact's e-mail and phone.
  const enquiries =
    contactShown && company
      ? await prisma.companyInquiry.findMany({
          where: withinTenant({ convertedCompanyId: company.id }, tenant),
          orderBy: { createdAt: 'desc' },
          take: 3,
          select: { id: true, contactName: true, message: true, marketplaces: true, referrer: true, utmSource: true, utmMedium: true, utmCampaign: true, entryPath: true, locale: true, createdAt: true },
        })
      : [];
  // Who may log a contact here (#3748) and move the trial end (status and stage
  // are not part of it: when the record forbids the edit, the panel says why) —
  // the write rule above, which POST /api/interactions and PATCH …/trial apply too.
  const canLog = relation.status === 'ACTIVE' && writable;
  const canEditTrial = writable;
  const canHandOff = writable && relation.status === 'ACTIVE';

  // The partner behind an affiliate-sourced lead (#3647), by this org's own partner list.
  const affiliatePartner = affiliatePartnerNameFor(
    await affiliatePartnerNames([{ orgId: relation.orgId, sourceName: relation.mentee.source?.name }]),
    { orgId: relation.orgId, sourceName: relation.mentee.source?.name },
  );

  return (
    <div data-testid="sales-lead">
      {justSeen && <RefreshRouterCache />}
      <LeadTrailNav userId={session.user.id} leadId={relation.id} back={s.back} />

      {successor && (
        <p
          className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800"
          role="status"
          data-testid="sales-lead-handed-on"
        >
          <span>{s.handedOnBanner.replace('{owner}', successor.ownerName).replace('{date}', date(successor.since))}</span>
          {successorOpens && (
            <Link href={`/sales/leads/${successor.relationId}`} className="font-medium underline" data-testid="sales-lead-handed-on-link">
              {s.handedOnOpen}
            </Link>
          )}
        </p>
      )}
      {!writable && !successor && (
        <p
          className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
          role="status"
          data-testid="sales-lead-readonly"
        >
          <span>{s.readOnlyBanner.replace('{owner}', relation.mentor.fullName)}</span>
          <Link href={`/messages?to=${relation.mentorId}`} className="font-medium underline" data-testid="sales-lead-message-owner">
            {s.messageOwner}
          </Link>
        </p>
      )}
      {unseenNotes.length > 0 && (
        <section
          className="mb-6 rounded-lg border border-violet-300 bg-violet-50 px-4 py-3 text-sm text-violet-900 dark:border-violet-700 dark:text-violet-100"
          role="status"
          data-testid="sales-lead-notes-for-you"
        >
          <h2 className="font-semibold">{s.notesForYou.title}</h2>
          <ul className="mt-2 space-y-2">
            {unseenNotes.map((n) => (
              <li key={n.id} data-testid="sales-lead-note-for-you">
                <p className="whitespace-pre-wrap break-words">{n.text}</p>
                <p className="mt-0.5 text-xs text-violet-700 dark:text-violet-300">
                  {fillTemplate(s.notesForYou.from, {
                    by: n.authorName ?? s.followUpEvent.someone,
                    when: <RelativeTime date={n.createdAt} />,
                  })}
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-violet-700 dark:text-violet-300">{s.notesForYou.hint}</p>
        </section>
      )}
      <div className="mb-8 flex flex-wrap items-start justify-between gap-3">
        <div>
          <RecordTitle name={relation.mentee.fullName} />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100" data-testid="sales-lead-name">
            {relation.mentee.fullName}
          </h1>
          {earlier[0] && (
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400" data-testid="sales-lead-taken-over">
              {s.takenOverFrom.replace('{owner}', earlier[0].ownerName).replace('{date}', date(earlier[0].to ?? relation.startDate))}
            </p>
          )}
          {company && (
            <p className="mt-1 text-gray-500">
              <Link href={`/sales/accounts/${company.id}`} className="hover:underline" data-testid="sales-lead-account">
                {company.name}
              </Link>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Hand the record to a colleague from here too (#3657); only an open record moves. */}
          {canHandOff && <LeadPageHandoff relationId={relation.id} leadName={relation.mentee.fullName} />}
          {/* Plan a meeting with this lead (#3778): the calendar's dialog, prefilled; the server decides who may. */}
          {writable && relation.status === 'ACTIVE' && <PlanMeetingButton relationId={relation.id} leadName={relation.mentee.fullName} variant="outline" />}
          <AffiliateSourceBadge partnerName={affiliatePartner} />
          {/* The stage wears the board column's paint (#3976): the same rule,
              boardColumnPaint(), so a lead reads the same color on the board and
              here, in both themes. Only the tint and the border, no top bar. */}
          <StageBadge label={stageLabel(stages, relation.pipelineStatus, locale)} paint={stagePaint} testId="sales-lead-stage" />
          <Badge variant={relation.status === 'ACTIVE' ? 'success' : 'default'}>
            {relation.status === 'ACTIVE' ? s.statusActive : s.statusCompleted}
          </Badge>
        </div>
      </div>

      {/* The funnel, and the move along it: the only way on a phone, where no card can be dragged. */}
      <LeadStageControl
        relationId={relation.id}
        pipelineStatus={relation.pipelineStatus}
        canEdit={writable && relation.status === 'ACTIVE'}
      />

      <LeadEnquiryCard enquiries={enquiries} locale={locale} L={s.enquiry} />

      <SalesRecordPanels
        relationId={relation.id}
        status={relation.status}
        lifecycleState={relation.lifecycleState}
        pipelineStatus={relation.pipelineStatus}
        nextActionAt={ownersView ? iso(relation.nextActionAt) : null}
        // The words alone: the pick reads as its own label, in the reader's language (#3903).
        nextActionNote={ownersView ? handoffNoteText(relation.nextActionNote, locales.map((l) => getDictionary(l).leadHandoff.actions)) || null : null}
        nextActionType={ownersView ? relation.nextActionType : null}
        nextActionTime={ownersView ? relation.nextActionTime : null}
        followUpType={followUpInteractionType(
          relation.nextActionNote,
          locales.map((l) => getDictionary(l).leadHandoff.actions),
          relation.nextActionType,
        )}
        trialStartedAt={iso(relation.trialStartedAt)}
        trialEndsAt={iso(relation.trialEndsAt)}
        contractEndsAt={ownersView ? iso(relation.contractEndsAt) : null}
        canEditTrial={canEditTrial}
        stageName={stageLabel(stages, relation.pipelineStatus, locale)}
        readOnly={!writable}
        showFollowUp={ownersView}
        // The owner's figure: not even in the payload for a reader who may not see it.
        dealValue={
          ownersView
            ? {
                valueMinor: relation.value?.valueMinor ?? null,
                currency: relation.value?.currency ?? null,
                source: relation.value?.source ?? null,
                expectedCloseOn: closeDayText(relation.value?.expectedCloseOn),
                probability: relation.value?.probability ?? null,
              }
            : undefined
        }
        // The follow-up form may let a colleague know (#4051): the note's own rule and recipients.
        followUpNotifyRecipients={noting.allowed && writable ? recipients : undefined}
        interactions={
          <SalesInteractionsCard
            relationId={relation.id}
            canLog={canLog}
            cappedAt={interactions.length === INTERACTION_LIMIT ? INTERACTION_LIMIT : undefined}
            interactions={interactions.map((i) => ({ id: i.id, date: i.date.toISOString(), type: i.type, subject: i.subject, notes: i.notes, outcome: i.outcome, callDirection: i.callDirection, callMinutes: i.callMinutes }))}
            systemEvents={systemEvents}
            attemptCount={attemptCount}
            // The next follow-up from the interaction form (#4052): the owner's, like the follow-up card.
            nextFollowUp={
              ownersView && writable
                ? {
                    recipients: noting.allowed ? recipients : undefined,
                    // The follow-up as it stands, so the form never replaces it silently.
                    current: {
                      at: iso(relation.nextActionAt),
                      time: relation.nextActionTime ?? null,
                      type: relation.nextActionType ?? null,
                      note: handoffNoteText(relation.nextActionNote, locales.map((l) => getDictionary(l).leadHandoff.actions)) || null,
                    },
                  }
                : undefined
            }
            earlierPeriods={earlier.map((p, idx) => ({
              relationId: p.relationId,
              ownerName: p.ownerName,
              from: date(p.from),
              to: p.to ? date(p.to) : null,
              interactions: p.interactions.map((i) => ({ id: i.id, date: i.date.toISOString(), type: i.type, subject: i.subject, notes: i.notes, outcome: i.outcome, callDirection: i.callDirection, callMinutes: i.callMinutes })),
              events: earlierFollowUps[idx].map((e) => followUpLine(e, earlierImageMaps[idx])),
            }))}
          />
        }
        note={noting.allowed ? <LeadNoteCard relationId={relation.id} recipients={recipients} /> : undefined}
        todos={<LeadTodosCard relationId={relation.id} todos={todos} canAdd={relation.mentorId === session.user.id && relation.status === 'ACTIVE' && !session.user.impersonatorId} />}
        contact={
          <Card padding="sm">
            {/* The person — editable by the record's rep (#3655); the account and the date below are not.
                The phone and e-mail are tel:/mailto: links that also log the contact: the e-mail opens an
                interaction draft (#3741), the phone asks "Did you reach them?" (#3748). */}
            <LeadContactEditor
              relationId={relation.id}
              initial={contact}
              canEdit={!!company && writable}
              logOnContact={canLog}
              companyName={company?.name ?? null}
              senderName={session.user.name ?? null}
              // The call's answer may complete or move the follow-up (#3904): the owner's, like the panel.
              followUp={
                ownersView && writable
                  ? {
                      open: !!(relation.nextActionAt || relation.nextActionNote),
                      isCall:
                        (isHandoffAction(relation.nextActionType)
                          ? relation.nextActionType
                          : handoffActionFromNote(relation.nextActionNote, locales.map((l) => getDictionary(l).leadHandoff.actions))) === 'call',
                    }
                  : null
              }
              title={<CardTitle className="text-base">{s.contact}</CardTitle>}
            />
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-gray-100 pt-3 dark:border-gray-800" data-testid="sales-lead-contact">
              <Field label={s.owner} value={relation.mentor.fullName} testId="sales-lead-owner" />
              <Field label={s.company} value={company?.name} />
              <Field label={s.lastContact} value={lastContact ? date(lastContact) : null} testId="sales-lead-last-contact" />
              <Field label={s.since} value={date(relation.startDate)} hint={s.sinceHint} testId="sales-lead-since" />
            </dl>
            <p className="mt-3 text-sm">
              <Link href="/sales/board" className="text-blue-600 hover:underline">{s.openBoard}</Link>
            </p>
          </Card>
        }
      />

    </div>
  );
}
