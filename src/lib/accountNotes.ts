// The Prisma half of an account's notes (#4162): the facts src/lib/accountNoteRule.ts
// judges, the read for the two account pages, and the only writer.
// Server-only.
import type { Session } from 'next-auth';
import { prisma } from '@/lib/prisma';
import { LIST_LIMIT_MAX } from '@/lib/listLimit';
import { actorFromSession, can } from '@/lib/authz';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { myAccountsWhere } from '@/lib/accountOwner';
import { canNameAccountOwner } from '@/lib/accountOwnerAccess';
import { salesTeamDetailAllowed } from '@/lib/salesBook';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface } from '@/lib/salesSurface';
import {
  mayDeleteAccountNote,
  mayReadAccountNotes,
  mayWriteAccountNote,
  type AccountNoteFacts,
  type AccountNoteKind,
} from '@/lib/accountNoteRule';

/** All of them, for any real account; the card shows the newest first and opens the rest. */
const LIST_LIMIT = LIST_LIMIT_MAX;

/** The account and what this person may do with its notes; null for one that is not in their tenant. */
export async function accountNoteFacts(
  session: Session,
  companyId: string,
): Promise<{ company: { id: string; orgId: string | null }; facts: AccountNoteFacts } | null> {
  const tenant = await tenantWhere(session);
  const company = await prisma.company.findFirst({ where: withinTenant({ id: companyId }, tenant), select: { id: true, orgId: true } });
  if (!company) return null;
  const actor = await actorFromSession(session);
  const [mine, manages, adminRead, teamDetail] = await Promise.all([
    session.user.impersonatorId
      ? Promise.resolve(0)
      : prisma.company.count({ where: withinTenant({ id: companyId, ...myAccountsWhere(session.user.id, tenant) }, tenant) }),
    canNameAccountOwner(session, companyId),
    actor ? can(actor, 'company.read', { orgId: company.orgId, companyId }, session) : Promise.resolve(false),
    salesTeamDetailAllowed(session),
  ]);
  return { company, facts: { mine: mine > 0, manages, readsAll: adminRead || teamDetail } };
}

export interface AccountNoteView {
  id: string;
  kind: string;
  /** Empty once the person the account names was erased. */
  body: string;
  happenedAt: string;
  author: string | null;
  deletable: boolean;
}

/** The notes of one account for this viewer; null outside a sales product and for who may not read them. */
export async function accountNotesFor(
  session: Session,
  companyId: string,
): Promise<{ canWrite: boolean; notes: AccountNoteView[] } | null> {
  const orgId = session.user.orgId;
  if (!orgId || !hasSalesSurface(session.user.role, await shellCapabilities(orgId))) return null;
  const found = await accountNoteFacts(session, companyId);
  if (!found || !mayReadAccountNotes(found.facts)) return null;
  const rows = await prisma.accountNote.findMany({
    where: withinTenant({ companyId }, await tenantWhere(session)),
    orderBy: [{ happenedAt: 'desc' }, { id: 'desc' }],
    take: LIST_LIMIT,
    select: { id: true, kind: true, body: true, happenedAt: true, authorId: true, author: { select: { fullName: true } } },
  });
  return {
    canWrite: mayWriteAccountNote(found.facts),
    notes: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      body: r.body,
      happenedAt: r.happenedAt.toISOString(),
      author: r.author?.fullName ?? null,
      deletable: mayDeleteAccountNote(found.facts, r, session.user.id),
    })),
  };
}

/** Adds one note; the caller has asked mayWriteAccountNote(). */
export async function addAccountNote(
  company: { id: string; orgId: string | null },
  authorId: string,
  note: { kind: AccountNoteKind; body: string; happenedAt: Date },
): Promise<string> {
  const row = await prisma.accountNote.create({
    data: { orgId: company.orgId, companyId: company.id, authorId, ...note },
    select: { id: true },
  });
  return row.id;
}

/** Deletes one note of this account when the rule lets this person; a foreign or missing id is `not_found`. */
export async function deleteAccountNote(
  companyId: string,
  noteId: string,
  facts: AccountNoteFacts,
  userId: string,
): Promise<'deleted' | 'not_found' | 'forbidden'> {
  const note = await prisma.accountNote.findFirst({ where: { id: noteId, companyId }, select: { authorId: true } });
  if (!note) return 'not_found';
  if (!mayDeleteAccountNote(facts, note, userId)) return 'forbidden';
  await prisma.accountNote.deleteMany({ where: { id: noteId, companyId } });
  return 'deleted';
}
