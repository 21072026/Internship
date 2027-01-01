import { NextResponse } from 'next/server';
import { requireRoleOrPermission } from '@/lib/authz';
import { raiseRelationCreated } from '@/lib/relationCreatedEvent';
import { prisma } from '@/lib/prisma';
import { createUser } from '@/lib/userCreate';
import crypto from 'crypto';
import { z } from 'zod';
import { relationScheduleFields, scheduleCreateData } from '@/lib/relationSchedule';
import { relationScheduleDefaults } from '@/lib/relationScheduleDefaults';
import { isBenched, MENTOR_BENCHED_ERROR } from '@/lib/participantState';
import { writePairSeats } from '@/lib/relationParticipants';
import { createPasswordResetToken } from '@/lib/passwordReset';
import { mailIsOnItsWay } from '@/lib/mailDeliveryRule';
import { sendPasswordResetEmail } from '@/services/emailService';
import { slugify } from '@/lib/transliterate';
import { checkActiveRelationLimit, planLimitError } from '@/lib/planGate';
import { resolveOrgId } from '@/lib/orgScope';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { resolveStartStage } from '@/lib/pipelineStages';
import { stageTrialWindow } from '@/lib/trialWindow';
import { NO_LOGIN_PASSWORD, PLACEHOLDER_EMAIL_DOMAIN } from '@/lib/menteeAccount';
import { findPossibleDuplicates } from '@/lib/duplicateDetection';
import { emailTakenInOrgWorld } from '@/lib/userWorld';
import { appOriginForOrg } from '@/lib/orgLinkOrigin';
import {
  findActiveMentorship,
  ALREADY_MENTORED_ERROR,
  AlreadyMentoredError,
} from '@/lib/activeMentorship';
import { requireCapability } from '@/lib/capabilityGate';
import { logger } from '@/lib/logger';
import { TEXT_LIMITS } from '@/lib/textLimits';

const schema = z.object({
  fullName: z.string().trim().min(1).max(TEXT_LIMITS.userFullName),
  email: z.email().optional().or(z.literal('')),
  phone: z.string().max(TEXT_LIMITS.userPhone).optional(),
  whatsapp: z.string().max(TEXT_LIMITS.userPhone).optional(),
  city: z.string().trim().max(TEXT_LIMITS.profileShortText).optional(),
  university: z.string().trim().max(TEXT_LIMITS.profileShortText).optional(),
  department: z.string().trim().max(TEXT_LIMITS.profileShortText).optional(),
  // Legacy free-text referral. Still accepted so older clients keep working;
  // the form now sends the merged referrer below instead (#1296).
  referralSource: z.string().max(TEXT_LIMITS.profileShortText).optional(),
  // Who brought this mentee in — one field, two possible kinds: a registered
  // person or a Source row. Never both (#1296).
  referredById: z.string().optional().nullable(),
  sourceId: z.string().optional().nullable(),
  // Set on resubmit after the duplicate warning (#841): "yes, create anyway".
  confirmDuplicate: z.boolean().optional(),
  // The agreed duration and rhythm (#1784), all optional.
  ...relationScheduleFields,
});

// A mentor (or admin) creates a mentee and assigns it to themselves in one step.
export async function POST(request: Request) {
  try {
    const gate = await requireRoleOrPermission(['MENTOR'], 'relation.write', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;
    // A mentor inviting a mentee is the mentorship module (P3, MKT-6).
    const capGate = await requireCapability(session.user.orgId, 'mentorship');
    if (capGate) return capGate;
    return await withTenantScope(session, async () => {
      const parsed = schema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) {
        return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
      }
      const { fullName, email, ...rest } = parsed.data;
      // A benched mentor (#1778) takes no new mentee — not even one they add themselves.
      const self = await prisma.user.findUnique({ where: { id: session.user.id }, select: { participantState: true } });
      if (isBenched(self)) return NextResponse.json(MENTOR_BENCHED_ERROR, { status: 409 });

      // A real email means the mentee can be invited to set a password and log in.
      // No email → a deterministic placeholder for a tracking-only mentee (no login).
      // Not a dead end: once the mentor learns the real address, PATCH on this
      // route's [id] child fixes it and sends the activation link (#1123).
      const hasRealEmail = !!(email && email.length > 0);
      const finalEmail = hasRealEmail
        ? email!.trim().toLowerCase()
        : `mentee.${slugify(fullName)}.${crypto.randomBytes(2).toString('hex')}@${PLACEHOLDER_EMAIL_DOMAIN}`;

      // The creating user's tenant. Resolved before the duplicate check because
      // "already exists" is a per-WORLD question (#2590): the same mailbox may
      // hold an account in the other product, and that is a different person-
      // record — not a reason to refuse this mentee.
      const orgId = resolveOrgId(session);
      if (await emailTakenInOrgWorld(finalEmail, orgId)) {
        return NextResponse.json({ error: 'A user with this email already exists', code: 'email_taken' }, { status: 409 });
      }

      // Plan gate (#547): a new mentee here means a new active relation. Gate on
      // the creating user's tenant before creating anything. No-op for the
      // unlimited default org.
      const gate = await checkActiveRelationLimit(orgId);
      if (!gate.allowed) {
        return NextResponse.json(planLimitError(gate), { status: 403 });
      }

      // Duplicate pre-flight (#841): warn — never auto-merge, never block. The
      // mentor sees the matches and resubmits with confirmDuplicate to proceed.
      const duplicates = await findPossibleDuplicates({
        orgId,
        fullName,
        email: hasRealEmail ? finalEmail : null,
        phone: rest.phone,
        whatsapp: rest.whatsapp,
        university: rest.university,
      });
      if (duplicates.length > 0 && !parsed.data.confirmDuplicate) {
        return NextResponse.json(
          {
            error: 'possible_duplicate',
            possibleDuplicates: duplicates.map((m) => ({
              id: m.id,
              fullName: m.fullName,
              email: m.email,
              university: m.university,
              signals: m.signals,
            })),
          },
          { status: 409 },
        );
      }

      // The merged referrer (#1296). Exactly one kind may be set, and a person
      // referrer must be a real person-role account — the same rule
      // `PATCH /api/users/[id]` enforces, so both entry points agree.
      const referredById = rest.referredById || null;
      const sourceId = rest.sourceId || null;
      if (referredById && sourceId) {
        return NextResponse.json(
          { error: 'A person has one referrer: pass either referredById or sourceId, not both' },
          { status: 400 },
        );
      }
      if (referredById) {
        // The caller's tenant only (#3588), like the source below.
        const referrer = await prisma.user.findFirst({ where: withinTenant({ id: referredById }, await tenantWhere(session)), select: { role: true } });
        if (!referrer || !['ADMIN', 'MENTOR', 'MENTEE'].includes(referrer.role)) {
          return NextResponse.json({ error: 'Invalid source user' }, { status: 400 });
        }
      }
      if (sourceId) {
        // The caller's tenant only (#2570).
        const source = await prisma.source.findFirst({
          where: withinTenant({ id: sourceId }, await tenantWhere(session)),
          select: { id: true },
        });
        if (!source) return NextResponse.json({ error: 'Source not found' }, { status: 400 });
      }

      // The tenant's own first on-path stage (#1634), not the schema default —
      // a mentee added here must land in a column the mentor can actually see.
      // Read, so it stays outside the transaction.
      const pipelineStatus = await resolveStartStage(orgId);
      // A tenant whose first stage is TRIAL_ACTIVE gets the trial window with
      // the create (#2551); for every other start stage this is `{}`, no query.
      const trialWindow = await stageTrialWindow({ orgId, toStage: pipelineStatus, enteredAt: new Date() });
      // The agreed duration and rhythm (#1784): the mentor's choice, else the org's defaults.
      const schedule = scheduleCreateData(
        { expectedEndDate: parsed.data.expectedEndDate, durationMonths: parsed.data.durationMonths, expectedMeetingIntervalWeeks: parsed.data.expectedMeetingIntervalWeeks },
        new Date(),
        await relationScheduleDefaults(orgId),
      );

      // Account + mentorship in ONE transaction: a failure between the two used
      // to leave a mentee account with no relation, invisible to the mentor who
      // had just created it. The ACTIVE-mentor assertion (#419) is safe today
      // only because `mentee` was created two statements ago — it is here so
      // that the day this route grows a "link an existing candidate" branch
      // (which the duplicate pre-flight above makes a natural next feature) the
      // guard is already in place.
      let mentee;
      let relationId: string;
      try {
        ({ mentee, relationId } = await prisma.$transaction(async (tx) => {
          const created = await createUser(tx, {
            data: {
              email: finalEmail,
              password: NO_LOGIN_PASSWORD,
              role: 'MENTEE',
              fullName,
              orgId,
              skills: [],
              phone: rest.phone || null,
              whatsapp: rest.whatsapp || null,
              city: rest.city || null,
              university: rest.university || null,
              department: rest.department || null,
              referralSource: rest.referralSource || null,
              referredById,
              sourceId,
            },
          }, { source: 'mentor', actorId: session.user.id });
          const active = await findActiveMentorship(tx, created.id);
          if (active) throw new AlreadyMentoredError(created.id, active.id);
          const relation = await tx.mentorshipRelation.create({
            data: {
              mentorId: session.user.id,
              menteeId: created.id,
              orgId,
              pipelineStatus,
              ...trialWindow,
              ...schedule,
              // A mentor's own mentee is a placement relation from day one (#1503).
              funnelEnteredAt: new Date(),
            },
          });
          await writePairSeats(tx, relation);
          return { mentee: created, relationId: relation.id };
        }));
      } catch (e) {
        if (e instanceof AlreadyMentoredError) {
          return NextResponse.json(ALREADY_MENTORED_ERROR, { status: 409 });
        }
        throw e;
      }

      await raiseRelationCreated({ relationId, orgId: orgId ?? null, mentorId: session.user.id, menteeId: mentee.id, actorId: session.user.id });

      // If the mentee has a real email, send a "set your password" link so they
      // can activate their account. The link is also returned so the UI can show
      // it (and the mentor can share it manually) even if the email fails.
      let setPasswordUrl: string | null = null;
      let emailSent = false;
      if (hasRealEmail) {
        const token = await createPasswordResetToken(mentee.id, 'SET_INITIAL');
        const appUrl = await appOriginForOrg(session.user.orgId); // the mentor's tenant is the mentee's (#2495)
        setPasswordUrl = `${appUrl}/auth/reset?token=${token}`;
        try {
          // #1720: the mentee account was created moments ago and has no
          // language of its own, so the activation mail follows the MENTOR who
          // created it — they know who they just added.
          const creator = await prisma.user.findUnique({
            where: { id: session.user.id },
            select: { preferredLanguage: true },
          });
          emailSent = mailIsOnItsWay(await sendPasswordResetEmail({
            to: mentee.email,
            token,
            fullName: mentee.fullName,
            purpose: 'SET_INITIAL',
            orgId,
            locale: creator?.preferredLanguage,
          }));
        } catch (e) {
          logger.error('Mentee set-password email failed', { error: e });
        }
      }

      return NextResponse.json({ menteeId: mentee.id, setPasswordUrl, emailSent }, { status: 201 });
    });
  } catch (error) {
    logger.error('Create mentee error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
