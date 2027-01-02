// The Prisma half of an account's notes (#4162): the facts src/lib/accountNoteRule.ts
// judges, the read for the two account pages, and the only writer.
// Server-only.
import type { Prisma } from '@prisma/client';
import type { Session } from 'next-auth';
import type { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { LIST_LIMIT_MAX } from '@/lib/listLimit';
import { actorFromSession, can } from '@/lib/authz';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { myAccountsWhere } from '@/lib/accountOwner';
import { canNameAccountOwner } from '@/lib/accountOwnerAccess';
import { salesTeamDetailAllowed } from '@/lib/salesBook';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface } from '@/lib/salesSurface';
import { salesPoolGate } from '@/lib/salesPoolGate';
import { requireCapability } from '@/lib/capabilityGate';
import { ACCOUNT_CONTACT_KINDS } from '@/lib/accountNoteRule';
import {
  mayDeleteAccountNote,
  mayEditAccountNote,
  mayReadAccountNotes,
  mayWriteAccountNote,
  type AccountNoteFacts,
  type AccountNoteKind,
} from '@/lib/accountNoteRule';

/** All of them, for any real account; the card shows the newest first and opens the rest. */
const LIST_LIMIT = LIST_LIMIT_MAX;

/**
 * Who may ask for an account's notes at all: whoever works on /sales in a sales
 * product, the administrators alone elsewhere (a mentor reads a company there, and
 * the company's own people do too). What each may do is accountNoteFacts().
 */
export async function accountNotesGate(session: Session): Promise<{ ok: true; userId: string } | { ok: false; response: NextResponse }> {
  if (session.user.role !== 'ADMIN' || hasSalesSurface('ADMIN', await shellCapabilities(session.user.orgId))) return salesPoolGate(session);
  const denied = await requireCapability(session.user.orgId, 'companies');
  return denied ? { ok: false, response: denied } : { ok: true, userId: session.user.id };
}

/** When somebody was last in contact with each company itself: a call, an e-mail or a meeting, not a plain note. */
export async function accountContactDates(session: Session, companyIds: string[]): Promise<Map<string, Date>> {
  if (companyIds.length === 0) return new Map();
  const rows = await prisma.accountNote.groupBy({
    by: ['companyId'],
    where: withinTenant<Prisma.AccountNoteWhereInput>({ companyId: { in: companyIds }, kind: { in: [...ACCOUNT_CONTACT_KINDS] } }, await tenantWhere(session)),
    _max: { happenedAt: true },
  });
  return new Map(rows.flatMap((r) => (r._max.happenedAt ? [[r.companyId, r._max.happenedAt] as const] : [])));
}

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
  editable: boolean;
}

/** The notes of one account for this viewer; null for who may not read them. */
export async function accountNotesFor(
  session: Session,
  companyId: string,
): Promise<{ canWrite: boolean; notes: AccountNoteView[] } | null> {
  if (!(await accountNotesGate(session)).ok) return null;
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
      editable: mayEditAccountNote(found.facts, r, session.user.id),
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

/** Corrects one note of this account; a foreign, missing or emptied one is `not_found`. */
export async function updateAccountNote(
  companyId: string,
  noteId: string,
  facts: AccountNoteFacts,
  userId: string,
  note: { kind: AccountNoteKind; body: string; happenedAt: Date },
): Promise<'updated' | 'not_found' | 'forbidden'> {
  const existing = await prisma.accountNote.findFirst({ where: { id: noteId, companyId }, select: { authorId: true, body: true } });
  if (!existing || existing.body === '') return 'not_found';
  if (!mayEditAccountNote(facts, existing, userId)) return 'forbidden';
  // Emptied in between by an erasure: it stays empty.
  const { count } = await prisma.accountNote.updateMany({ where: { id: noteId, companyId, authorId: userId, NOT: { body: '' } }, data: note });
  return count ? 'updated' : 'not_found';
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
