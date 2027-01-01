import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { actorFromSession, can, requireRoleOrPermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { createInvitation, invitationOrgWhere } from '@/lib/inviteCreate';
import { resolveOrgId } from '@/lib/orgScope';
import { WITHOUT_ACCESS_WHERE } from '@/lib/menteeAccount';
import { emailTakenInOrgWorld } from '@/lib/userWorld';
import { withTenantScope } from '@/lib/orgContext';
import { isProjectOwner } from '@/lib/projectAccess';
import { mentorLoadWarnings } from '@/lib/mentorLoadWarnings';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { locales } from '@/i18n/config';
import { z } from 'zod';
import { hasOtherActiveMentorship, ALREADY_MENTORED_ERROR } from '@/lib/activeMentorship';
import { requireCapability } from '@/lib/capabilityGate';
import { enforceQuota } from '@/lib/quota';
import { quotaError, takesAdminSeat } from '@/lib/quotaRule';
import { appOriginForOrg } from '@/lib/orgLinkOrigin';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { logger } from '@/lib/logger';
import { outsideProgram } from '@/lib/programReach';

// Email invitations (#51).
//
// Who may invite whom, and what happens when the link is used:
//   ADMIN  → ADMIN | MENTOR | MENTEE. May name the mentor a new mentee should be
//            attached to (`mentorId`), or the mentee a new mentor should take on
//            (`menteeId`), and a project to join. Registering through the link
//            then creates that mentorship straight away — the same "click and you
//            are connected" behaviour a mentor's own invite has always had.
//   MENTOR → MENTEE. The mentorship is with the inviting mentor.
//   MENTEE → MENTEE. No mentorship (a mentee cannot mentor); the invitee is
//            recorded as referred by them.
// Every invitation also records `invitedById`, which becomes the new account's
// `referredById` — so admins and mentors count as a *source* just like mentees.
//
// An invitation does not have to carry an address (#670). Leaving `email` empty
// mints a shareable link instead: nothing is sent, the inviter passes the URL on
// by hand (WhatsApp, in person, printed on a flyer), and whoever registers with
// it lands in exactly the same place a named invitee would — including the
// automatic mentorship. The link stays single-use and 7-day-limited, so a leaked
// one costs at most one unwanted account in the invited role.
const inviteSchema = z.object({
  // '' is the "no address" case the form sends for an untouched field; a
  // non-empty value still has to be a real address.
  email: z.union([z.string().email('Invalid email').max(TEXT_LIMITS.invitationEmail), z.literal('')]).optional().nullable(),
  // The sender's private note about the link — how they recognise it later.
  label: z.string().trim().max(TEXT_LIMITS.invitationLabel).optional().nullable(),
  role: z.enum(['MENTOR', 'MENTEE', 'ADMIN']),
  // Which language the invitation mail is written in (#1720). The invitee has
  // no account, so there is no `preferredLanguage` to read and no browser to ask
  // — the inviter picks it in the form. Optional: an API client that omits it
  // gets the inviter's own UI language, resolved below.
  locale: z.enum(locales).optional().nullable(),
  mentorId: z.string().min(1).optional().nullable(),
  menteeId: z.string().min(1).optional().nullable(),
  projectId: z.string().min(1).optional().nullable(),
});

const ALLOWED_ROLES: Record<string, ReadonlyArray<'MENTOR' | 'MENTEE' | 'ADMIN'>> = {
  ADMIN: ['ADMIN', 'MENTOR', 'MENTEE'],
  MENTOR: ['MENTEE'],
  MENTEE: ['MENTEE'],
};

export async function POST(request: Request) {
  try {
    // MENTOR and MENTEE invite on their role; an admin on the permission
    // layer's `org.invite` (#1571). Anyone else was never admitted.
    const gate = await requireRoleOrPermission(['MENTOR', 'MENTEE'], 'org.invite', { request });
    if ('error' in gate) return gate.error;
    const { session, admin } = gate;
    const allowed = admin ? ALLOWED_ROLES.ADMIN : ALLOWED_ROLES[session.user.role];
    if (!allowed) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // A MENTOR or MENTEE invitation is the mentorship module's self-serve path
    // (a mentor inviting their own mentee, a mentee a peer). A vertical without
    // `mentorship` — a MARKETING sales rep is a MENTOR (#2580) — invites nobody:
    // bringing people into the tenant stays an ADMIN act there. INTERNSHIP
    // carries the module, so this is a no-op for it.
    if (!admin) {
      const denied = await requireCapability(session.user.orgId, 'mentorship');
      if (denied) return denied;
    }

    return await withTenantScope(session, async () => {
      const body = await request.json().catch(() => null);
      const parsed = inviteSchema.safeParse(body);

      if (!parsed.success) {
        return NextResponse.json(
          { error: 'Validation failed', details: z.flattenError(parsed.error) },
          { status: 400 }
        );
      }

      const { role } = parsed.data;
      // Empty/whitespace address → an email-less shareable link.
      const email = parsed.data.email?.trim() ? parsed.data.email.trim() : null;
      const label = parsed.data.label?.trim() || null;
      if (!allowed.includes(role)) {
        return NextResponse.json({ error: `You cannot invite a ${role.toLowerCase()}` }, { status: 403 });
      }

      // Who the invitee gets connected to. A mentor invites on their own behalf;
      // an admin picks the counterpart explicitly.
      let mentorId: string | null = null;
      let menteeId: string | null = null;
      if (session.user.role === 'MENTOR' && role === 'MENTEE') {
        mentorId = session.user.id;
      } else if (admin) {
        mentorId = parsed.data.mentorId || null;
        menteeId = parsed.data.menteeId || null;
      }
      // Capacity/availability warning (#942): advisory only, mirrors POST
      // /api/mentorship and the request-approval endpoint's use of
      // getMentorAvailability(). The MentorshipRelation itself isn't created
      // yet here — that happens at registration (register/route.ts) — this
      // just warns the admin up front about the mentor they're pre-linking.
      let warnings: string[] = [];
      if (mentorId) {
        // The pre-linked people come from the caller's tenant (#3588); another
        // org's id is refused like an inactive one, and nothing of it is read back.
        const mentor = await prisma.user.findFirst({
          where: withinTenant({ id: mentorId }, await tenantWhere(session)),
          select: { role: true, isActive: true, mentorCapacity: true, acceptingMentees: true },
        });
        if (!mentor?.isActive || (mentor.role !== 'MENTOR' && mentor.role !== 'ADMIN')) {
          return NextResponse.json({ error: 'The chosen mentor is not an active mentor', code: 'mentor_inactive' }, { status: 400 });
        }
        warnings = await mentorLoadWarnings(mentorId, mentor);
      }
      if (menteeId) {
        const mentee = await prisma.user.findFirst({ where: withinTenant({ id: menteeId }, await tenantWhere(session)), select: { role: true, isActive: true } });
        if (!mentee?.isActive || mentee.role !== 'MENTEE') {
          return NextResponse.json({ error: 'The chosen mentee is not an active mentee', code: 'mentee_inactive' }, { status: 400 });
        }
      }
      // A mentee invite may name a mentor; a mentor invite may name a mentee.
      if (role === 'MENTEE') menteeId = null;
      if (role === 'MENTOR') mentorId = null;
      if (parsed.data.role === 'ADMIN') { mentorId = null; menteeId = null; }

      // Back door (#419): pre-linking a mentee is what creates the relation at
      // registration (register/route.ts), so the 409 POST /api/mentorship gives
      // is owed HERE — while the admin is still looking at the form, not
      // silently days later in a click they never see. Only the mentee
      // direction can conflict: a named mentor is paired with a person who does
      // not exist yet, so there is nothing for them to already have.
      if (menteeId && (await hasOtherActiveMentorship(prisma, menteeId))) {
        return NextResponse.json(ALREADY_MENTORED_ERROR, { status: 409 });
      }

      // Only somebody who runs the project may hand out membership to it.
      const projectId: string | null = parsed.data.projectId || null;
      if (projectId) {
        // Pre-linking an invitation to a project is a projects-module write
        // (#2502): acceptance upserts a ProjectMember.
        const capGate = await requireCapability(session.user.orgId, 'projects');
        if (capGate) return capGate;
        if (!(await isProjectOwner(session.user, projectId)) || (await outsideProgram(session.user, { projectId }))) {
          return NextResponse.json({ error: 'You cannot add members to that project', code: 'project_not_yours' }, { status: 403 });
        }
      }

      // Both duplicate guards are address-based, so they only apply to a named
      // invitation. An email-less link has nothing to collide with — and several
      // of them at once is the point (one per person you hand it to).
      if (email) {
        // "Already registered" is asked IN THE INVITER'S WORLD (#2590). One
        // mailbox can hold an internship account and a marketing account (two
        // rows, two tenants), so a marketing admin inviting an address that only
        // exists on the internship side must go through — the invitation proves
        // control of the mailbox and the acceptance creates the second,
        // independent account (register/route.ts). The refusal below therefore
        // says nothing about the OTHER world: an address that lives only there
        // reads exactly like an unknown one, so this form cannot be used to
        // probe which mailboxes hold an account in a product the caller does
        // not run. Single-world deployments: same lookup, same 409.
        const inviterOrgId = resolveOrgId(session);
        if (await emailTakenInOrgWorld(email, inviterOrgId)) {
          // On this organization's own list, but never given a password: what the
          // admin wants is the sign-in link, not a second record. Said to an
          // admin only, about their own organization.
          const record = admin
            ? await prisma.user.findFirst({ where: withinTenant({ email, role: 'MENTEE' as const, ...WITHOUT_ACCESS_WHERE }, await tenantWhere(session)), select: { id: true } })
            : null;
          if (record && !(await requireCapability(inviterOrgId, 'mentorship'))) {
            return NextResponse.json({ error: 'This person is on the list but has no sign-in link yet', code: 'needs_access' }, { status: 409 });
          }
          return NextResponse.json(
            { error: 'A user with this email already exists', code: 'email_taken' },
            { status: 409 }
          );
        }

        const existingToken = await prisma.invitationToken.findFirst({
          // A revoked invitation (#2071) is not an active one — withdrawing it
          // has to make re-inviting the same address possible again.
          // Keyed by (email, ORGANIZATION), not by email alone (#2590): an open
          // invitation for this mailbox into the other world's organization is a
          // different invitation that ends in a different account, and must
          // neither block this one nor leak that it exists.
          where: { email, ...(await invitationOrgWhere(inviterOrgId)), used: false, revokedAt: null, expiresAt: { gt: new Date() } },
        });
        if (existingToken) {
          return NextResponse.json(
            { error: 'An active invitation has already been sent to this email', code: 'invite_pending' },
            { status: 409 }
          );
        }
      }

      // The admin-seat quota (#1752). ADMIN only, on purpose: inviting a MENTOR
      // or a MENTEE is the free core and is never checked or counted — do not
      // widen this condition. An open ADMIN invitation holds a seat.
      if (takesAdminSeat(role)) {
        const seats = await enforceQuota(resolveOrgId(session), 'ADMIN_SEATS', { pendingAdminInvites: true });
        if (!seats.allowed) return NextResponse.json(quotaError(seats), { status: 403 });
      }

      // Shared with the bulk endpoint (#2070) so the token, the tenant, the
      // auto-pairing pointers and the mail template have exactly one
      // implementation. A failed send is reported, never fatal: the token is
      // already persisted and the admin can still share registerUrl by hand.
      // The invitation mail's language (#1720), in order of confidence:
      //   1. what the inviter explicitly chose in the form;
      //   2. the inviter's own `preferredLanguage` — a Turkish program is run by
      //      an admin whose UI is Turkish, and their invitees read Turkish;
      //   3. null, which sendInvitationEmail() resolves to the deployment
      //      default. There is no org-level default locale to consult.
      // Never Accept-Language: the same token is re-mailed later from a resend
      // (and from the bulk board) where no browser of the invitee's is involved.
      const inviter = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { preferredLanguage: true },
      });
      const locale = parsed.data.locale ?? inviter?.preferredLanguage ?? null;

      const { invitationId, registerUrl, emailSent } = await createInvitation({
        actor: { id: session.user.id, email: session.user.email },
        orgId: resolveOrgId(session),
        email,
        label,
        role,
        locale,
        mentorId,
        menteeId,
        projectId,
        request,
      });

      return NextResponse.json(
        {
          message: emailSent ? 'Invitation sent' : 'Invitation created (share the link manually)',
          invitationId,
          registerUrl,
          emailSent,
          warnings,
        },
        { status: 201 }
      );
    });
  } catch (error) {
    logger.error('Invite error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // "Admin" is the permission layer's answer (#1571).
    const actor = await actorFromSession(session);
    const isAdmin = !!actor && (await can(actor, 'user.read', undefined, session));

    return await withTenantScope(session, async () => {
      // Admins audit every invitation OF THEIR ORG; everyone else sees the ones
      // they sent. The tenant is ANDed in by hand: `withTenantScope` does
      // nothing with MT_ENFORCE_ISOLATION off, so an admin's `{}` used to read
      // every tenant's invitations — addresses and inviters included.
      const tenant = await tenantWhere(session);
      const invitations = await prisma.invitationToken.findMany({
        where: withinTenant(isAdmin ? {} : { invitedById: session.user.id }, tenant),
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          token: true,
          email: true,
          label: true,
          role: true,
          used: true,
          createdAt: true,
          expiresAt: true,
          openedAt: true,
          registeredAt: true,
          verifiedAt: true,
          invitedById: true,
          invitedBy: { select: { id: true, fullName: true } },
        },
      });

      // An email-less link has no second delivery path: it was never mailed and
      // resending it is meaningless, so losing the tab would strand the token
      // forever. Hand its URL back — but only to the person who minted it, and
      // only while it is still usable. Every other row keeps its token private.
      const appUrl = await appOriginForOrg(resolveOrgId(session)); // the tenant's own host (#2495)
      const now = new Date();
      const withLinks = invitations.map(({ token, invitedById, ...i }) => ({
        ...i,
        registerUrl:
          !i.email && !i.used && i.expiresAt > now && invitedById === session.user.id
            ? `${appUrl}/auth/register?token=${token}`
            : null,
      }));

      return NextResponse.json({ invitations: withLinks });
    });
  } catch (error) {
    logger.error('Get invitations error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
