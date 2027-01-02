import { defaultOrgId } from '@/lib/defaultOrg';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { notify } from '@/lib/notify';
import { logActivity } from '@/lib/activity';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { requireCapability } from '@/lib/capabilityGate';
import { emailAllowed } from '@/lib/notificationPrefs';
import {
  sendMentorApplicationUnderReviewEmail,
  sendMentorApplicationApprovedEmail,
  sendMentorApplicationRejectedEmail,
} from '@/services/emailService';
import { capSkills } from '@/lib/skills';
import { syncUserSkills } from '@/lib/skillsResolve';
import { worldOfOrg, worldUserWhere } from '@/lib/userWorld';
import { appOriginForOrg } from '@/lib/orgLinkOrigin';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { resolveSettingRaw } from '@/lib/settingsResolver';
import { missingRequired, parseChecklist, parseRequired, type ScreeningItem } from '@/lib/mentorScreeningRule';
import { carryMentorApplicationAnswers, stagedFormAnswers } from '@/lib/forms/publicAnswers';
import { checkPromotionChoice, type PromotionChoice } from '@/lib/promotionRelationsRule';
import {
  afterPromotionEnded,
  applyPromotionChoice,
  openMenteeRelations,
  PromotionConflictError,
  type EndedRelation,
  type OpenMenteeRelation,
} from '@/lib/promotionRelations';
import { logger } from '@/lib/logger';
import { correctPlacements } from '@/lib/placementLedger';

// Admin decide endpoint for #904 mentor applications (#933): take into review,
// approve (creates or upgrades the MENTOR account), or reject. Mirrors the
// mentorship-requests decide endpoint (src/app/api/admin/mentorship-requests/route.ts):
// a status guard via a conditional updateMany makes every action idempotent —
// a second call (double click, retry) sees the row already decided and no-ops
// with 409 instead of repeating the side effects.

const DECIDABLE = ['PENDING', 'UNDER_REVIEW'] as const;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('user.read', { request: _request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // A mentorship module (#2352): refused for a vertical that does not carry it.
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  const { id } = await params;

  return await withTenantScope(session, async () => {
    // No `select`: every column comes back, which includes both admin-only
    // free-text fields — `rejectReason` (why the decision went the way it did)
    // and `adminNote` (private review commentary, #1806). This route is
    // admin-gated above; neither field is reachable by an applicant.
    // By id AND inside the caller's tenant (#2542) — another tenant's
    // application answers 404, never its private note.
    const application = await prisma.mentorApplication.findFirst({ where: withinTenant({ id }, await tenantWhere(session)) });
    if (!application) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    // The org's screening policy (#1807) rides along, so the panel can mark
    // which items gate approval without a second request.
    const screeningRequired = parseRequired(await resolveSettingRaw('mentorScreeningRequired', { orgId: await settingsOrgOf(session) }));
    // The applicant's own open mentee relations (#1506): approving promotes a
    // MENTEE account in place, and the admin decides what happens to them.
    // The same world rule as the approval below.
    const undecided = application.status === 'PENDING' || application.status === 'UNDER_REVIEW';
    const account = undecided
      ? await prisma.user.findFirst({
          where: { email: application.email, role: 'MENTEE', ...worldUserWhere(await worldOfOrg(application.orgId)) },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        })
      : null;
    const openRelations = account ? await openMenteeRelations(prisma, account.id) : [];
    // What the programme's own questions were answered with, until an approval carries it onto the account (#1803).
    const answeredForms = await stagedFormAnswers(application.orgId, application.formAnswers);
    return NextResponse.json({ application, screeningRequired, openRelations, answeredForms });
  });
}

const decideSchema = z.object({
  action: z.enum(['review', 'approve', 'reject', 'note']),
  reason: z.string().min(1).max(2000).optional(),
  note: z.string().max(2000).optional(),
  // What happens to the applicant's own open mentee relations (#1506):
  // z.string() + the whitelist in promotionRelationsRule.ts, never z.enum.
  promotionChoice: z.string().max(16).optional(),
});

// A signal (not a real error) used to unwind the approve transaction when the
// email belongs to an account whose role we must not silently repurpose.
class RoleConflictError extends Error {}

// The promotion needs the admin's choice for the applicant's open mentee
// relations (#1506); unwinds the approval transaction like the two above.
class PromotionChoiceError extends Error {
  constructor(public code: 'promotion_choice_required' | 'invalid_promotion_choice', public openRelations: OpenMenteeRelation[]) {
    super(code);
  }
}

// Unwinds the approve transaction when the org's screening policy (#1807)
// names items that are not done yet.
class ScreeningIncompleteError extends Error {
  constructor(public missing: ScreeningItem[]) {
    super('screening_incomplete');
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('user.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // A mentorship module (#2352): refused for a vertical that does not carry it.
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  const { id } = await params;

  const parsed = decideSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const { action, reason, note, promotionChoice } = parsed.data;
  if (action === 'reject' && !reason?.trim()) {
    return NextResponse.json({ error: 'A rejection reason is required' }, { status: 400 });
  }

  return await withTenantScope(session, async () => {
    const application = await prisma.mentorApplication.findFirst({
      // Inside the caller's tenant only (#2542): 404 for another tenant's row.
      where: withinTenant({ id }, await tenantWhere(session)),
      select: { id: true, status: true, fullName: true, email: true, locale: true, orgId: true, capacity: true, expertise: true },
    });
    if (!application) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    if (action === 'note') {
      // The note lives in its own column. It used to be written to
      // `rejectReason`, so saving a note on a rejected application silently
      // destroyed the reason the admin had recorded for the decision (#1806) —
      // the two are different things: one documents a decision, the other is
      // private working commentary. An emptied note is stored as NULL rather
      // than '' so "no note" and "a note that is blank" are the same state.
      const trimmed = note?.trim();
      await prisma.mentorApplication.update({
        where: { id },
        data: { adminNote: trimmed ? trimmed : null },
      });
      await logActivity({
        action: 'mentor_application.note_saved',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'mentor_application',
        targetId: id,
        // The note text itself is deliberately NOT logged — it is private
        // admin commentary, and the activity log is read by more people than
        // the application detail page is.
        detail: `application ${id}`,
        request,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === 'review') {
      const updated = await prisma.mentorApplication.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'UNDER_REVIEW' },
      });
      if (updated.count === 0) {
        return NextResponse.json({ error: 'Already decided or already under review', code: 'already_decided' }, { status: 409 });
      }
      // Not awaited — a slow/unreachable SMTP server must not hold up the
      // admin's click (see the identical note in the public POST handler).
      void sendMentorApplicationUnderReviewEmail({
        to: application.email,
        fullName: application.fullName,
        locale: application.locale,
        orgId: application.orgId,
      }).catch((e) => logger.error('Mentor application under-review email failed', { error: e }));
      await logActivity({
        action: 'mentor_application.decided',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'mentor_application',
        targetId: id,
        detail: 'under_review',
        request,
      });
      return NextResponse.json({ ok: true, status: 'UNDER_REVIEW' });
    }

    if (action === 'reject') {
      const updated = await prisma.mentorApplication.updateMany({
        where: { id, status: { in: [...DECIDABLE] } },
        data: { status: 'REJECTED', decidedAt: new Date(), decidedById: session.user.id, rejectReason: reason },
      });
      if (updated.count === 0) {
        return NextResponse.json({ error: 'Already decided', code: 'already_decided' }, { status: 409 });
      }
      void sendMentorApplicationRejectedEmail({
        to: application.email,
        fullName: application.fullName,
        locale: application.locale,
        orgId: application.orgId,
      }).catch((e) => logger.error('Mentor application rejection email failed', { error: e }));
      await logActivity({
        action: 'mentor_application.decided',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'mentor_application',
        targetId: id,
        detail: 'rejected',
        request,
      });
      return NextResponse.json({ ok: true, status: 'REJECTED' });
    }

    // action === 'approve' — the status flip and the account-side write must
    // succeed or fail together: an application is only ever left APPROVED if
    // the account operation actually worked.
    //
    // WORLDS (#2590): the account this approval creates or promotes lives in the
    // APPLICATION'S world — the vertical of `application.orgId`, where a public
    // application (filed with no org) reads as the default org, i.e. INTERNSHIP —
    // and never in "whatever world an account with this address happens to be in"
    // or in the approving admin's own. One mailbox may hold an internship account
    // and a marketing account, so a bare by-address lookup could promote the
    // wrong person-row (a marketing ADMIN account would even trip the role
    // conflict below and block an applicant who has no internship account at
    // all). Resolved once, outside the transaction: it is a read of the
    // organization, not of anything this transaction writes.
    const home = await defaultOrgId();
    const applicationWorld = await worldOfOrg(application.orgId);
    // The screening gate (#1807): the org may require checklist items before
    // approval. Empty (the default) → no read, no refusal — approval exactly as
    // before. The checklist is read inside the transaction that flips the
    // status, so an item unticked a moment earlier cannot slip through.
    const screeningRequired = parseRequired(await resolveSettingRaw('mentorScreeningRequired', { orgId: await settingsOrgOf(session) }));
    const result = await prisma.$transaction(async (tx) => {
      if (screeningRequired.length > 0) {
        const row = await tx.mentorApplication.findUnique({ where: { id }, select: { screeningChecklist: true } });
        const missing = missingRequired(parseChecklist(row?.screeningChecklist), screeningRequired);
        if (missing.length > 0) throw new ScreeningIncompleteError(missing);
      }
      const updated = await tx.mentorApplication.updateMany({
        where: { id, status: { in: [...DECIDABLE] } },
        data: { status: 'APPROVED', decidedAt: new Date(), decidedById: session.user.id },
      });
      if (updated.count === 0) return { outcome: 'already_decided' as const };

      // Read through `tx` (not userWorld's helper, which uses the global client)
      // so the lookup stays inside the transaction that flips the status.
      const existingUser = await tx.user.findFirst({
        where: { email: application.email, ...worldUserWhere(applicationWorld) },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          role: true,
          email: true,
          fullName: true,
          orgId: true,
          emailNotifications: true,
          notificationPrefs: true,
          skills: true,
          mentorCapacity: true,
        },
      });

      if (existingUser) {
        // The account may have been opened in another organization of this world
        // since the application came in; that person is not this admin's to promote.
        if ((existingUser.orgId ?? home) !== (application.orgId ?? home)) throw new RoleConflictError();
        // Never silently repurpose an ADMIN/COMPANY/SOURCE account's role —
        // only a MENTEE (or an already-MENTOR account) is safe to touch.
        if (existingUser.role !== 'MENTEE' && existingUser.role !== 'MENTOR') {
          throw new RoleConflictError();
        }
        // A MENTEE promoted in place may still be the mentee of open
        // relations (#1506): the admin chooses what happens to them, in this
        // transaction, or the approval does not go through.
        let promotion: { choice: PromotionChoice | null; changed: string[]; ended: EndedRelation[] } = { choice: null, changed: [], ended: [] };
        if (existingUser.role === 'MENTEE') {
          const open = await openMenteeRelations(tx, existingUser.id);
          const check = checkPromotionChoice(open.length, promotionChoice);
          if (!check.ok) throw new PromotionChoiceError(check.code, open);
          if (check.choice) {
            promotion = { choice: check.choice, ...(await applyPromotionChoice(tx, { userId: existingUser.id, choice: check.choice, actorId: session.user.id })) };
          }
        }
        const user = existingUser.role === 'MENTOR'
          ? existingUser
          : await tx.user.update({
              where: { id: existingUser.id },
              data: {
                role: 'MENTOR',
                // The role lives in the JWT until the next sign-in: without a
                // cutoff the promoted account kept a MENTEE token (#1506) — the
                // same stamp the admin's role convert writes. Like that path it
                // leaves remembered devices alone: their refresh reads the user
                // fresh and mints the new role (src/lib/trustedDevice.ts).
                sessionsValidFrom: new Date(),
                mentorCapacity: existingUser.mentorCapacity ?? application.capacity ?? undefined,
                // Only fill in skills if the account has none yet — never
                // overwrite what the person already curated on their profile.
                skills: Array.isArray(existingUser.skills) && existingUser.skills.length > 0
                  ? undefined
                  // Re-capped on the way in: rows created before #2314 can
                  // hold one over-long blob, and this is the moment it would
                  // become a mentor's profile.
                  : (capSkills(application.expertise as string[] | null) as Prisma.InputJsonValue),
              },
              select: {
                id: true, role: true, email: true, fullName: true, orgId: true,
                emailNotifications: true, notificationPrefs: true, skills: true, mentorCapacity: true,
              },
            });
        return { outcome: 'promoted' as const, user, promotion };
      }

      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const invitation = await tx.invitationToken.create({
        data: {
          token,
          email: application.email,
          role: 'MENTOR',
          expiresAt,
          invitedById: session.user.id,
          // The invitation carries the application's org so registration creates
          // the mentor in THAT org's world (#2590) instead of depending on
          // whichever tenant context the approving admin happens to be bound to.
          // `?? undefined` keeps an org-less application exactly as before:
          // nothing written, so registration resolves it to the default org.
          orgId: application.orgId ?? undefined,
        },
      });
      return { outcome: 'invited' as const, invitation };
    }).catch((e) => {
      if (e instanceof RoleConflictError) return { outcome: 'role_conflict' as const };
      if (e instanceof PromotionChoiceError) return { outcome: 'promotion_choice' as const, code: e.code, openRelations: e.openRelations };
      if (e instanceof PromotionConflictError) return { outcome: 'promotion_conflict' as const };
      if (e instanceof ScreeningIncompleteError) return { outcome: 'screening_incomplete' as const, missing: e.missing };
      throw e;
    });

    if (result.outcome === 'already_decided') {
      return NextResponse.json({ error: 'Already decided', code: 'already_decided' }, { status: 409 });
    }
    if (result.outcome === 'screening_incomplete') {
      return NextResponse.json(
        { error: 'Required screening items are not done', code: 'screening_incomplete', missing: result.missing },
        { status: 409 }
      );
    }
    if (result.outcome === 'promotion_choice') {
      return NextResponse.json(
        { error: 'Choose what happens to the applicant’s open mentee relations', code: result.code, openRelations: result.openRelations },
        { status: 400 }
      );
    }
    if (result.outcome === 'promotion_conflict') {
      return NextResponse.json({ error: 'A relation changed meanwhile', code: 'promotion_conflict' }, { status: 409 });
    }
    if (result.outcome === 'role_conflict') {
      return NextResponse.json(
        { error: 'An account with a different role already exists for this email', code: 'role_conflict' },
        { status: 409 }
      );
    }

    if (result.outcome === 'promoted') {
      const user = result.user;
      await afterPromotionEnded(result.promotion.ended, session.user.id);
      // Reclassified as coaching: a hire on it leaves the placement ledger.
      await correctPlacements(result.promotion.changed);
      // Dual-write the canonical twin of the (possibly just copied) list (#1818).
      await syncUserSkills(user.id, user.orgId, Array.isArray(user.skills) ? (user.skills as string[]) : []);
      // The answers staged on the application (#1803) now have an account.
      await carryMentorApplicationAnswers(user);
      if (user.email && emailAllowed(user, 'mentorship')) {
        void sendMentorApplicationApprovedEmail({
          to: user.email,
          fullName: user.fullName,
          locale: application.locale,
          orgId: user.orgId,
          // Only this branch has a User row to hang preferences and an
          // unsubscribe token off: the applicant already had an account and it
          // was promoted in place. The `invited` branch below deliberately
          // passes none — the recipient is an e-mail address on a MentorApplication
          // with no user yet, so there is nothing to unsubscribe and the
          // register link is the only way they get in.
          userId: user.id,
        }).catch((e) => logger.error('Mentor application approval email failed', { error: e }));
      }
      await notify(user.id, 'mentor_application.approved', {}, '/mentor');
    } else {
      const appUrl = await appOriginForOrg(application.orgId); // #2495
      void sendMentorApplicationApprovedEmail({
        to: application.email,
        fullName: application.fullName,
        locale: application.locale,
        orgId: application.orgId,
        registerUrl: `${appUrl}/auth/register?token=${result.invitation.token}`,
        // no-user-row: this is the invited branch — the approval created an
        // InvitationToken, not a User, so there is no id to mint an unsubscribe
        // token from and nothing to gate on. The promoted branch above passes
        // `user.id` precisely because there a User does exist.
      }).catch((e) => logger.error('Mentor application approval email failed', { error: e }));
    }

    await logActivity({
      action: 'mentor_application.decided',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'mentor_application',
      targetId: id,
      detail:
        `approved · ${result.outcome}` +
        (result.outcome === 'promoted' && result.promotion.choice
          ? ` · open relations ${result.promotion.choice} (${result.promotion.changed.length})`
          : ''),
      request,
    });

    return NextResponse.json({ ok: true, status: 'APPROVED', accountAction: result.outcome });
  });
}
