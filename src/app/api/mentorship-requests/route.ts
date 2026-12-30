import { isLivePending, requestExpiresAt } from '@/lib/requestExpiryRule';
import { NextResponse, after } from 'next/server';
import { getMentorAvailability } from '@/lib/mentorAvailability';
import { selfSelectedCount } from '@/lib/selfMatchSeats';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { notify } from '@/lib/notify';
import { emailAllowed } from '@/lib/notificationPrefs';
import { emailGroupAllowedForCategory } from '@/lib/emailGroups';
import { sendMentorshipRequestEmail } from '@/services/emailService';
import { getMenteeRequestGate } from '@/lib/requestGate';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { tenantAdminWhere } from '@/lib/tenantAdmins';
import { requireCapability } from '@/lib/capabilityGate';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { logger } from '@/lib/logger';

// Mentee-side mentorship requests (#590): a mentee asks for a mentor; an admin
// approves (creating the MentorshipRelation) or rejects via the admin queue.

const createSchema = z.object({
  message: z.string().max(TEXT_LIMITS.mentorshipRequestMessage).optional(),
  targetPosition: z.string().max(120).optional(),
  // Matching preferences (#939, story #900) — advisory hints for the admin
  // queue; nothing is auto-assigned from them.
  preferredField: z.string().max(120).optional(),
  preferredLanguages: z.array(z.string().min(1).max(32)).max(8).optional(),
  preferredMentorId: z.string().optional(),
});

// GET — the caller's own requests, newest first.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.user.role !== 'MENTEE') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  return await withTenantScope(session, async () => {
    const [requests, gate] = await Promise.all([
      prisma.mentorshipRequest.findMany({
        where: { menteeId: session.user.id },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: {
          id: true,
          status: true,
          message: true,
          targetPosition: true,
          preferredField: true,
          preferredLanguages: true,
          preferredMentor: { select: { id: true, fullName: true } },
          // The caller's OWN re-match requests (#1801) — their own words back,
          // which is the one direction that is always fine. The mentor of the
          // pairing being replaced never reaches this handler.
          replacesRelationId: true,
          rematchReason: true,
          createdAt: true,
          decidedAt: true,
          // Expiry and cancellation (#1775): the countdown, and the reason an
          // admin gave for withdrawing the request — owed to the mentee.
          expiresAt: true,
          cancelReason: true,
        },
      }),
      getMenteeRequestGate(session.user.id),
    ]);
    return NextResponse.json({ requests, gate });
  });
}

// POST — create a request. Guards: one PENDING at a time, no request while a
// mentorship is already active, and a 1h cooldown between submissions (spam).
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.user.role !== 'MENTEE') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  // The portal that files these is closed to a product without mentorship; a
  // direct POST must not put a request in front of that org's admins either.
  const denied = await requireCapability(resolveOrgId(session), 'mentorship');
  if (denied) return denied;

  return await withTenantScope(session, async () => {
    const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

    // Onboarding gate (#591) — server-side, never trust the UI: profile + CV
    // must be complete before a request is accepted.
    const gate = await getMenteeRequestGate(session.user.id);
    if (!gate.complete) {
      return NextResponse.json(
        { error: 'Complete your onboarding first', code: 'onboarding_incomplete', missing: gate.missing },
        { status: 400 }
      );
    }

    const [activeRelation, pending, latest] = await Promise.all([
      prisma.mentorshipRelation.findFirst({ where: { menteeId: session.user.id, status: 'ACTIVE' }, select: { id: true } }),
      // A PENDING request past its expiry no longer blocks (#1775): the daily
      // sweep marks it EXPIRED, but the mentee is not made to wait for 09:00.
      prisma.mentorshipRequest.findFirst({
        where: { menteeId: session.user.id, status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        select: { id: true, createdAt: true, expiresAt: true },
      }),
      prisma.mentorshipRequest.findFirst({ where: { menteeId: session.user.id }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    if (activeRelation) {
      return NextResponse.json({ error: 'You already have an active mentorship', code: 'already_mentored' }, { status: 409 });
    }
    if (pending && isLivePending({ status: 'PENDING', ...pending }, new Date())) {
      return NextResponse.json({ error: 'You already have a pending request', code: 'already_pending' }, { status: 409 });
    }
    if (latest && Date.now() - latest.createdAt.getTime() < 60 * 60 * 1000) {
      return NextResponse.json({ error: 'Please wait before submitting another request', code: 'rate_limited' }, { status: 429 });
    }

    const message = parsed.data.message?.trim() || null;
    const targetPosition = parsed.data.targetPosition?.trim() || null;
    const preferredField = parsed.data.preferredField?.trim() || null;
    const preferredLanguages = (parsed.data.preferredLanguages ?? []).map((l) => l.trim()).filter(Boolean);
    const preferredMentorId = parsed.data.preferredMentorId?.trim() || null;

    // A preferred mentor must be one the mentee can actually see in the
    // directory (#939): active MENTOR with publicProfile AND an active
    // MENTOR_DIRECTORY_VISIBILITY consent — the exact visibility rule of
    // GET /api/mentors (story #900). Anything else is rejected, so a mentee
    // can never point the admin at a mentor who has not opted in.
    if (preferredMentorId) {
      // The mentee's own tenant by the tenantWhere() rule (#2542): an org-less
      // session is the default org's, and the default org also owns NULL-org
      // mentors — a bare `orgId: resolveOrgId(session)` read both wrong.
      const preferredMentor = await prisma.user.findFirst({
        where: withinTenant(
          {
            id: preferredMentorId,
            role: 'MENTOR' as const,
            isActive: true,
            publicProfile: true,
            consents: { some: { type: 'MENTOR_DIRECTORY_VISIBILITY' as const, grantedAt: { not: null }, revokedAt: null } },
          },
          await tenantWhere(session),
        ),
        select: { id: true, mentorCapacity: true, acceptingMentees: true, selfMatchLimit: true },
      });
      if (!preferredMentor) {
        return NextResponse.json({ error: 'invalid_preferred_mentor' }, { status: 400 });
      }
      // The mentor's self-match limit (#1808) is binding here — naming a mentor
      // is a self-selection. Capacity and the on/off switch stay advisory on
      // this path as before: the admin decides the request either way.
      const [activeMenteeCount, selfSelected] = await Promise.all([
        prisma.mentorshipRelation.count({ where: { mentorId: preferredMentor.id, status: 'ACTIVE' } }),
        selfSelectedCount(preferredMentor.id),
      ]);
      const availability = getMentorAvailability({
        mentorCapacity: preferredMentor.mentorCapacity,
        activeMenteeCount,
        acceptingMentees: preferredMentor.acceptingMentees,
        selfMatchLimit: preferredMentor.selfMatchLimit,
        selfSelectedCount: selfSelected,
        context: 'self_select',
      });
      if (availability.status === 'self_match_full') {
        return NextResponse.json({ error: 'mentor_self_match_full', code: 'mentor_self_match_full' }, { status: 409 });
      }
    }

    const created = await prisma.mentorshipRequest.create({
      data: { menteeId: session.user.id, message, targetPosition, preferredField, preferredLanguages, preferredMentorId, expiresAt: requestExpiresAt(new Date()) },
      select: { id: true, status: true, createdAt: true },
    });

    const menteeName = session.user.name;
    // The mentee's own org's admins only (#2542): this request is theirs to
    // decide, and the queue that lists it is scoped by the mentee's org. The
    // query used to have no org filter, so every tenant's admins got the bell
    // AND the mail for every other tenant's requests.
    const admins = await prisma.user.findMany({
      where: await tenantAdminWhere(resolveOrgId(session)),
      select: { id: true, fullName: true, email: true, orgId: true, emailNotifications: true, notificationPrefs: true },
    });
    await Promise.all(
      admins.map((a) =>
        notify(a.id, menteeName ? 'mentorship_request.new' : 'mentorship_request.newGeneric', menteeName ? { from: menteeName } : {}, '/admin/mentorship')
      )
    );

    // Email the admin queue too (#668): a pending request used to be visible only
    // to an admin who happened to log in. Opt-out respected, failures logged.
    // sendMentorshipRequestEmail takes fixed params, so the matching
    // preferences (#939) are appended to its free-text `message` param.
    const preferenceLines = [
      preferredField ? `Preferred field: ${preferredField}` : null,
      preferredLanguages.length ? `Preferred languages: ${preferredLanguages.join(', ')}` : null,
    ].filter((l): l is string => l !== null);
    const emailMessage = [message, ...preferenceLines].filter(Boolean).join('\n') || null;
    // After the response: one mail per admin is not the mentee's wait.
    after(async () => {
      for (const a of admins) {
        if (!a.email || !emailAllowed(a, 'mentorship') || !emailGroupAllowedForCategory(a, 'mentorship-request')) continue;
        try {
          await sendMentorshipRequestEmail({
            adminName: a.fullName,
            menteeName: menteeName ?? 'a mentee',
            targetPosition,
            message: emailMessage,
            orgId: a.orgId,
            // One mail per admin, so the id is the admin being written to on this
            // iteration — not session.user.id, which is the mentee who filed the
            // request and is not a recipient of this mail at all.
            userId: a.id,
          });
        } catch (e) {
          logger.error('Mentorship request admin email failed', { error: e });
        }
      }
    });

    return NextResponse.json({ request: created }, { status: 201 });
  });
}
