// A partner's account: the programme's own invitation and the link made when it
// is accepted (docs/affiliate-module.md, #3117).
//
// A partner exists before its account does (the admin creates it, or a
// migration does). The admin invites the partner's contact address; the invitee
// registers with a password of their own — no password or hash is ever taken
// from another system — and registration links the new account to the partner
// (`linkPartnerAccount`, called inside the registration's transaction).
//
// - Only an ACTIVE partner without an account can be invited, and only to its
//   own contact address: a named invitation is what proves the mailbox.
// - An address that has an account in the partner's organisation already (an
//   admin, a sales rep…) is invited too (#4015): the invitee signs in with that
//   account and accepts (`acceptPartnerInvitation`), which links the partner to
//   it — no second account, no role change. The portal admits by the linked
//   partner record, not by role (affiliatePartnerGate, portalPartner).
// - A new invitation withdraws the partner's open ones, under the partner's row
//   lock, so exactly one link is live — the one in the newest mail. A partner
//   leaving ACTIVE withdraws them too (changePartnerState).
// - The register link is handed back to the admin only when the mail could not
//   be sent; the generic invitation board never resends a partner's invitation.
// - The link is a guarded write (`userId: null`): two registrations racing on
//   one partner cannot both own it, and the loser's account is rolled back.
// - The partner may choose its own code on the registration form (#3961): read
//   through the live invitation only (`partnerOfInvitation`), written in the
//   same guarded update as the link, and only while `partnerCodeLock()` says
//   the code is not fixed yet. A clash is `code_taken` — never the other
//   partner's name.

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { deliverInvitation, invitationRegisterUrl, logInvitationCreated, persistInvitation, type CreateInvitationInput } from '@/lib/inviteCreate';
import { findUsersInWorld, normalizeEmail, worldOfOrg } from '@/lib/userWorld';
import { hostVertical } from '@/lib/hostVertical';
import { isPartnerCode, partnerCodeLock, type CodeAvailability, type CodeLock } from '@/lib/affiliateCodeRule';
import { isUniqueViolation } from '@/lib/prismaErrors';

export type PartnerInviteErrorCode =
  | 'partner_not_found'
  | 'already_linked' // the partner has an account already
  | 'partner_inactive' // suspended or terminated partners are not invited
  | 'no_contact_email'
  | 'email_taken' // the address has an account in this product that cannot become the partner
  | 'account_has_partner' // the address's account is another partner's already (#4015)
  | 'code_invalid' // the chosen code is not a code (affiliateCodeRule.ts)
  | 'code_taken' // another partner of the programme has it
  | 'code_locked' // the code is fixed already (partnerCodeLock)
  | 'name_invalid'; // the chosen display name is longer than 160 characters

export class PartnerInviteError extends Error {
  readonly code: PartnerInviteErrorCode;
  constructor(code: PartnerInviteErrorCode) {
    super(code);
    this.name = 'PartnerInviteError';
    this.code = code;
  }
}

export type ExistingAccount =
  | { kind: 'none' }
  | { kind: 'link'; userId: string }
  | { kind: 'refused'; code: 'email_taken' | 'account_has_partner' };

/**
 * Whose account an invitation to `email` would make the partner's (#4015).
 * - `none`: the address has no account in this product; registration opens one.
 * - `link`: it has one in the partner's own organisation, not another partner's
 *   yet — the invitee signs in with it and accepts (`acceptPartnerInvitation`);
 *   no new account, no role change.
 * - `refused`: the account lives in another organisation of this product (a
 *   partner record is per organisation, so it could never reach the portal), the
 *   address is ambiguous, the account is deactivated (it could not sign in to
 *   accept), or the account belongs to another partner already
 *   (one partner record per account: `AffiliatePartner.userId` is unique).
 */
export async function existingAccountFor(email: string, orgId: string): Promise<ExistingAccount> {
  const accounts = await findUsersInWorld(email, await worldOfOrg(orgId), { id: true, orgId: true, isActive: true, pendingApproval: true });
  if (accounts.length === 0) return { kind: 'none' };
  // A deactivated or not-yet-approved account cannot sign in to accept, and registration refuses the
  // address: an invitation would be a dead end, so it stays refused as before.
  if (accounts.length > 1 || accounts[0].orgId !== orgId || !accounts[0].isActive || accounts[0].pendingApproval) return { kind: 'refused', code: 'email_taken' };
  const owned = await prisma.affiliatePartner.findFirst({ where: { userId: accounts[0].id }, select: { id: true } });
  if (owned) return { kind: 'refused', code: 'account_has_partner' };
  return { kind: 'link', userId: accounts[0].id };
}

export async function invitePartner(input: {
  orgId: string;
  partnerId: string;
  /** Null id = the system (an application approved automatically, #4077). */
  actor: { id: string | null; email?: string | null };
  /** The mail's language when no inviter decides it (the applicant's form language). */
  locale?: string | null;
  request?: Request;
}): Promise<{ invitationId: string; emailSent: boolean; registerUrl: string | null; withdrawn: number; existingAccount: boolean }> {
  const { orgId, partnerId } = input;
  // The mail's language is the inviter's (#1720), as on every other invitation.
  const inviter = input.actor.id ? await prisma.user.findUnique({ where: { id: input.actor.id }, select: { preferredLanguage: true } }) : null;

  // Withdraw and mint under the partner's row lock, in one transaction: two
  // clicks at once leave exactly one live link, and a suspension committed
  // meanwhile wins. The mail goes out after the commit (no SMTP inside a lock).
  const { invitation, persisted, withdrawn, existingAccount } = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM \`AffiliatePartner\` WHERE id = ${partnerId} AND orgId = ${orgId} FOR UPDATE`;
    if (locked.length === 0) throw new PartnerInviteError('partner_not_found');
    const partner = await tx.affiliatePartner.findFirst({
      where: { id: partnerId, orgId },
      select: { id: true, code: true, userId: true, status: true, contactEmail: true },
    });
    if (!partner) throw new PartnerInviteError('partner_not_found');
    if (partner.userId) throw new PartnerInviteError('already_linked');
    if (partner.status !== 'ACTIVE') throw new PartnerInviteError('partner_inactive');
    if (!partner.contactEmail) throw new PartnerInviteError('no_contact_email');
    const holder = await existingAccountFor(partner.contactEmail, orgId);
    if (holder.kind === 'refused') throw new PartnerInviteError(holder.code);

    const { count } = await tx.invitationToken.updateMany({
      where: { orgId, partnerId: partner.id, used: false, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const invitation: CreateInvitationInput = {
      actor: input.actor,
      orgId,
      email: partner.contactEmail,
      label: partner.code,
      role: 'AFFILIATE',
      locale: inviter?.preferredLanguage ?? input.locale ?? null,
      partnerId: partner.id,
      request: input.request,
    };
    const minted = await persistInvitation(invitation, tx);
    await tx.auditLog.create({
      data: {
        orgId,
        actorId: input.actor.id ?? 'system',
        action: 'affiliate.partner.invite',
        targetId: partner.id,
        detail: JSON.stringify({ invitationId: minted.invitationId, withdrawn: count, existingAccount: holder.kind === 'link' }),
      },
    });
    return { invitation, persisted: minted, withdrawn: count, existingAccount: holder.kind === 'link' };
  });

  await logInvitationCreated(invitation, persisted.invitationId);
  const { emailSent } = await deliverInvitation(invitation, persisted);
  // The live link goes back only when the mail did not go out, for the admin to
  // pass on by hand; otherwise the partner's mailbox is the only place it lives.
  const registerUrl = emailSent ? null : await invitationRegisterUrl(persisted.token, orgId);
  return { invitationId: persisted.invitationId, emailSent, registerUrl, withdrawn, existingAccount };
}

export type AcceptPartnerErrorCode = 'invalid_invitation' | 'wrong_account' | 'account_has_partner' | 'already_linked';

export class AcceptPartnerError extends Error {
  readonly code: AcceptPartnerErrorCode;
  constructor(code: AcceptPartnerErrorCode) {
    super(code);
    this.name = 'AcceptPartnerError';
    this.code = code;
  }
}

/**
 * A signed-in account accepts a partner invitation addressed to it (#4015): the
 * partner record is linked to THIS account — no new account, no role change.
 * Holding the token is not enough: the account must be the one the invitation
 * was sent to (same address, same organisation, read live), so a forwarded link
 * links nobody else. One transaction: the guarded link (`linkPartnerAccount`,
 * with its audit row) and the invitation spent with a guarded update, so a
 * second accept — or a registration racing it — loses and rolls back.
 */
export async function acceptPartnerInvitation(input: { token: string; userId: string }): Promise<{ partnerId: string }> {
  const invitation = await prisma.invitationToken.findUnique({
    where: { token: input.token },
    select: { id: true, orgId: true, role: true, partnerId: true, email: true, used: true, revokedAt: true, expiresAt: true },
  });
  if (!invitation || invitation.role !== 'AFFILIATE' || !invitation.partnerId || !invitation.orgId || !invitation.email) {
    throw new AcceptPartnerError('invalid_invitation');
  }
  if (invitation.used || invitation.revokedAt || invitation.expiresAt <= new Date()) throw new AcceptPartnerError('invalid_invitation');
  if ((await worldOfOrg(invitation.orgId)) !== (await hostVertical())) throw new AcceptPartnerError('invalid_invitation');

  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true, email: true, orgId: true, isActive: true, pendingApproval: true } });
  if (!user || !user.isActive || user.pendingApproval || user.orgId !== invitation.orgId || normalizeEmail(user.email) !== normalizeEmail(invitation.email)) {
    throw new AcceptPartnerError('wrong_account');
  }
  const owned = await prisma.affiliatePartner.findFirst({ where: { userId: user.id }, select: { id: true } });
  if (owned) throw new AcceptPartnerError(owned.id === invitation.partnerId ? 'already_linked' : 'account_has_partner');

  const { orgId, partnerId } = { orgId: invitation.orgId, partnerId: invitation.partnerId };
  await prisma.$transaction(async (tx) => {
    // The partner's row lock first — the order invitePartner() takes its locks in
    // (partner, then its invitations) — so an accept racing a re-invite waits
    // instead of deadlocking.
    await tx.$queryRaw`SELECT id FROM \`AffiliatePartner\` WHERE id = ${partnerId} AND orgId = ${orgId} FOR UPDATE`;
    const spent = await tx.invitationToken.updateMany({
      where: { id: invitation.id, used: false, revokedAt: null },
      data: { used: true, registeredAt: new Date(), verifiedAt: new Date() },
    });
    if (spent.count !== 1) throw new AcceptPartnerError('invalid_invitation');
    try {
      await linkPartnerAccount(tx, { orgId, partnerId, userId: user.id });
    } catch (e) {
      // The partner left ACTIVE or got an account meanwhile: the invitation is no longer good.
      if (e instanceof PartnerInviteError) throw new AcceptPartnerError('invalid_invitation');
      // `AffiliatePartner.userId` is unique: another accept linked this account first.
      if (isUniqueViolation(e)) throw new AcceptPartnerError('account_has_partner');
      throw e;
    }
    await tx.invitationToken.updateMany({ where: { id: invitation.id, openedAt: null }, data: { openedAt: new Date() } });
  });
  return { partnerId };
}

/**
 * Links a just-created account to its partner, inside the registration's
 * transaction. Throws when the partner is gone, has an account already, or is
 * no longer ACTIVE — the caller rolls the account back and refuses the token.
 */
export async function linkPartnerAccount(
  tx: Prisma.TransactionClient,
  link: { orgId: string; partnerId: string; userId: string; code?: string | null; displayName?: string | null },
): Promise<void> {
  // The chosen code (#3961), when it differs from the current one. Read under
  // the partner's row lock so the lock rule and the write see the same row.
  let codeChange: { from: string; to: string } | null = null;
  if (link.code != null) {
    if (!isPartnerCode(link.code)) throw new PartnerInviteError('code_invalid');
    await tx.$queryRaw`SELECT id FROM \`AffiliatePartner\` WHERE id = ${link.partnerId} AND orgId = ${link.orgId} FOR UPDATE`;
    const partner = await tx.affiliatePartner.findFirst({ where: { id: link.partnerId, orgId: link.orgId }, select: { code: true } });
    if (!partner) throw new PartnerInviteError('already_linked');
    if (partner.code !== link.code) {
      if ((await codeLockOf(tx, link.orgId, link.partnerId, false)) !== null) throw new PartnerInviteError('code_locked');
      codeChange = { from: partner.code, to: link.code };
    }
  }
  // The name the partner gives itself (#3963): always theirs to set while the
  // account is opened — it is in no link, so nothing in circulation depends on it.
  const displayName = link.displayName?.trim().replace(/\s+/g, ' ') || null;
  if (displayName !== null && displayName.length > 160) throw new PartnerInviteError('name_invalid');
  let count: number;
  try {
    ({ count } = await tx.affiliatePartner.updateMany({
      where: { id: link.partnerId, orgId: link.orgId, userId: null, status: 'ACTIVE' },
      data: { userId: link.userId, ...(codeChange ? { code: codeChange.to } : {}), ...(displayName ? { displayName } : {}) },
    }));
  } catch (e) {
    // `@@unique([orgId, code])`: another partner holds it (case-insensitively).
    if (codeChange && isUniqueViolation(e)) throw new PartnerInviteError('code_taken');
    throw e;
  }
  if (count !== 1) throw new PartnerInviteError('already_linked');
  await tx.auditLog.create({
    data: {
      orgId: link.orgId,
      actorId: link.userId,
      action: 'affiliate.partner.account_linked',
      targetId: link.partnerId,
      detail: JSON.stringify({ partnerId: link.partnerId }),
    },
  });
  if (codeChange) {
    await tx.auditLog.create({
      data: {
        orgId: link.orgId,
        actorId: link.userId,
        action: 'affiliate.partner.code_chosen',
        targetId: link.partnerId,
        detail: JSON.stringify({ partnerId: link.partnerId, from: codeChange.from, to: codeChange.to }),
      },
    });
  }
}

async function codeLockOf(db: Prisma.TransactionClient | typeof prisma, orgId: string, partnerId: string, hasAccount: boolean): Promise<CodeLock> {
  const [customers, clicks, commissions] = await Promise.all([
    db.affiliateCustomer.count({ where: { orgId, partnerId } }),
    db.affiliateClickDaily.count({ where: { orgId, partnerId } }),
    db.affiliateCommission.count({ where: { orgId, partnerId } }),
  ]);
  return partnerCodeLock({ hasAccount, customers, clicks, commissions });
}

/**
 * The partner a live AFFILIATE invitation of this world names, for its holder
 * only (#3961): the registration form shows the current code and whether it may
 * still be changed. Null for anything else — unknown, used, withdrawn, expired,
 * another world, another role — so the answer reveals nothing about a token the
 * caller does not hold. Read by token with no tenant context, like the register
 * route: the token is the authorisation.
 */
export async function partnerOfInvitation(
  token: string,
): Promise<{ orgId: string; partnerId: string; code: string; displayName: string; lock: CodeLock; existingAccount: boolean } | null> {
  const invitation = await prisma.invitationToken.findUnique({
    where: { token },
    select: { orgId: true, role: true, partnerId: true, email: true, used: true, revokedAt: true, expiresAt: true },
  });
  if (!invitation || invitation.role !== 'AFFILIATE' || !invitation.partnerId || !invitation.orgId) return null;
  if (invitation.used || invitation.revokedAt || invitation.expiresAt <= new Date()) return null;
  if ((await worldOfOrg(invitation.orgId)) !== (await hostVertical())) return null;
  const partner = await prisma.affiliatePartner.findFirst({
    where: { id: invitation.partnerId, orgId: invitation.orgId, status: 'ACTIVE' },
    select: { code: true, displayName: true, userId: true },
  });
  if (!partner) return null;
  const lock = await codeLockOf(prisma, invitation.orgId, invitation.partnerId, partner.userId !== null);
  // The invited address has an account here already (#4015): the holder signs in
  // with it and accepts instead of registering. The holder of the invitation is
  // the mailbox's owner, so this tells them nothing about anyone else.
  const existingAccount = invitation.email ? (await existingAccountFor(invitation.email, invitation.orgId)).kind !== 'none' : false;
  return { orgId: invitation.orgId, partnerId: invitation.partnerId, code: partner.code, displayName: partner.displayName, lock, existingAccount };
}

/**
 * Whether `code` is free for this partner. MySQL's collation compares codes
 * case-insensitively, the same way the unique key does, so `Ada` is taken when
 * `ada` exists. Never says WHO holds it.
 */
export async function partnerCodeAvailability(p: { orgId: string; partnerId: string; code: string }, current: string): Promise<CodeAvailability> {
  if (!isPartnerCode(p.code)) return 'invalid';
  if (p.code === current) return 'current';
  const holder = await prisma.affiliatePartner.findFirst({
    where: { orgId: p.orgId, code: p.code, NOT: { id: p.partnerId } },
    select: { id: true },
  });
  return holder ? 'taken' : 'available';
}
