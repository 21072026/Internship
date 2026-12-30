import { NextResponse } from 'next/server';
import { requirePermission, sessionCan } from '@/lib/authz';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { programPeopleWhere, reportRelationScope } from '@/lib/programScopeRule';
import { logActivity } from '@/lib/activity';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { revokeAllTrustedDevices } from '@/lib/trustedDevice';
import { checkPromotionChoice, type PromotionChoice } from '@/lib/promotionRelationsRule';
import { afterPromotionEnded, applyPromotionChoice, openMenteeRelations, PromotionConflictError, type EndedRelation } from '@/lib/promotionRelations';
import { isPendingActivation, isErasedAccount, isUnusableEmail, isPlaceholderEmail } from '@/lib/menteeAccount';
import { verticalFor } from '@/lib/verticalContext';
import { IS_DEMO_MODE } from '@/lib/demoMode';
import { notify } from '@/lib/notify';
import { roleHome } from '@/lib/roleHome';
import { sendRoleChangeEmail } from '@/services/emailService';
import { isStageTransition } from '@/lib/stageChange';
import { getLastContacts } from '@/lib/lastContact';
import { blockingSkillIssue, parseSkills, skillErrorBody } from '@/lib/skills';
import { syncUserSkills } from '@/lib/skillsResolve';
import { countExemptAdmins } from '@/lib/ssoEnforcement';
import { isLastActiveOrgAdmin } from '@/lib/adminTiers';
import { logger } from '@/lib/logger';
import { leadAddress } from '@/lib/leadContact';

// Tenant (#2542): every lookup by id in this file is narrowed to the caller's
// own tenant (`tenantWhere`, src/lib/tenantFilter.ts), so a record of another
// tenant answers exactly like an id that does not exist — 404, confirming
// nothing. Not `assertSameOrg()`: that guard was a no-op while
// MT_ENFORCE_ISOLATION was off until #3588 (every deployment), and a
// MARKETING admin could read (and switch off) an INTERNSHIP mentee by id.

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const gate = await requirePermission('user.read', { request, listing: true });
    if ('error' in gate) return gate.error;
    const { session, grants } = gate;

    return await withTenantScope(session, async () => {
      // A PROGRAM_ADMIN (#1577) opens the people its lists show — anyone else
      // reads as missing — and on each of them only the relations inside its
      // grants: the person's other mentorships stay another programme's.
      const reach = reportRelationScope(grants) as Prisma.MentorshipRelationWhereInput | undefined;
      const user = await prisma.user.findFirst({
        where: withinTenant({ AND: [{ id }, grants ? programPeopleWhere(grants) : {}] }, await tenantWhere(session)),
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          // Only to derive `pendingActivation` below — destructured out before
          // the response so the column never reaches a client.
          password: true,
          phone: true,
          whatsapp: true,
          city: true,
          // The candidate's own clock (#1210) — the meeting scheduler on this
          // screen previews the picked time on it before the invite goes out.
          timezone: true,
          birthDate: true,
          referralSource: true,
          sourceId: true,
          referredById: true,
          referredBy: { select: { id: true, fullName: true, role: true } },
          source: { select: { id: true, name: true } },
          // Free-form labels on this person (#887).
          tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
          university: true,
          department: true,
          graduationYear: true,
          skills: true,
          cvUrl: true,
          createdAt: true,
          mentorCapacity: true,
          // A lead record's real address lives on its account (the user row
          // holds a generated stand-in) — shown instead of the stand-in.
          company: { select: { contactEmail: true } },
          // For mentor detail: their active mentees, pipeline stage, and the raw
          // evaluation scores (averaged on the client for a workload/quality view).
          mentorRelations: {
            where: reach,
            orderBy: { startDate: 'desc' },
            select: {
              id: true,
              status: true,
              pipelineStatus: true,
              startDate: true,
              mentee: { select: { id: true, fullName: true, email: true } },
              company: { select: { name: true } },
              evaluations: { select: { scores: true } },
            },
          },
          menteeRelations: {
            where: reach,
            orderBy: { startDate: 'desc' },
            include: {
              mentor: { select: { id: true, fullName: true, email: true } },
              company: { select: { id: true, name: true, industry: true } },
              // The lead's own person (#4273) — read for the address below, not sent.
              contact: { select: { email: true } },
              project: { select: { id: true, name: true } },
              cohort: { select: { id: true, name: true } },
              interactions: { orderBy: { date: 'desc' } },
              statusChanges: {
                orderBy: { createdAt: 'desc' },
                include: { changedBy: { select: { fullName: true } } },
              },
            },
          },
        },
      });

      if (!user) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      // A mentee record typed in by a mentor (or imported) has a sentinel where
      // the hash goes and can never sign in — the candidate page offers to fix
      // the address and send the activation link (#1123).
      const { password, company, ...rest } = user;
      // A marketing lead is a RECORD on the org's follow-up list, never a login
      // (docs/integrations/klaviyo.md § Who owns a new lead): no activation
      // offer, no password reset, a lead with a real address included — and the address shown is the real one from
      // its account, not the generated stand-in the row carries.
      const standIn = isPlaceholderEmail(rest.email);
      const leadRecord =
        rest.role === 'MENTEE' &&
        (standIn || isPendingActivation({ password })) &&
        (await verticalFor(session.user.orgId ?? '')) === 'MARKETING';
      const contactEmail = standIn ? leadAddress({ company, menteeRelations: rest.menteeRelations }) : rest.email;

      // "Next action" on the candidate page counts from the last CONTACT, which
      // includes the 1:1 message thread and not only the interaction log — the
      // same rule the mentor's attention queue applies (lib/lastContact.ts).
      // Sent alongside `interactions` rather than derived from it on the client,
      // because the messages themselves are not in this payload.
      const lastContacts = await getLastContacts(
        rest.menteeRelations.map((relation) => ({ id: relation.id, menteeId: relation.menteeId })),
      );

      return NextResponse.json({
        user: {
          ...rest,
          menteeRelations: rest.menteeRelations.map((relation) => ({
            ...relation,
            contact: undefined,
            lastContactAt: lastContacts.get(relation.id)?.at ?? null,
            statusChanges: relation.statusChanges.filter((change) =>
              isStageTransition(change.fromStatus, change.toStatus)
            ),
          })),
          pendingActivation: isPendingActivation({ password }),
          leadRecord,
          contactEmail,
          // May the caller log an interaction on this person's records (#3748)?
          // The admin half of POST /api/interactions' own rule, so the
          // click-to-call buttons are drawn only for whom that route accepts.
          canLogInteraction: await (async () => {
            return await sessionCan(session, 'relation.write');
          })(),
        },
      });
    });
  } catch (error) {
    logger.error('Get user error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PATCH — admin updates a user's account flags (currently: active/inactive).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const gate = await requirePermission('user.write', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;

    return await withTenantScope(session, async () => {
      const tenant = await tenantWhere(session);
      // The target must be in the caller's tenant before any field is looked
      // at — otherwise the validation answers below (400 "last SSO
      // exemption", "Only MENTOR and MENTEE accounts…") would describe a
      // foreign account, and the update would write it.
      const inTenant = await prisma.user.findFirst({ where: withinTenant({ id }, tenant), select: { id: true } });
      if (!inTenant) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      const body = await request.json();
      const data: {
        isActive?: boolean;
        pendingApproval?: boolean;
        sourceId?: string | null;
        referredById?: string | null;
        skills?: string[];
        mentorCapacity?: number | null;
        role?: 'MENTOR' | 'MENTEE';
        sessionsValidFrom?: Date;
        deactivatedBy?: string | null;
        rosterAbsentSince?: null;
        salesDispatcher?: boolean;
      } = {};
      let roleUnchanged = false;
      // The admin's choice for a promoted mentee's own open relations (#1506).
      let promotionChoice: PromotionChoice | null = null;
      let previousRole: string | null = null;
      let convertedUser: { email: string; fullName: string; preferredLanguage: string | null; orgId: string | null } | null = null;

      if (typeof body.isActive === 'boolean') {
        // Guard against an admin locking themselves out.
        if (id === session.user.id && body.isActive === false) {
          return NextResponse.json({ error: 'You cannot deactivate your own account', code: 'self_target' }, { status: 400 });
        }
        // The org keeps an active ORG_ADMIN (#1579, src/lib/adminTierRule.ts):
        // the same guard a tier change and account deletion ask.
        if (body.isActive === false) {
          const row = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, adminLevel: true, orgId: true } });
          if (row && (await isLastActiveOrgAdmin(row))) {
            return NextResponse.json({ error: 'This is the last active org admin', code: 'last_org_admin' }, { status: 409 });
          }
        }
        data.isActive = body.isActive;
        // An admin decision outranks the self-service door, so activating always
        // clears the "waiting for an admin" flag.
        //
        // Deactivating only *sets* it for an account that never got in. An
        // unverified sign-up still holds a verification link, and clicking it
        // would otherwise re-admit the account it was just rejected from
        // (src/app/api/auth/verify-email/route.ts). A verified account is
        // already barred there by its own `emailVerified`, so parking it too
        // buys no safety and costs it an honest sign-in message: pendingApproval
        // is exactly what lets /auth/signin tell "waiting for a review" apart
        // from "an admin switched you off" (#1085). Setting it on every
        // deactivation collapsed that distinction and told a deactivated user to
        // wait for an email that is never coming.
        if (body.isActive) {
          data.pendingApproval = false;
          // A human switching an account back on clears who switched it off
          // and restarts any roster-feed grace period from the next run
          // (#1966, docs/roster-feeds.md).
          data.deactivatedBy = null;
          data.rosterAbsentSince = null;
        } else {
          // Recorded so a roster feed can tell its own deactivation from a
          // human's: a feed reactivates only what a feed switched off (#1966).
          data.deactivatedBy = session.user.id;
          // A dispatcher who leaves stops being one (#3656): a later reactivation
          // must not silently bring the whole sales book back.
          data.salesDispatcher = false;
          const target = await prisma.user.findUnique({
            where: { id },
            select: { emailVerified: true, ssoExempt: true, orgId: true },
          });
          // The anti-lockout rule, read from a third direction (#1950).
          // `countExemptAdmins` only counts ACTIVE admins, so switching the
          // last break-glass account off removes the tenant's way back in just
          // as surely as revoking the exemption — and unlike a revocation it
          // looks like routine offboarding, so nothing would have warned
          // anyone. The fail-open in ssoEnforcement.ts does not cover this: a
          // plain IdP outage leaves the SAML config valid, `isSsoActive` true
          // and every password door shut. Deactivate through the same door as
          // a revocation: switch enforcement off, or exempt another admin.
          if (target?.ssoExempt && target.orgId) {
            const org = await prisma.organization.findUnique({
              where: { id: target.orgId },
              select: { ssoEnforced: true },
            });
            if (org?.ssoEnforced && (await countExemptAdmins(target.orgId)) <= 1) {
              return NextResponse.json(
                {
                  error:
                    'This is the last SSO exemption in an organization that enforces SSO. Grant another admin an exemption, or switch enforcement off first.',
                  code: 'last_sso_exemption',
                },
                { status: 400 }
              );
            }
          }
          data.pendingApproval = target ? !target.emailVerified : false;
          // Switching an account off must also end the sessions it already
          // has. `isActive` is only ever read at sign-in, so on its own this
          // column stops the *next* login and nothing else: the target's
          // 12-hour JWT kept working until it expired by itself, leaving a
          // deactivated user signed in for the rest of the day. Same recipe as
          // the role change below and /api/account/sign-out-all — the cutoff
          // makes lib/auth.ts reject every token minted before now, and the
          // remembered devices are revoked right after the update.
          //
          // Deactivation only: activating an account must not sign out
          // sessions that, by definition, do not exist.
          data.sessionsValidFrom = new Date();
        }
      }

      // Assign / clear the mentee's referral source.
      if ('sourceId' in body && (typeof body.sourceId === 'string' || body.sourceId === null)) {
        const sourceId = body.sourceId || null;
        // Same tenant only (#2570): now that every Source is stamped with its
        // org, another tenant's source is one this admin cannot see, so it is
        // not one they can point a person at.
        if (sourceId) {
          const source = await prisma.source.findFirst({ where: withinTenant({ id: sourceId }, tenant), select: { id: true } });
          if (!source) return NextResponse.json({ error: 'Source not found' }, { status: 400 });
        }
        data.sourceId = sourceId;
      }

      // Who brought this person in (#51). Any person — mentee, mentor or admin —
      // can be the source, so this is a plain user pointer rather than a Source
      // row; it is also set automatically by invitation/referral links. Self-
      // reference would make the "who referred whom" tree lie.
      if ('referredById' in body && (typeof body.referredById === 'string' || body.referredById === null)) {
        const target = body.referredById || null;
        if (target === id) {
          return NextResponse.json({ error: 'A user cannot be their own source' }, { status: 400 });
        }
        if (target) {
          // Same tenant only (#2542): a referrer from another tenant is not a
          // person this admin can see, so it is not one they can point at.
          const referrer = await prisma.user.findFirst({ where: withinTenant({ id: target }, tenant), select: { role: true } });
          if (!referrer || !['ADMIN', 'MENTOR', 'MENTEE'].includes(referrer.role)) {
            return NextResponse.json({ error: 'Invalid source user' }, { status: 400 });
          }
        }
        data.referredById = target;
      }

      // One referrer, two columns (#1296). `referredById` (a registered person)
      // and `sourceId` (a Source row) answer the same question — "who brought
      // this person in" — and used to be two separate selects. They are now a
      // single field, so both being set at once is a bug, not a state: reject it
      // outright, and let setting either kind clear the other even when the
      // client only sends the one it picked.
      //
      // Exception: on a SOURCE-role account `sourceId` is not a referrer, it is
      // *which source this login speaks for* (see /api/admin/source-users), so
      // it is never cleared as a side effect here.
      if ('referredById' in data || 'sourceId' in data) {
        if (data.referredById && data.sourceId) {
          return NextResponse.json(
            { error: 'A person has one referrer: pass either referredById or sourceId, not both' },
            { status: 400 }
          );
        }
        const target = await prisma.user.findUnique({ where: { id }, select: { role: true } });
        if (target?.role === 'SOURCE') {
          // The merged field sends both columns on every write. On a SOURCE
          // login that would clear the account's own binding, so the field
          // simply does not reach it — repointing a SOURCE account is a
          // deliberate single-key `{ sourceId }` write.
          if ('referredById' in data) delete data.sourceId;
        } else {
          if (data.referredById) data.sourceId = null;
          if (data.sourceId) data.referredById = null;
        }
      }

      // Mentor expertise (skills) — admin can populate so skill-match works.
      // Same rule as the profile route: split flexibly, then refuse the two
      // things only a human can fix (@/lib/skills, #2314).
      if (Array.isArray(body.skills) && body.skills.every((s: unknown) => typeof s === 'string')) {
        const skillParse = parseSkills(body.skills as string[]);
        const blocking = blockingSkillIssue(skillParse.issues);
        if (blocking) return NextResponse.json(skillErrorBody(blocking), { status: 400 });
        data.skills = skillParse.skills;
      }

      // Role conversion (#1243): a mentee graduates into mentoring, a mentor
      // steps back into a mentee seat. Only between those two people-roles —
      // ADMIN is deliberately not grantable here (no privilege escalation via a
      // routine PATCH; demoting an admin is also out, so the last-admin case
      // can't arise), and COMPANY/SOURCE accounts carry structural links a
      // flip would orphan. Open relations survive: the shells are derived from
      // the relation table (src/lib/dualRole.ts, #1141), so a converted mentor
      // still reaches their mentees and vice versa.
      if ('role' in body) {
        // The demo's accounts are shared, and converting one stamps the
        // sign-out-all cutoff — one visitor would sign every other visitor out
        // of it and park the advertised "mentor" login in the mentee portal
        // until the next reset. The path-level DEMO_BLOCKED_WRITES list can't
        // carry this (it would also kill the benign activate/skills edits on
        // this same route), so the field is refused here instead.
        if (IS_DEMO_MODE) {
          return NextResponse.json(
            { error: 'This is a shared demo, so that action is disabled here — it signs every other visitor out of the account.', code: 'demo_blocked' },
            { status: 403 }
          );
        }
        if (body.role !== 'MENTOR' && body.role !== 'MENTEE') {
          return NextResponse.json({ error: 'Role can only be changed to MENTOR or MENTEE' }, { status: 400 });
        }
        const target = await prisma.user.findUnique({
          where: { id },
          // email/fullName/preferredLanguage/orgId feed the post-update notice
          // to the converted person (#1252).
          select: { role: true, email: true, fullName: true, preferredLanguage: true, orgId: true },
        });
        if (!target) {
          return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }
        if (target.role !== 'MENTOR' && target.role !== 'MENTEE') {
          return NextResponse.json({ error: 'Only MENTOR and MENTEE accounts can be converted', code: 'role_not_convertible' }, { status: 400 });
        }
        // An erased account is anonymized history, not a person to repurpose —
        // and erasure rewrites the address to a sentinel that must never be
        // mailed (same refusal as PATCH /api/mentor/mentees/[id]).
        if (isErasedAccount(target)) {
          return NextResponse.json({ error: 'This account has been erased', code: 'account_erased' }, { status: 400 });
        }
        if (target.role === body.role) {
          // Idempotent no-op: a second tab (or second admin) whose row was
          // stale re-sends the role the account already has. Success, not a
          // cryptic "No supported fields" 400 — the state they asked for is
          // the state that exists.
          roleUnchanged = true;
        } else {
          // A mentee promoted to MENTOR may still be the mentee of open
          // relations (#1506): the admin decides what happens to them, or the
          // conversion does not go through. Applied with the role change below,
          // in one transaction.
          if (body.role === 'MENTOR') {
            const open = await openMenteeRelations(prisma, id);
            const check = checkPromotionChoice(open.length, body.promotionChoice);
            if (!check.ok) {
              return NextResponse.json(
                { error: 'Choose what happens to this person’s open mentee relations', code: check.code, openRelations: open },
                { status: 400 },
              );
            }
            promotionChoice = check.choice;
          }
          previousRole = target.role;
          convertedUser = target;
          data.role = body.role;
          // A role change ends the sales-dispatcher grant (#3656); an admin grants it again on purpose.
          data.salesDispatcher = false;
          // `role` lives in the JWT from sign-in until an explicit update(), so
          // without this a demoted mentor would keep a live staff-shell token.
          // Revoke every session (the sign-out-all cutoff); the next sign-in
          // mints the new role — and walks promotion through the 2FA setup gate
          // if the org policy covers mentors.
          data.sessionsValidFrom = new Date();
        }
      }

      // Mentor active-mentee capacity (null clears it).
      if ('mentorCapacity' in body) {
        const c = body.mentorCapacity;
        if (c === null || c === '') {
          data.mentorCapacity = null;
        } else if (typeof c === 'number' && Number.isInteger(c) && c >= 0 && c <= 999) {
          data.mentorCapacity = c;
        } else {
          return NextResponse.json({ error: 'Invalid mentorCapacity' }, { status: 400 });
        }
      }

      if (Object.keys(data).length === 0) {
        if (roleUnchanged) {
          return NextResponse.json({ user: { id, role: body.role } });
        }
        return NextResponse.json({ error: 'No supported fields to update' }, { status: 400 });
      }

      const userSelect = { id: true, isActive: true, sourceId: true, referredById: true, skills: true, mentorCapacity: true, role: true, orgId: true } as const;
      let promotion: { changed: string[]; ended: EndedRelation[] } = { changed: [], ended: [] };
      let user;
      if (promotionChoice) {
        // The relations and the role change together or not at all (#1506).
        try {
          user = await prisma.$transaction(async (tx) => {
            promotion = await applyPromotionChoice(tx, { userId: id, choice: promotionChoice!, actorId: session.user.id });
            return tx.user.update({ where: { id }, data, select: userSelect });
          });
        } catch (e) {
          if (e instanceof PromotionConflictError) {
            return NextResponse.json({ error: 'A relation changed meanwhile', code: 'promotion_conflict' }, { status: 409 });
          }
          throw e;
        }
        await afterPromotionEnded(promotion.ended, session.user.id);
      } else {
        user = await prisma.user.update({ where: { id }, data, select: userSelect });
      }
      // Dual-write the canonical twin of the list just saved (#1818).
      if (data.skills !== undefined) {
        await syncUserSkills(user.id, user.orgId, Array.isArray(user.skills) ? (user.skills as string[]) : []);
      }

      // A cutoff on its own revokes nothing while a remembered browser can
      // still mint a fresh session on its next visit (docs/remember-me.md), so
      // the two always travel together. Deactivation only: the role change
      // above stamps a cutoff merely to re-issue the token's claims, and must
      // not cost that person their remembered laptop (the rotation path in
      // src/lib/trustedDevice.ts spells out that distinction).
      if (data.isActive === false) {
        await revokeAllTrustedDevices(id);
      }

      // Activation state is the security-relevant part of this endpoint — it is
      // what lets someone in or keeps them out — so it gets its own audit row
      // at warning level (#878). Skills/capacity/source edits are routine.
      if (typeof data.isActive === 'boolean') {
        await logActivity({
          action: data.isActive ? 'user.activated' : 'user.deactivated',
          level: 'warning',
          actorId: session.user.id,
          actorEmail: session.user.email ?? null,
          targetType: 'user',
          targetId: id,
          request,
        });
      }

      // A role change alters what the account can reach — same audit weight as
      // switching it on or off (#1243).
      if (data.role) {
        await logActivity({
          action: 'user.role_changed',
          level: 'warning',
          actorId: session.user.id,
          actorEmail: session.user.email ?? null,
          targetType: 'user',
          targetId: id,
          detail:
            `role ${previousRole} → ${data.role}` +
            (promotionChoice ? ` · open relations ${promotionChoice} (${promotion.changed.length})` : ''),
          request,
        });
      }

      // Tell the person what just happened to them (#1252): the conversion
      // signed them out of every device mid-whatever-they-were-doing. The
      // in-app notice waits for them after the forced re-login; the email is
      // sent unconditionally (an account-level notice like a password reset,
      // not an opt-out-able digest). Both fire-and-forget — the conversion
      // already happened, a notification failure must not report it as failed.
      if (data.role && convertedUser) {
        const newRole = data.role;
        await notify(
          id,
          newRole === 'MENTOR' ? 'role_changed.toMentor' : 'role_changed.toMentee',
          {},
          roleHome(newRole)
        );
        // Not to a sentinel address: a mentor-entered candidate has a generated
        // @import.local stand-in that only bounces off the relay.
        if (!isUnusableEmail(convertedUser.email)) {
          sendRoleChangeEmail({
            userId: id,
            fullName: convertedUser.fullName,
            newRole,
            locale: convertedUser.preferredLanguage,
            orgId: convertedUser.orgId,
          }).catch((e) => logger.error('sendRoleChangeEmail failed', { error: e }));
        }
      }

      return NextResponse.json({ user });
    });
  } catch (error) {
    logger.error('Update user error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
