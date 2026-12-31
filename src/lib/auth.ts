import { cache } from 'react';
import { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { timingSafeEqual } from 'crypto';
import { NO_LOGIN_PASSWORDS, SIGNS_IN_ELSEWHERE_PASSWORD } from '@/lib/menteeAccount';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { rateLimit, clearRateLimit } from '@/lib/rateLimit';
import { verifyTotpStep } from '@/lib/totp';
import { consumeRecoveryCode, looksLikeRecoveryCode, recoveryCodeStatus } from '@/lib/recoveryCodes';
import { notifyEvent } from '@/lib/notifications/router';
import { rememberSignInLanguage } from '@/lib/signInLanguage';
import { observeSignInDevice } from '@/lib/securityNotices';
import { headerSource, clientIp } from '@/lib/clientIp';
import { guardProviders } from '@/lib/authGuard';
import { getActiveLockout, recordFailedAttempt, clearLockoutByEmail } from '@/lib/accountLockout';
import { IMPERSONATION_SESSION_MAX_MS } from '@/lib/impersonationHistory';
import { AUTH_SSO_REQUIRED, authWrongWorld } from '@/lib/authErrors';
import { isPasswordLoginBlocked } from '@/lib/ssoEnforcement';
import { resolveRedirectTarget } from '@/lib/servedHosts';
import { verifiedTenantHosts } from '@/lib/hostOrg';
import { headers as requestHeaders } from 'next/headers';
import { worldForHeaderBag, worldForHeaders, type World } from '@/lib/hostWorld';
import { findUsersByEmail, findUsersInWorld, worldOfOrg } from '@/lib/userWorld';
import { toVerticalKey } from '@/lib/verticals';
import { spendGrant } from '@/lib/grantSpend';
import { findLoginLink, spendLoginLink } from '@/lib/magicLink';
import { isLoginLinkLive } from '@/lib/magicLinkToken';
import { hashGrant } from '@/lib/chat/teamsSso';
import { EMBED_SESSION_MAX_AGE_S } from '@/lib/embedSession';

// Exactly the columns the sign-in path needs — nothing else.
//
// This used to be an unqualified `findUnique({ where: { email } })`, which
// hydrates all ~60 columns of User, including its four `Json` ones (skills,
// languages, skillLevels, notificationPrefs). Prisma JSON.parse()s a Json
// column on read, so ONE row holding an invalid value ('' instead of '[]')
// made the read throw "Unexpected end of JSON input" *before* the password was
// even compared — locking that account out of the product completely, with the
// raw parser message shown on the sign-in form (#1150).
//
// Authentication must not depend on columns it does not use: keep this list
// minimal, and never add a `Json` field to it.
const AUTH_USER_SELECT = {
  id: true,
  email: true,
  password: true,
  role: true,
  fullName: true,
  emailVerified: true,
  isActive: true,
  pendingApproval: true,
  companyId: true,
  orgId: true,
  // The admin tier (#1567): carried on the session for the UI. Authorization
  // reads it live (src/lib/authz.ts), never from the token.
  adminLevel: true,
  // Break-glass exemption from the tenant's enforced SSO (#1950). A Boolean,
  // never a Json column — see the warning above.
  ssoExempt: true,
  twoFactorEnabled: true,
  twoFactorSecret: true,
  lastTotpStep: true,
} as const;

type AuthAccount = {
  id: string;
  orgId: string | null;
  password: string;
  ssoExempt: boolean;
};

/**
 * Which of the address's accounts is signing in. Normally there is exactly one
 * in this world; two means two organizations of the same product hold the
 * address, and the password is what tells them apart. A tenant that enforces
 * SSO never has its hash compared (#1950), exactly as in the single-account
 * path, so it can neither win nor be probed here.
 */
async function pickAccount<T extends AuthAccount>(pool: T[], password: string): Promise<T | null> {
  if (pool.length <= 1) return pool[0] ?? null;
  for (const candidate of pool) {
    if (await isPasswordLoginBlocked(candidate)) continue;
    if (await bcrypt.compare(password, candidate.password)) return candidate;
  }
  return pool[0];
}

/**
 * A grant-based sign-in (impersonation, SSO, remember-me) mints a session for a
 * user chosen by the grant, not by the host — so the host has to be checked
 * against the account instead. The same rule password sign-in applies: the URL
 * you sign in on decides which application you are in, and an account of the
 * other product is refused with a pointer to its own door (docs/worlds.md).
 */
async function assertAccountMatchesHost(user: { orgId: string | null }, req: unknown): Promise<void> {
  const host = worldForHeaderBag((req as { headers?: Record<string, string | string[] | undefined> } | undefined)?.headers);
  const account = await worldOfOrg(user.orgId);
  if (host !== account) throw new Error(authWrongWorld(account));
}

/**
 * Is this account's tenant archived (#1582, docs/tenant-lifecycle.md)? Read
 * fresh on every sign-in door — never from a cache — and answered with the
 * door's ordinary generic failure, so a refusal says nothing about the
 * tenant's state that a wrong password would not.
 */
async function tenantArchived(orgId: string | null): Promise<boolean> {
  if (!orgId) return false;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { archivedAt: true } });
  return Boolean(org?.archivedAt);
}

/**
 * The world of the request being served, or null when there is no request to
 * read (a cron, a script, a unit test). Read from the proxy's forwarded host —
 * cosmetic-and-refusing only, see hostWorld.ts.
 */
async function requestWorld(): Promise<World | null> {
  try {
    const h = await requestHeaders();
    return worldForHeaders((name) => h.get(name));
  } catch {
    return null;
  }
}

/**
 * The recovery-code door's OWN allowance (#1542): five failures per hour.
 *
 * Not the TOTP numbers, and not a share of them. A failed recovery attempt is
 * charged to the TOTP bucket as well, which is what keeps the second door from
 * being a way around the 5-per-15-minute limit; this bucket is the other half —
 * a longer window, so guessing paced to stay under the TOTP limit still hits a
 * wall. Five is generous for someone reading codes off paper and far below what
 * a ~38-bit code needs to stay out of reach.
 */
const RECOVERY_FAIL_LIMIT = { limit: 5, windowMs: 60 * 60 * 1000 } as const;

/**
 * The second factor, shared by every door that has proven a FIRST factor and
 * must still ask for the authenticator: the password (below) and a sign-in
 * link (#1959, the `magic` provider). Once an account has 2FA enrolled, no
 * door may mint a session without a live TOTP code or a recovery code — a
 * passwordless door that skipped this would be a downgrade attack on the
 * enrolment. One function, so a new door cannot forget a rule: the
 * `2FA_REQUIRED` handshake, the durable lockouts (#1541), the two buckets of
 * the recovery door (#1542) and the replay floor (#865). Throws exactly what
 * the password door always threw; returns once a code is accepted and spent.
 */
export async function requireSecondFactor(
  user: { id: string; email: string; orgId: string | null; twoFactorSecret: string; lastTotpStep: number | null },
  submitted: string | undefined,
  ctx: { email: string; ip: string; origin: ReturnType<typeof headerSource> },
): Promise<void> {
  const { email, ip, origin } = ctx;
  const code = (submitted || '').trim();
  if (!code) throw new Error('2FA_REQUIRED');

  // The TOTP stage has its own durable gate, deliberately placed AFTER
  // the 2FA_REQUIRED throw above: a locked code bucket must still let
  // the sign-in form learn that a code is wanted, or the field never
  // renders and the user cannot see why they are stuck. Only an
  // actually-submitted code is refused here.
  const totpLocked = await getActiveLockout(email, 'totp');
  if (totpLocked) {
    await logActivity({
      action: 'auth.login_locked',
      level: 'warning',
      actorEmail: user.email,
      actorId: user.id,
      detail: `totp locked until ${totpLocked.lockedUntil.toISOString()}`,
      request: origin,
    });
    throw new Error('Too many attempts. Please try again later.');
  }

  // Its own bucket, separate from the password one: a legitimate user
  // fumbling their code shouldn't consume the password allowance, and
  // an attacker past the password shouldn't get a fresh one.
  const totpKey = `totp-fail:${email}`;
  const recoveryKey = `2fa-recovery-fail:${email}`;
  const step = verifyTotpStep(user.twoFactorSecret, code);
  // A cheap early answer from the row the caller read; the conditional claim
  // below is what actually makes a code single-use (#3770).
  let replayed = step !== null && user.lastTotpStep !== null && step <= user.lastTotpStep;

  // Spend the step BEFORE judging the code: one conditional UPDATE that only a
  // step above the stored floor can win. Two requests carrying the same code
  // both read the old floor; only one of them moves it, and the other is a
  // replay — the same one-writer rule the recovery codes use (#1542). A
  // recovery submission never gets here (step === null), so it still leaves
  // the floor alone.
  if (step !== null && !replayed) {
    const claimed = await prisma.user.updateMany({
      where: { id: user.id, OR: [{ lastTotpStep: null }, { lastTotpStep: { lt: step } }] },
      data: { lastTotpStep: step },
    });
    if (claimed.count === 0) replayed = true;
  }

  // The second door (#1542): a submission that is not a live TOTP code
  // may still be a recovery code, for the person whose authenticator is
  // gone. Only a submission SHAPED like one is tried — a 6-digit TOTP
  // code can never normalise to eight alphabet characters — so a
  // fumbled authenticator code is not charged to the recovery bucket,
  // and a replayed TOTP code stays a replayed TOTP code.
  const recoveryAttempt = step === null && !replayed && looksLikeRecoveryCode(code);
  let recovered = false;

  if (recoveryAttempt) {
    // A SECOND bucket on top of the TOTP one, not instead of it.
    //   - Sharing the TOTP bucket is what makes the recovery path
    //     unable to brute-force AROUND the 5-per-15-minute limit: every
    //     failure below is recorded there too.
    //   - Having its own is what stops it INHERITING that allowance. A
    //     recovery code is a second door to the account, and its window
    //     is deliberately four times longer, so someone spreading
    //     guesses out to stay under the TOTP limit still runs out here.
    const recoveryLocked = await getActiveLockout(email, 'recovery');
    if (recoveryLocked) {
      await logActivity({
        action: 'auth.login_locked',
        level: 'warning',
        actorEmail: user.email,
        actorId: user.id,
        detail: `recovery locked until ${recoveryLocked.lockedUntil.toISOString()}`,
        request: origin,
      });
      throw new Error('Too many attempts. Please try again later.');
    }
    if (!rateLimit(recoveryKey, RECOVERY_FAIL_LIMIT).ok) {
      throw new Error('Too many attempts. Please try again later.');
    }
    recovered = await consumeRecoveryCode(user.id, code);
  }

  if (!recovered && (step === null || replayed)) {
    const within = rateLimit(totpKey, { limit: 5, windowMs: 15 * 60 * 1000 });
    const locked = await recordFailedAttempt({
      email,
      userId: user.id,
      orgId: user.orgId,
      reason: 'totp',
      limit: 5,
      ip,
    });
    // A wrong recovery code burns an attempt in BOTH buckets: the
    // shared TOTP one above (no bypass) and its own, longer one here.
    const recoveryLocked = recoveryAttempt
      ? await recordFailedAttempt({
          email,
          userId: user.id,
          orgId: user.orgId,
          reason: 'recovery',
          limit: RECOVERY_FAIL_LIMIT.limit,
          windowMs: RECOVERY_FAIL_LIMIT.windowMs,
          ip,
        })
      : null;
    await logActivity({
      action: recoveryAttempt ? 'auth.recovery_failed' : 'auth.totp_failed',
      level: 'warning',
      actorEmail: user.email,
      actorId: user.id,
      detail: recoveryAttempt
        ? 'unknown or spent recovery code'
        : replayed
          ? 'code already used'
          : 'invalid code',
      request: origin,
    });
    // Same message either way — which of the two it was is the
    // attacker's business to guess, not ours to confirm. That includes
    // not saying whether the submission was read as a recovery code:
    // the form asks for one thing and refuses one thing.
    throw new Error(
      within.ok && !locked && !recoveryLocked
        ? 'Invalid authenticator code'
        : 'Too many attempts. Please try again later.'
    );
  }

  if (recovered) {
    // A recovery sign-in is a security event, not a routine one: it is
    // exactly what an attacker holding a printed code would do. So it
    // is audited at `warning` and the account holder is told, whatever
    // their notification preferences say (the event sits in an
    // essential e-mail group). `lastTotpStep` is deliberately left
    // alone — no TOTP step was consumed, and writing one would move the
    // replay floor the authenticator still relies on.
    const { remaining } = await recoveryCodeStatus(user.id);
    await logActivity({
      action: '2fa.recovery_used',
      level: 'warning',
      actorEmail: user.email,
      actorId: user.id,
      detail: `${remaining} recovery code(s) left`,
      request: origin,
    });
    await notifyEvent(user.id, 'security.recoveryCodeUsed', { remaining: String(remaining) });
    clearRateLimit(recoveryKey);
    clearRateLimit(totpKey);
  } else {
    // A live, unreplayed TOTP code — the ordinary path. Its step was
    // already burned by the conditional claim above, so the same code
    // cannot be used again inside the ±1-step acceptance window.
    clearRateLimit(totpKey);
  }
}

/**
 * Redeem a Teams tab grant (#1954, docs/teams-tab-sso.md) — the sign-in door
 * for the embed session. Not a NextAuth provider on purpose: NextAuth's
 * credentials callback needs its own CSRF cookie, which is `SameSite=Lax` and
 * so never reaches a cross-site Teams iframe. The caller (POST
 * /api/integrations/chat/teams/session) hands what this returns to the jwt
 * callback, so a session's claims are still decided in ONE place.
 *
 * The same refusals as every other door, in the magic link's order: inactive /
 * unverified / pending, enforced SSO, an archived tenant, the world of the host,
 * and an enrolled second factor BEFORE the grant is spent (the first redemption
 * of a 2FA account answers `2FA_REQUIRED` and leaves it unspent). The grant is
 * spent last, by one conditional UPDATE. Nothing here logs the grant.
 */
export async function redeemChatLoginGrant(
  raw: string,
  totp: string | undefined,
  req: { headers: Record<string, string>; host: string; nonce: string | null },
) {
  const grant = await prisma.chatLoginGrant.findUnique({ where: { tokenHash: hashGrant(raw) } });
  if (!grant || grant.used || grant.expiresAt <= new Date() || grant.host !== req.host) throw new Error('Invalid or expired grant');
  // Login CSRF: only the browser that /sso gave the nonce to may spend the grant.
  if (!req.nonce || grant.nonceHash.length !== 64 || !timingSafeEqual(Buffer.from(hashGrant(req.nonce)), Buffer.from(grant.nonceHash))) {
    throw new Error('Invalid or expired grant');
  }
  // The identity it was minted from must still be confirmed, in an enabled workspace.
  const identity = await prisma.chatIdentity.findUnique({
    where: { id: grant.identityId },
    select: { userId: true, verifiedAt: true, workspace: { select: { enabled: true } } },
  });
  if (!identity?.verifiedAt || !identity.workspace.enabled || identity.userId !== grant.userId) throw new Error('Invalid or expired grant');

  const user = await prisma.user.findUnique({ where: { id: grant.userId }, select: AUTH_USER_SELECT });
  if (!user) throw new Error('Invalid or expired grant');
  if (!user.isActive) {
    if (!user.emailVerified) throw new Error('EMAIL_NOT_VERIFIED');
    if (user.pendingApproval) throw new Error('ACCOUNT_PENDING_APPROVAL');
    throw new Error('This account has been deactivated. Please contact an administrator.');
  }
  if (await isPasswordLoginBlocked(user)) throw new Error(AUTH_SSO_REQUIRED);
  if (await tenantArchived(user.orgId)) throw new Error('Invalid or expired grant');
  await assertAccountMatchesHost(user, req);

  const origin = headerSource(req.headers);
  if (user.twoFactorEnabled && user.twoFactorSecret) {
    await requireSecondFactor(
      { id: user.id, email: user.email, orgId: user.orgId, twoFactorSecret: user.twoFactorSecret, lastTotpStep: user.lastTotpStep },
      totp,
      { email: user.email.toLowerCase(), ip: clientIp(origin), origin },
    );
  }

  const spent = await spendGrant((where) => prisma.chatLoginGrant.updateMany({ where, data: { used: true } }), grant.id);
  if (!spent) throw new Error('Invalid or expired grant');

  await logActivity({ action: 'auth.teams_sso_used', actorId: user.id, actorEmail: user.email, request: origin });
  return {
    id: user.id,
    email: user.email,
    name: user.fullName,
    role: user.role,
    emailVerified: user.emailVerified,
    companyId: user.companyId,
    orgId: user.orgId,
    adminLevel: user.adminLevel,
  };
}

// What decides whether a presented session is still good, read live from the
// account's row by the `jwt` callback below. next-auth does not memoize
// getServerSession(), and one page render calls it from the layout, the shell,
// every gate and the page itself, so the same row (and its organization) was read
// seven or eight times to build one response. React's cache() makes that one read
// per RENDER: it is scoped to the request, never shared between two, and a
// pass-through in a route handler. A revocation therefore still ends the session
// on the next request, exactly as before.
const sessionAccount = cache((userId: string) =>
  prisma.user.findUnique({
    where: { id: userId },
    select: { sessionsValidFrom: true, org: { select: { vertical: true, archivedAt: true } } },
  }),
);

export const authOptions: NextAuthOptions = {
  session: {
    strategy: 'jwt',
    // Auth hardening: cap the session lifetime so a stolen/idle token can't live
    // forever. The token is silently refreshed (at most hourly) while in use, so
    // active users aren't logged out; an untouched session expires after 12h.
    maxAge: 12 * 60 * 60,
    updateAge: 60 * 60,
  },
  pages: {
    signIn: '/auth/signin',
  },
  providers: guardProviders([
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
        totp: { label: 'Authenticator code', type: 'text' },
      },
      async authorize(credentials, req) {
        // NextAuth hands us a plain header bag, not a WHATWG Request; headerSource
        // adapts it so the audit rows carry the origin IP/user-agent (#881).
        const origin = headerSource(req?.headers as Record<string, string> | undefined);
        if (!credentials?.email || !credentials?.password) {
          throw new Error('Email and password are required');
        }

        // Normalize (trim + lowercase) to match how emails are stored at
        // registration, so sign-in never misses on a casing/whitespace diff.
        const email = credentials.email.trim().toLowerCase();
        const failKey = `login-fail:${email}`;
        const ip = clientIp(origin);

        // Durable lockout gate (#1541), consulted BEFORE the bcrypt compare:
        // cost-12 hashing is the expensive half of a brute-force attempt, and
        // an already-locked address must not be allowed to buy one. Unlike the
        // in-process Map behind `rateLimit`, this survives a redeploy — and an
        // admin can see it and clear it.
        const lockedBefore = await getActiveLockout(email, 'password');
        if (lockedBefore) {
          await logActivity({
            action: 'auth.login_locked',
            level: 'warning',
            actorEmail: credentials.email,
            actorId: lockedBefore.userId,
            detail: `locked until ${lockedBefore.lockedUntil.toISOString()}`,
            request: origin,
          });
          throw new Error('Too many attempts. Please try again later.');
        }

        // The URL decides the product (docs/worlds.md): the same address can be
        // an account in the internship world AND in the marketing world, and
        // the host this form was served from picks which one is signing in.
        const world = worldForHeaderBag(req?.headers as Record<string, string | string[] | undefined> | undefined);
        const inWorld = await findUsersInWorld(email, world, AUTH_USER_SELECT);
        // No account here: the person may still have one on the other site. It
        // takes part in the password check below (so a wrong password is
        // charged and locked out exactly as before) but can never sign in —
        // a right password answers "wrong door", not a session.
        const pool = inWorld.length ? inWorld : await findUsersByEmail(email, AUTH_USER_SELECT);
        const candidate = await pickAccount(pool, credentials.password);
        const blocked = candidate ? await isPasswordLoginBlocked(candidate) : false;

        // Enforced SSO (#1950), checked BEFORE the bcrypt compare and before
        // any other account state. Two reasons for that placement: the promise
        // we make to a customer's security team is "password sign-in is off for
        // our tenant", not "password sign-in usually fails" — so no password is
        // ever compared against an enforced tenant's hash — and a cost-12
        // compare is not spent on a login that could never succeed.
        //
        // The trade is that this confirms an address belongs to an SSO-enforced
        // organization, which the generic error below deliberately avoids for
        // everyone else. Narrow, deliberate, and written down in
        // docs/security-exceptions.md; the alternative is telling a user with a
        // perfectly correct password that it is wrong.
        //
        // Only for an account of THIS world. An enforced tenant of the other
        // world is none of this page's business: naming its SSO would describe
        // the other product, and the /auth/sso link it offers is refused on
        // this host anyway. It is answered like an unknown address instead:
        // its hash is still never compared, and the failure is recorded with no
        // user or org, so nothing lands on that tenant's account.
        if (candidate && blocked && inWorld.length > 0) {
          await logActivity({
            action: 'auth.login_sso_required',
            level: 'warning',
            actorEmail: candidate.email,
            actorId: candidate.id,
            detail: 'password sign-in refused: the organization enforces SSO',
            request: origin,
          });
          throw new Error(AUTH_SSO_REQUIRED);
        }

        const user = blocked ? null : candidate;
        const isPasswordValid = user
          ? await bcrypt.compare(credentials.password, user.password)
          : false;

        // Generic error for both unknown email and wrong password so the
        // endpoint can't be used to discover which emails are registered.
        // Only FAILED attempts count toward the brute-force limit.
        if (!user || !isPasswordValid) {
          const within = rateLimit(failKey, { limit: 10, windowMs: 15 * 60 * 1000 });
          // Same policy, written down durably (#1541).
          const locked = await recordFailedAttempt({
            email,
            userId: user?.id ?? null,
            orgId: user?.orgId ?? null,
            reason: 'password',
            limit: 10,
            ip,
          });
          await logActivity({
            action: 'auth.login_failed',
            level: 'warning',
            actorEmail: credentials.email,
            actorId: user?.id ?? null,
            request: origin,
          });
          throw new Error(
            within.ok && !locked ? 'Invalid email or password' : 'Too many attempts. Please try again later.'
          );
        }

        // Right address, right password, wrong product: say which door is theirs.
        // Placed after the credential check on purpose — this confirms an
        // account exists, which only the holder of its password may learn.
        if (inWorld.length === 0) {
          throw new Error(authWrongWorld(await worldOfOrg(user.orgId)));
        }

        // An archived tenant (#1582): the same words as a wrong password, so the
        // form cannot be used to learn that a tenant was closed.
        if (await tenantArchived(user.orgId)) throw new Error('Invalid email or password');

        // NOTE: the failure counter is NOT cleared here. It used to be, which
        // meant that once the password verified the 6-digit TOTP code below
        // could be guessed without limit — the whole 10^6 space, as fast as the
        // server would answer (#865). It is cleared only after the credential
        // check is *completely* through, at the bottom of this function.

        // Verified-but-inactive is NOT the same as never-activated. Only block
        // inactive accounts: an active-but-unverified user may still sign in
        // (read-only, nagged to verify — enforced by middleware). Among inactive
        // accounts, an unverified one is a never-activated self-registration
        // (its verification link may have expired) — surface EMAIL_NOT_VERIFIED
        // so the sign-in page can offer to resend, instead of the misleading
        // "deactivated". A verified-but-inactive account was deactivated by an
        // admin.
        if (!user.isActive) {
          if (!user.emailVerified) {
            throw new Error('EMAIL_NOT_VERIFIED');
          }
          // Verified but still waiting on a human (only possible while the
          // `selfRegistration` setting is 'manual', or after an admin turned
          // the account off). Say so instead of the dead-end "deactivated".
          if (user.pendingApproval) {
            throw new Error('ACCOUNT_PENDING_APPROVAL');
          }
          throw new Error('This account has been deactivated. Please contact an administrator.');
        }

        // Two-factor: when enabled, a valid TOTP code is required.
        if (user.twoFactorEnabled && user.twoFactorSecret) {
          await requireSecondFactor(
            { id: user.id, email: user.email, orgId: user.orgId, twoFactorSecret: user.twoFactorSecret, lastTotpStep: user.lastTotpStep },
            credentials.totp,
            { email, ip, origin },
          );
        }

        // Fully authenticated — now the failure counter can be reset. Both
        // copies of it: the in-process one and the durable row (#1541).
        clearRateLimit(failKey);
        await clearLockoutByEmail(email);

        // Logged here rather than in events.signIn so the row carries the
        // origin IP; the event callback has no request (#881).
        await logActivity({
          action: 'auth.login',
          actorId: user.id,
          actorEmail: user.email,
          request: origin,
        });
        // A browser this account has not signed in from before earns a
        // security notice (#1717). The row is written here; the mail is not
        // waited for.
        await observeSignInDevice(user.id, origin);

        return {
          id: user.id,
          email: user.email,
          name: user.fullName,
          role: user.role,
          emailVerified: user.emailVerified,
          companyId: user.companyId,
          orgId: user.orgId,
          adminLevel: user.adminLevel,
        };
      },
    }),
    // Impersonation sign-in. The caller's admin rights are checked in the
    // admin-guarded API route that mints the single-use grant; here we only
    // consume that grant, so there's no need to read the session cookie.
    // A START grant becomes the target (carrying impersonatorId); a STOP grant
    // returns to the admin (no impersonatorId).
    //
    // Deliberately NOT subject to enforced SSO (#1950): no password is involved
    // (the admin already holds a session, minted by the IdP in an enforced
    // tenant), the grant is single-use and minted only by an admin-guarded
    // route, the session is capped and every start/stop is audited. Refusing it
    // would take support access away from exactly the tenants whose IdP is
    // having a bad day. The decision is written down in docs/sso-saml.md — a
    // door left open on purpose has to be a door someone can find.
    CredentialsProvider({
      id: 'impersonate',
      name: 'impersonate',
      credentials: { grant: { label: 'grant', type: 'text' } },
      async authorize(credentials, req) {
        const grantToken = credentials?.grant;
        if (!grantToken) throw new Error('grant is required');

        const grant = await prisma.impersonationGrant.findUnique({ where: { token: grantToken } });
        if (!grant || grant.used || grant.expiresAt < new Date()) {
          throw new Error('Invalid or expired grant');
        }
        // Spent by one conditional UPDATE, never check-then-write (#2548).
        const spent = await spendGrant((where) => prisma.impersonationGrant.updateMany({ where, data: { used: true } }), grant.id);
        if (!spent) throw new Error('Invalid or expired grant');

        const user = await prisma.user.findUnique({
          where: { id: grant.targetId },
          select: AUTH_USER_SELECT,
        });
        if (!user) throw new Error('Target user not found');
        if (await tenantArchived(user.orgId)) throw new Error('Invalid or expired grant');
        await assertAccountMatchesHost(user, req);

        const isStart = grant.kind === 'START';
        const admin = isStart
          ? await prisma.user.findUnique({ where: { id: grant.adminId }, select: { fullName: true } })
          : null;

        return {
          id: user.id,
          email: user.email,
          name: user.fullName,
          role: user.role,
          emailVerified: user.emailVerified,
          // Carry the impersonated user's company so the company portal (and any
          // companyId-scoped data) loads correctly while impersonating.
          companyId: user.companyId,
          orgId: user.orgId,
          adminLevel: user.adminLevel,
          impersonatorId: isStart ? grant.adminId : undefined,
          impersonatorName: isStart ? admin?.fullName ?? 'Admin' : undefined,
          // The target org's read_only policy (#1586), fixed at the start.
          impersonationReadOnly: isStart ? grant.readOnly : undefined,
        };
      },
    }),
    // Enterprise SSO sign-in (#545). The SAML assertion is verified in the ACS
    // route, which mints a single-use SsoLoginGrant; here we only consume it and
    // issue the session — mirroring the impersonation grant flow. No password.
    CredentialsProvider({
      id: 'sso',
      name: 'sso',
      credentials: { grant: { label: 'grant', type: 'text' } },
      async authorize(credentials, req) {
        const token = credentials?.grant;
        if (!token) throw new Error('grant is required');

        const grant = await prisma.ssoLoginGrant.findUnique({ where: { token } });
        if (!grant || grant.used || grant.expiresAt < new Date()) {
          throw new Error('Invalid or expired SSO grant');
        }
        // One conditional UPDATE is the spend (#2548), not the read above —
        // see src/lib/grantSpend.ts.
        const spent = await spendGrant((where) => prisma.ssoLoginGrant.updateMany({ where, data: { used: true } }), grant.id);
        if (!spent) throw new Error('Invalid or expired SSO grant');

        const user = await prisma.user.findUnique({
          where: { id: grant.userId },
          select: AUTH_USER_SELECT,
        });
        if (!user) throw new Error('User not found');
        if (!user.isActive) {
          throw new Error('This account has been deactivated. Please contact an administrator.');
        }
        if (await tenantArchived(user.orgId)) throw new Error('Invalid or expired SSO grant');
        await assertAccountMatchesHost(user, req);

        return {
          id: user.id,
          email: user.email,
          name: user.fullName,
          role: user.role,
          emailVerified: user.emailVerified,
          companyId: user.companyId,
          orgId: user.orgId,
          adminLevel: user.adminLevel,
        };
      },
    }),
    // "Remember me" silent re-authentication (#1495). The device's long-lived
    // cookie is verified AND rotated by POST /api/auth/remember/refresh — a
    // provider cannot write the rotated cookie back, since it returns a user
    // rather than a response — which mints the single-use grant consumed here.
    // Same two-step shape as the SSO and impersonation providers, and for the
    // same reason: the session is always issued by the jwt callback below, so
    // there is exactly one place where a token's claims are decided.
    //
    // No password and no TOTP prompt: the rotating device credential IS the
    // proof, and it was issued to a browser that had already passed both. That
    // is the whole point of "remember this device" — and it stays revocable,
    // which a long-lived JWT would not be.
    CredentialsProvider({
      id: 'remember',
      name: 'remember',
      credentials: { grant: { label: 'grant', type: 'text' } },
      async authorize(credentials, req) {
        const token = credentials?.grant;
        if (!token) throw new Error('grant is required');

        const grant = await prisma.sessionRefreshGrant.findUnique({ where: { token } });
        if (!grant || grant.used || grant.expiresAt < new Date()) {
          throw new Error('Invalid or expired grant');
        }
        // Spent by one conditional UPDATE (#2548), like the SSO grant above.
        const spent = await spendGrant((where) => prisma.sessionRefreshGrant.updateMany({ where, data: { used: true } }), grant.id);
        if (!spent) throw new Error('Invalid or expired grant');

        const user = await prisma.user.findUnique({
          where: { id: grant.userId },
          select: AUTH_USER_SELECT,
        });
        if (!user) throw new Error('User not found');
        // Re-checked here even though rotateTrustedDevice() just checked it:
        // the grant is a bearer token with a 60s life, and an account can be
        // deactivated inside it.
        if (!user.isActive) {
          throw new Error('This account has been deactivated. Please contact an administrator.');
        }
        // Enforced SSO (#1950). The refresh route already refuses and drops the
        // cookie; this is the second half of the same rule, for the same reason
        // the isActive check above is repeated — the grant is a bearer token
        // and the tenant can start enforcing inside its 60-second life. A
        // remembered browser is the door that silently re-opens itself, so it
        // is the one door that must be closed in both places.
        if (await isPasswordLoginBlocked(user)) {
          throw new Error(AUTH_SSO_REQUIRED);
        }
        if (await tenantArchived(user.orgId)) throw new Error('Invalid or expired grant');
        await assertAccountMatchesHost(user, req);

        return {
          id: user.id,
          email: user.email,
          name: user.fullName,
          role: user.role,
          emailVerified: user.emailVerified,
          companyId: user.companyId,
          orgId: user.orgId,
          adminLevel: user.adminLevel,
        };
      },
    }),
    // Magic-link sign-in (#1959): "e-mail me a sign-in link". The link is a
    // password-equivalent credential — possession of the mailbox is the first
    // factor — so it is treated exactly like a password that verified, minus the
    // bcrypt compare: the same account-state refusals, the same enforced-SSO
    // refusal (#1950), the same host check, and the SAME second factor.
    //
    // Two rules are load-bearing:
    //   - The link is spent by ONE conditional UPDATE (spendLoginLink), the
    //     same shape as the SSO grant (#2548) — two clicks on one mail cannot
    //     both mint a session.
    //   - An enrolled authenticator is NOT bypassed. The link's first visit
    //     answers `2FA_REQUIRED` without spending it (the page then asks for
    //     the code and sends the link again with it); the link is spent only
    //     once requireSecondFactor() has accepted the code. A wrong code costs
    //     the TOTP bucket, never the link — and the fifteen-minute expiry
    //     bounds how long an unspent link can sit at the 2FA prompt.
    CredentialsProvider({
      id: 'magic',
      name: 'magic',
      credentials: {
        grant: { label: 'grant', type: 'text' },
        totp: { label: 'Authenticator code', type: 'text' },
      },
      async authorize(credentials, req) {
        const raw = credentials?.grant;
        if (!raw) throw new Error('grant is required');
        const origin = headerSource(req?.headers as Record<string, string> | undefined);

        // The read is for the row's fields; the admission is the UPDATE below.
        const link = await findLoginLink(raw);
        if (!link || !isLoginLinkLive(link)) throw new Error('Invalid or expired grant');

        const user = await prisma.user.findUnique({
          where: { id: link.userId },
          select: AUTH_USER_SELECT,
        });
        if (!user) throw new Error('User not found');

        // Re-checked here although the request route refused to mail any of
        // these: the link is a bearer credential with a fifteen-minute life,
        // and an account can be deactivated — or its tenant can start
        // enforcing SSO — inside it. Same messages as the password door, so
        // the completion page can explain each the same way.
        if (!user.isActive) {
          if (!user.emailVerified) throw new Error('EMAIL_NOT_VERIFIED');
          if (user.pendingApproval) throw new Error('ACCOUNT_PENDING_APPROVAL');
          throw new Error('This account has been deactivated. Please contact an administrator.');
        }
        if (await isPasswordLoginBlocked(user)) throw new Error(AUTH_SSO_REQUIRED);
        if (await tenantArchived(user.orgId)) throw new Error('Invalid or expired grant');
        await assertAccountMatchesHost(user, req);

        if (user.twoFactorEnabled && user.twoFactorSecret) {
          await requireSecondFactor(
            { id: user.id, email: user.email, orgId: user.orgId, twoFactorSecret: user.twoFactorSecret, lastTotpStep: user.lastTotpStep },
            credentials?.totp,
            { email: user.email.toLowerCase(), ip: clientIp(origin), origin },
          );
        }

        // Only now — every check above passed — is the link spent. The
        // conditional UPDATE is the gate: a concurrent redemption that got this
        // far too sees `false` here and is refused.
        const spent = await spendLoginLink(link.id);
        if (!spent) throw new Error('Invalid or expired grant');

        // The row never carries the token — not the raw value, not its hash.
        await logActivity({
          action: 'auth.magic_link_used',
          actorId: user.id,
          actorEmail: user.email,
          request: origin,
        });
        // Same new-device notice as the password door (#1717): a link is a
        // credential too, and one read from a stolen mailbox arrives from a
        // browser the account has never used.
        await observeSignInDevice(user.id, origin);

        return {
          id: user.id,
          email: user.email,
          name: user.fullName,
          role: user.role,
          emailVerified: user.emailVerified,
          companyId: user.companyId,
          orgId: user.orgId,
          adminLevel: user.adminLevel,
        };
      },
    }),
  ]),
  callbacks: {
    async jwt({ token, user, trigger, account }) {
      if (user) {
        // The Teams tab's session (#1954): an absolute eight-hour life, no
        // rolling, never a remembered device (src/lib/embedSession.ts).
        if (account?.provider === 'chat') {
          token.embed = true;
          token.embedExpiresAt = Date.now() + EMBED_SESSION_MAX_AGE_S * 1000;
        }
        token.id = user.id;
        token.role = (user as unknown as { role: string }).role;
        token.emailVerified = (user as unknown as { emailVerified: boolean }).emailVerified;
        token.companyId = (user as unknown as { companyId?: string | null }).companyId ?? null;
        // Tenant the user belongs to (multi-tenancy, #543). Null until assigned.
        token.orgId = (user as unknown as { orgId?: string | null }).orgId ?? null;
        // Admin tier (#1567) — presentation only; src/lib/authz.ts reads it live.
        token.adminLevel = (user as unknown as { adminLevel?: string | null }).adminLevel ?? null;
        // Set when starting impersonation, absent on a normal/stop sign-in —
        // so this also clears it when returning to the original account.
        const u = user as unknown as { impersonatorId?: string; impersonatorName?: string; impersonationReadOnly?: boolean };
        token.impersonatorId = u.impersonatorId ?? null;
        token.impersonatorName = u.impersonatorName ?? null;
        // Read by middleware (#1586): every write from this session is refused.
        token.impersonationReadOnly = !!u.impersonatorId && u.impersonationReadOnly === true;
        // Cap impersonation sessions; after this they auto-revert to the admin.
        token.impersonationExpiresAt = u.impersonatorId ? Date.now() + IMPERSONATION_SESSION_MAX_MS : null;
        // Any sign-in (a start, a stop, a fresh login) ends the notice of an
        // earlier expiry (#3876).
        token.impersonationEndedAt = null;
        // Millisecond mint time for "sign out of all devices" — finer than the
        // second-granular JWT `iat`, so a fresh login is never mistaken for a
        // pre-revocation token even within the same second.
        token.authTime = Date.now();
        // Stamp the last real sign-in (not impersonation) for activity reports.
        // Fire-and-forget so it never slows the login round-trip.
        if (!u.impersonatorId) {
          prisma.user
            .update({ where: { id: user.id }, data: { lastLoginAt: new Date() }, select: { id: true } })
            .catch(() => {});
          // Their mails come in the language they read the app in.
          rememberSignInLanguage(user.id).catch(() => {});
          // A record that signs in without ever choosing a password (single
          // sign-on, a social identity) is an account from here on.
          prisma.user
            .updateMany({ where: { id: user.id, password: { in: [...NO_LOGIN_PASSWORDS] } }, data: { password: SIGNS_IN_ELSEWHERE_PASSWORD } })
            .catch(() => {});
        }
      }

      // Auto-expire impersonation: once the cap passes, rewrite the token back
      // to the original admin so elevated access can't linger indefinitely.
      if (token.impersonatorId && token.impersonationExpiresAt && Date.now() > (token.impersonationExpiresAt as number)) {
        const admin = await prisma.user.findUnique({
          where: { id: token.impersonatorId as string },
          select: AUTH_USER_SELECT,
        });
        if (admin) {
          token.id = admin.id;
          token.role = admin.role;
          token.email = admin.email;
          token.name = admin.fullName;
          token.companyId = admin.companyId;
          token.orgId = admin.orgId;
          token.adminLevel = admin.adminLevel;
          token.emailVerified = admin.emailVerified;
        }
        token.impersonatorId = null;
        token.impersonatorName = null;
        token.impersonationExpiresAt = null;
        token.impersonationReadOnly = false;
        // The banner says so (#3876): without it the strip simply vanished
        // mid-session and the admin was suddenly themselves, with no reason given.
        token.impersonationEndedAt = Date.now();
      }
      // On a client-side session update() (e.g. after changing email/profile),
      // re-read the user so the token — and thus the UI that reads the session,
      // like the sidebar — reflects the latest values without a re-login.
      if (trigger === 'update' && token.id) {
        const fresh = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: AUTH_USER_SELECT,
        });
        if (fresh) {
          token.email = fresh.email;
          token.name = fresh.fullName;
          token.role = fresh.role;
          token.emailVerified = fresh.emailVerified;
          token.companyId = fresh.companyId;
          token.orgId = fresh.orgId;
          token.adminLevel = fresh.adminLevel;
        }
      }

      if (token.embed === true && (typeof token.embedExpiresAt !== 'number' || Date.now() > token.embedExpiresAt)) {
        token.invalidated = true;
      }

      // Global sign-out ("all devices"): reject any token minted before the
      // account's sessionsValidFrom cutoff. Runs per request — one indexed point
      // lookup — so a revocation on one device logs the others out on their next
      // request, not just at token refresh. Uses the millisecond `authTime` we
      // stamp at sign-in (above) rather than the second-granular JWT `iat`, so a
      // fresh login is never mistaken for a pre-revocation token. Tokens minted
      // before this field existed (no authTime) are left alone.
      if (token.id && typeof token.authTime === 'number') {
        const acct = await sessionAccount(token.id as string);
        // A deleted account cannot be stamped — there is no row left to hold a
        // cutoff — so the lookup coming back empty is itself the revocation.
        // Without this, hard erasure (POST /api/admin/users/[id]/erase, and the
        // self-service delete) left the erased person holding a working session
        // until their JWT expired on its own.
        if (!acct) {
          token.invalidated = true;
        } else if (acct.sessionsValidFrom && token.authTime < acct.sessionsValidFrom.getTime()) {
          token.invalidated = true;
        }
        // An archived tenant (#1582) ends every live session on its next
        // request — the same lookup, no extra query. Covers every door,
        // including ones that mint a session without an authorize() above.
        if (acct?.org?.archivedAt) token.invalidated = true;

        // A session belongs to ONE world, and only ever works on that world's
        // host (docs/worlds.md): sign in on marketing.… and you are in the
        // marketing product, and that stays true — a session for the other
        // product, presented on this host, is not a session here. Recomputed on
        // every request (never sticky), from the org's CURRENT product, so it
        // heals itself if the host list changes. Fails open when there is no
        // request to read a host from.
        if (acct) {
          const host = await requestWorld();
          token.worldMismatch = host !== null && toVerticalKey(acct.org?.vertical) !== host;
        }
      }
      return token;
    },
    async session({ session, token }) {
      // A token revoked by "sign out of all devices" yields no session, so
      // getServerSession()/useSession() treat the request as unauthenticated.
      if (token?.invalidated || token?.worldMismatch) return null as unknown as typeof session;
      if (token) {
        session.user.id = token.id as string;
        session.user.role = token.role as string;
        session.user.emailVerified = token.emailVerified as boolean;
        session.user.impersonatorId = (token.impersonatorId as string) ?? null;
        session.user.impersonationReadOnly = token.impersonationReadOnly === true;
        session.user.impersonatorName = (token.impersonatorName as string) ?? null;
        // The cap's deadline and an auto-revert's moment (#3876): the banner
        // switches back on time and says why, instead of vanishing.
        session.user.impersonationExpiresAt = typeof token.impersonationExpiresAt === 'number' ? token.impersonationExpiresAt : null;
        session.user.impersonationEndedAt = typeof token.impersonationEndedAt === 'number' ? token.impersonationEndedAt : null;
        session.user.companyId = (token.companyId as string) ?? null;
        session.user.orgId = (token.orgId as string) ?? null;
        session.user.adminLevel = (token.adminLevel as string) ?? null;
        session.user.embed = token.embed === true;
        if (token.email) session.user.email = token.email as string;
        if (token.name) session.user.name = token.name as string;
      }
      return session;
    },
    // Host-coherent redirects (#2488). Every callbackUrl NextAuth hands back to
    // the browser (signOut always, signIn only with redirect:true) is normalised
    // here with baseUrl = origin(NEXTAUTH_URL) — the INTERNSHIP host — and this
    // callback never sees the request, so it cannot know the page was served
    // from the marketing host. The client therefore sends an ABSOLUTE
    // same-origin url (safeRedirect.ts absoluteHere) and this keeps it iff its
    // host is one this deployment serves; everything else falls back to baseUrl,
    // exactly as NextAuth's default did. Byte-identical on the internship host.
    // A tenant's own DNS-verified domain (#1661) is a served host too; it lives
    // in the database, so it is fetched here (cached) and passed in.
    async redirect({ url, baseUrl }) {
      let target: string | null = null;
      try {
        target = url.startsWith('/') ? null : new URL(url).hostname;
      } catch {
        // Not a URL: resolveRedirectTarget falls back to baseUrl for it.
      }
      return resolveRedirectTarget(url, baseUrl, await verifiedTenantHosts(target));
    },
  },
  events: {
    async signIn({ user, account }) {
      // The credentials provider logs its own `auth.login` from authorize(),
      // where the request headers are available and the row can carry an origin
      // IP (#881). Events get no request, so logging here too would only add a
      // duplicate with a blank origin.
      if (account?.provider === 'credentials') return;
      await logActivity({ action: 'auth.login', actorId: user.id, actorEmail: user.email ?? null });
    },
    // No Request is available in this callback, so sign-out rows carry no
    // origin. Left as-is deliberately: a sign-out is not the event an incident
    // review hinges on.
    async signOut({ token }) {
      await logActivity({
        action: 'auth.logout',
        actorId: (token?.id as string) ?? null,
        actorEmail: (token?.email as string) ?? null,
      });
    },
  },
};

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
      role: string;
      emailVerified?: boolean;
      impersonatorId?: string | null;
      impersonatorName?: string | null;
      /** A read-only impersonation (#1586): the banner says so, middleware refuses writes. */
      impersonationReadOnly?: boolean;
      /** Epoch ms when the impersonation cap reverts this session (#3876). */
      impersonationExpiresAt?: number | null;
      /** Epoch ms when the cap reverted this session to the admin (#3876). */
      impersonationEndedAt?: number | null;
      companyId?: string | null;
      orgId?: string | null;
      // User.adminLevel (#1567) for the UI; authorization reads it live.
      adminLevel?: string | null;
      /** A Teams tab session (#1954): eight hours, never a remembered device. */
      embed?: boolean;
    };
  }
}
