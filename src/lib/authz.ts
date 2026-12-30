// The permission layer's server half (#1569, story #1565). The rule — the
// catalogue, the tier table and every allow/deny — is pure in
// src/lib/authzRule.ts; this file only gathers the facts it needs: who is
// signed in (read LIVE, see below), whether they are a super admin of the
// subject's world, and a PROGRAM_ADMIN's scope grants.
//
// `requirePermission()` is the route guard. It is deliberately NOT named
// `requireCapability()`: that name belongs to the per-vertical product gate in
// src/lib/capabilityGate.ts ("is this module part of the tenant's product?"),
// which keeps working unchanged. A handler may need both — they answer
// different questions.
//
// LIVE, not from the JWT. The session token carries `adminLevel` for the UI,
// but a token lives 12h, and narrowing an admin to OBSERVER at 09:00 must
// bite on the next request — the same reasoning, and the same one indexed
// point lookup, as `isSuperAdmin` (src/lib/superAdmin.ts) and the
// `sessionsValidFrom` check in src/lib/auth.ts.
//
// SERVER-ONLY: it reads the session and Prisma. The UI learns what it may do
// from an API response, never by importing this.

import 'server-only';
import { NextResponse } from 'next/server';
import { getServerSession, type Session } from 'next-auth';
import type { Prisma } from '@prisma/client';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { superAdminWorld } from '@/lib/superAdmin';
import { superAdminReaches } from '@/lib/superAdminWorld';
import { worldOfOrg } from '@/lib/userWorld';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { effectiveSalesDispatcher } from '@/lib/salesDispatcher';
import {
  adminTierFor,
  decide,
  dispatcherCovers,
  isPermission,
  isReadPermission,
  isPlatformPermission,
  type Actor,
  type Decision,
  type DenialReason,
  type Permission,
  type ScopeGrant,
  type Subject,
} from '@/lib/authzRule';

export type { Actor, Permission, ScopeGrant, Subject } from '@/lib/authzRule';
export { PERMISSIONS, TIER_PERMISSIONS, ADMIN_TIERS } from '@/lib/authzRule';

/** The actor's AdminScopeGrant rows in its own org. Only a PROGRAM_ADMIN reads them. */
export async function scopeGrantsFor(actor: Pick<Actor, 'id' | 'orgId'>): Promise<ScopeGrant[]> {
  if (!actor.orgId) return [];
  return prisma.adminScopeGrant.findMany({
    where: { userId: actor.id, orgId: actor.orgId },
    select: { orgId: true, cohortId: true, companyId: true },
  });
}

/**
 * The actor behind a session, from the live user row: role, tier, org and
 * company as they are NOW. Null for no session, a deleted account or an
 * inactive one. Under impersonation the session IS the impersonated user, so
 * the actor is too — it can never hold more than that person does.
 */
export async function actorFromSession(session: Session | null | undefined): Promise<Actor | null> {
  const id = session?.user?.id;
  if (!id) return null;
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, role: true, adminLevel: true, orgId: true, companyId: true, isActive: true, salesDispatcher: true },
  });
  if (!user || !user.isActive) return null;
  return {
    id: user.id,
    role: user.role,
    adminLevel: adminTierFor(user.role, user.adminLevel),
    orgId: user.orgId,
    companyId: user.companyId,
    impersonatorId: session?.user?.impersonatorId ?? null,
    // Only a MENTOR on a sales vertical can be one (#3656); the capability read
    // is skipped for everybody whose flag is off.
    salesDispatcher:
      user.salesDispatcher && user.role === 'MENTOR'
        ? effectiveSalesDispatcher({ ...user, capabilities: await shellCapabilities(user.orgId) })
        : false,
  };
}

/**
 * A subject that is looked up only when the answer depends on it: for a
 * PROGRAM_ADMIN. Every other tier is judged without one, exactly as if the
 * route had passed none — no extra query, no changed answer.
 */
export type SubjectLookup = () => Promise<Subject>;

/**
 * The programme of one relation, as a lazy subject (#1577) — for a route that
 * asks its permission before (or without) loading the relation's cohort. No
 * org: the route's own tenant filter answers for that, with its 404. A relation
 * that does not exist names nothing and is refused as `unscoped_subject`.
 */
export function programOfRelation(where: string | Prisma.MentorshipRelationWhereInput): SubjectLookup {
  return async () =>
    (await prisma.mentorshipRelation.findFirst({
      where: typeof where === 'string' ? { id: where } : where,
      select: { cohortId: true, companyId: true },
    })) ?? {};
}

/** The programme of the relation a JSON body names (`relationId`) — read from a clone, so the handler still gets its body. */
export function programOfBody(request: Request): SubjectLookup {
  return async () => {
    const body = (await request.clone().json().catch(() => null)) as { relationId?: unknown } | null;
    return typeof body?.relationId === 'string' ? programOfRelation(body.relationId)() : {};
  };
}

async function decideFor(
  actor: Actor,
  permission: Permission,
  given: Subject | SubjectLookup | undefined,
  session: Session | null | undefined,
  listing = false,
): Promise<{ decision: Decision; grants?: ScopeGrant[] }> {
  const subject = typeof given === 'function' ? (actor.adminLevel === 'PROGRAM_ADMIN' ? await given() : undefined) : given;
  let platformReach = false;
  if (isPlatformPermission(permission) && session) {
    const world = await superAdminWorld(session);
    platformReach =
      world !== null &&
      (subject?.orgId == null ? true : superAdminReaches(world, await worldOfOrg(subject.orgId)));
  }
  const grants = actor.adminLevel === 'PROGRAM_ADMIN' ? await scopeGrantsFor(actor) : undefined;
  return { decision: decide({ actor, permission, subject, platformReach, grants, listing }), grants };
}

/**
 * May this actor do this to this subject? `session` is needed only to answer
 * a `platform.*` question (the super admin check reads the request host); a
 * call without it is refused every platform permission.
 */
export async function can(
  actor: Actor,
  action: Permission,
  subject?: Subject | SubjectLookup,
  session?: Session | null,
): Promise<boolean> {
  return (await decideFor(actor, action, subject, session)).decision.allow;
}

/**
 * `can()` for a route that has a session and needs only the answer: the live
 * actor behind it, then the rule. False for no session, a deleted account or an
 * inactive one. It writes no denial row; a route that refuses on the permission
 * alone uses `requirePermission()`.
 *
 * `reached: true` is for a row that is not a relation (a person's to-do) and
 * that the caller has ALREADY held to a PROGRAM_ADMIN's grants with
 * `outsideProgram()` (src/lib/programReach.ts): only the tier is asked then.
 */
export async function sessionCan(
  session: Session | null | undefined,
  action: Permission,
  subject?: Subject | SubjectLookup,
  opts: { reached?: boolean } = {},
): Promise<boolean> {
  const actor = await actorFromSession(session);
  return !!actor && (await decideFor(actor, action, subject, session, opts.reached === true)).decision.allow;
}

/** One warning-level `authz.capability_denied` row per refusal. Never throws (logActivity). */
export async function logPermissionDenial(
  actor: Pick<Actor, 'id' | 'role' | 'adminLevel' | 'orgId'> & { email?: string | null },
  permission: string,
  route: string,
  reason: DenialReason,
): Promise<void> {
  await logActivity({
    action: 'authz.capability_denied',
    level: 'warning',
    actorId: actor.id,
    actorEmail: actor.email ?? null,
    targetType: 'route',
    targetId: route,
    detail: `${permission} denied (${reason}) for ${actor.role}/${actor.adminLevel ?? 'no tier'}`,
    orgId: actor.orgId,
  });
}

function routeOf(request?: Request | null): string {
  if (!request) return 'unknown';
  try {
    return new URL(request.url).pathname;
  } catch {
    return 'unknown';
  }
}

/** The rule's answer for one actor and permission; a refusal is audited and comes back as the 403 to send. */
async function judge(
  actor: Actor,
  session: Session,
  action: Permission,
  opts: { subject?: Subject | SubjectLookup; request?: Request | null; listing?: boolean },
): Promise<{ grants?: ScopeGrant[] } | { error: NextResponse }> {
  // A misspelt name in a caller is a deny, not a crash — and the row says so.
  const { decision, grants } = isPermission(action)
    ? await decideFor(actor, action, opts.subject, session, opts.listing === true)
    : { decision: { allow: false, reason: 'unknown_permission' } as Decision, grants: undefined };
  if (!decision.allow) {
    await logPermissionDenial(
      { ...actor, email: session.user?.email ?? null },
      String(action),
      routeOf(opts.request),
      decision.reason,
    );
    return {
      error: NextResponse.json(
        { code: 'permission_denied' as const, permission: action, error: 'Forbidden' },
        { status: 403 },
      ),
    };
  }
  return { grants };
}

/**
 * The route guard. 401 without a session (or for a deleted/inactive account),
 * 403 `permission_denied` on a refusal — after writing the denial row — and the
 * resolved actor otherwise. Pass the request so the denial names its route.
 *
 * `listing: true` is for a list endpoint with no single subject: a
 * PROGRAM_ADMIN with grants passes and gets `grants` back — the handler must
 * narrow its rows to them (every other tier gets `grants` undefined and reads
 * its whole org).
 *
 *     const gate = await requirePermission('audit.read', { request });
 *     if ('error' in gate) return gate.error;
 *     const { actor } = gate;
 */
export async function requirePermission(
  action: Permission,
  opts: { subject?: Subject | SubjectLookup; request?: Request | null; listing?: boolean } = {},
): Promise<{ actor: Actor; session: Session; grants?: ScopeGrant[] } | { error: NextResponse }> {
  const session = await getServerSession(authOptions);
  const actor = await actorFromSession(session);
  if (!session || !actor) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  const judged = await judge(actor, session, action, opts);
  if ('error' in judged) return judged;
  return { actor, session, grants: judged.grants };
}

/** A non-admin role a mixed route also admits (`Role` minus ADMIN). */
export type NonAdminRole = 'MENTOR' | 'MENTEE' | 'COMPANY' | 'SOURCE';

/**
 * The guard for a route that serves admins AND some other roles (#1571) —
 * `role !== 'ADMIN' && role !== 'MENTOR'` written once. An ADMIN is judged by
 * the permission rule exactly as requirePermission() judges it (so an
 * OBSERVER asking for a write is refused and audited); an account whose role
 * is in `roles` passes on its role, and the handler still narrows what it may
 * touch, as before. Anyone else: 403 `permission_denied`, audited. 401 without
 * a session (or for a deleted/inactive account).
 *
 * `admin` in the answer tells the handler which branch it is on — use it, not
 * `session.user.role`, for "admins see the whole org". `listing: true` works
 * as in requirePermission(): a PROGRAM_ADMIN's `grants` come back and the
 * handler narrows its rows to them (#1577).
 */
export async function requireRoleOrPermission(
  roles: readonly NonAdminRole[],
  action: Permission,
  opts: {
    subject?: Subject | SubjectLookup;
    request?: Request | null;
    listing?: boolean;
    /**
     * A session the caller already resolved instead of the request's cookie —
     * the chat interaction dispatcher (#1949) calls shared services as the
     * person it verified. The actor is still read LIVE from the database.
     */
    session?: Session | null;
  } = {},
): Promise<{ actor: Actor; session: Session; admin: boolean; grants?: ScopeGrant[] } | { error: NextResponse }> {
  const session = opts.session ?? (await getServerSession(authOptions));
  const actor = await actorFromSession(session);
  if (!session || !actor) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  if (actor.role !== 'ADMIN' && (roles as readonly string[]).includes(actor.role)) {
    return { actor, session, admin: false };
  }
  const judged = await judge(actor, session, action, opts);
  if ('error' in judged) return judged;
  return { actor, session, admin: true, grants: judged.grants };
}

/**
 * The sales dispatcher's owner powers on ONE record (#3656): `dispatcherCovers()`
 * in src/lib/authzRule.ts. Routes ask it next to their OWNER check, never in
 * place of an admin check. `permission` only says read or write.
 */
export function dispatcherMay(actor: Actor | null | undefined, permission: Permission, orgId: string | null | undefined): boolean {
  return dispatcherCovers(actor, orgId, !isReadPermission(permission));
}
