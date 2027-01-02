import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { revokeAllTrustedDevices } from '@/lib/trustedDevice';
import { disconnect as disconnectGoogleCalendar } from '@/lib/googleCalendarClient';
import { disconnectMicrosoft as disconnectMicrosoftCalendar } from '@/lib/microsoftCalendarClient';
import { runUnscoped } from '@/lib/tenantAmbient';
import { defaultOrgId } from '@/lib/defaultOrg';
import { OPEN_TEXT_TASKS } from '@/lib/ai/artifacts';
import { forgetQueuedMail } from '@/lib/mailOutbox';
import { forgetOutboundDrafts } from '@/lib/outboundDrafts';
import { stampContactProofsErased } from '@/lib/contactPermission';
import {
  accountlessTombstoneId,
  addressBookErasureData,
  companyContactErasureData,
  erasedAddress,
  erasureOrgId,
  erasureScoped,
  inquiryErasureData,
  leadIsAccountContact,
  normalizeContactEmail,
} from '@/lib/companyContactErasure';
import { externalProfileDataErasureOps, externalProfileErasureOp } from '@/lib/externalProfileErasure';
import { addressErasureOps, letterSnapshotOps } from '@/lib/addressErasure';
import { ERASED_NO_LOGIN_PASSWORD } from '@/lib/menteeAccount';
import { leadStandInEmail } from '@/lib/marketingImport';

// Shared erasure logic (EPIC: GDPR data retention). Two modes:
// - hardDeleteUser: same cascade cleanup as the existing self-service account
//   deletion (src/app/api/account/route.ts DELETE) — rows without a DB-level
//   cascade must be removed explicitly before the user row itself.
// - anonymizeUser: keeps the row (and its relations/audit trail intact for
//   analytics) but scrubs PII and removes uploaded file bytes. Preferred when
//   the candidate's history should stay visible to the org.
//
// Both modes stay MANUAL and admin-initiated (the double-gated admin endpoint,
// or the account holder's own DELETE /api/account). Nothing in
// src/lib/retention.ts erases on a timer — that is a deliberate product
// decision, recorded in docs/pii-access-lifecycle.md.

// The delivery log (#1194) is keyed by recipient address, not by user id, so
// neither erasure path reaches it through a relation — it has to be cleared
// explicitly or an erased person's address survives in it (#1211). Read the
// address BEFORE the row is deleted or rewritten, or there is nothing left to
// match on.
//
// NewsletterSend (#1469) stores the address for the same reason and needs the
// same treatment. Its FK to User cascades, so a hard delete would take it —
// but `anonymizeUser` KEEPS the user row, and without this line the real
// address would sit in the newsletter history of an account whose whole point
// is that it no longer identifies anybody. Deleted by both address and id so
// neither an already-detached row nor a renamed one is missed.
//
// ONE PERSON, TWO WORLDS (#2590). The same address can be an account in the
// internship product AND in the marketing product — two `User` rows, two
// tenants. Both of those tables are keyed by ADDRESS, so "delete every row for
// this address" would erase the OTHER world's account's delivery log and
// newsletter history when only one world's account was erased. Erasure acts on
// exactly the one user row (every other table here is keyed by userId): the
// address-keyed sweep runs only when no other account still holds the address,
// and `NewsletterSend` rows that belong to this user by id are always removed.
// The other account is looked up outside the tenant filter — it lives in a
// different organization, which is the whole point. When the address survives
// on the other account, the delivery-log rows for it stay: they are the other
// account's own history, and there is no column that says which world sent
// one. Once that account is erased too, its own sweep finds no holder and
// clears them.
//
// The mail queue (#2944) holds mail not sent yet, sealed, with the address only
// as a sha256 (`payload.rcpt`). It is deleted by that hash, under the same
// two-world rule: only this account's own rows while the address lives on.
async function forgetEmailLog(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, orgId: true } });
  if (!user?.email) return;
  // Held drafts (#2960): every draft addressed to this account, and every one
  // addressed to its address inside its OWN org (held before the account
  // existed). Org-bound by construction, so the other world's drafts for the
  // same address are untouched — no two-world branch needed.
  await forgetOutboundDrafts({ userId, address: user.email, orgId: user.orgId });
  const addressStillHeld =
    (await runUnscoped(() => prisma.user.count({ where: { email: user.email, id: { not: userId } } }))) > 0;
  if (addressStillHeld) {
    // The other world's account keeps the mailbox, so only the rows stamped
    // with THIS account's org go (#1556). Rows from before EmailLog carried an
    // org (NULL) cannot be told apart and stay, as they always did.
    if (user.orgId) await runUnscoped(() => prisma.emailLog.deleteMany({ where: { to: user.email, orgId: user.orgId } }));
    await prisma.newsletterSend.deleteMany({ where: { userId } });
    await forgetQueuedMail(user.email, { onlyUserId: userId });
    // The failed-sign-in counter is one row per ADDRESS, shared by both worlds
    // on purpose: it stays the other account's, and stops naming this one.
    await runUnscoped(() => prisma.accountLockout.updateMany({ where: { userId }, data: { userId: null } }));
    return;
  }
  // Unscoped (#1556): EmailLog is a tenant model, and an erasure that runs in
  // the admin's scope must still reach every row for the address — the NULL
  // ones written before the column existed included.
  await runUnscoped(() => prisma.emailLog.deleteMany({ where: { to: user.email } }));
  await prisma.newsletterSend.deleteMany({ where: { OR: [{ email: user.email }, { userId }] } });
  await forgetQueuedMail(user.email);
  // The failed-sign-in counter (#4572): the address and the last IP.
  await runUnscoped(() => prisma.accountLockout.deleteMany({ where: { OR: [{ userId }, { email: user.email }] } }));
}

// ── The person on a company record (#2434) ───────────────────────────────────
//
// "Erase the person, keep the company": the enquiry the person arrived through
// (`CompanyInquiry`) and the account whose primary contact they are
// (`Company.contact*`, #2407). The rule — which columns, which tenant's rows,
// and why — lives in src/lib/companyContactErasure.ts, where it is unit-tested;
// this is the Prisma-aware half.
//
// Returns OPS, not a promise, so each caller runs them inside its own
// $transaction next to the rest of its scrub: an erasure either rewrites the
// company side together with everything else or not at all.
//
// Same hard ordering as forgetEmailLog() above, and for the same reason — both
// tables are matched on the ADDRESS, so it must be read before the user row is
// rewritten (anonymise) or deleted (hard delete), or there is nothing left to
// match on. The org is read from the same row: it is the ERASED PERSON'S tenant
// that decides which rows are theirs, never an unfiltered match on the address,
// which would also rewrite another tenant's lead that happens to carry it.
async function companyContactOps(userId: string): Promise<Prisma.PrismaPromise<unknown>[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, orgId: true, fullName: true, companyId: true },
  });
  if (!user?.email) return [];
  const fallbackOrgId = await defaultOrgId();
  const { realAddresses, nameOnlyCompanyIds, contactIds } = await leadAccountContacts(userId, user, fallbackOrgId);
  // The rows that carry the address and nothing else that leads to the person
  // (#4572, src/lib/addressErasure.ts). Awaited here: they are matched on the
  // address and on the contact name the ops below rewrite.
  const byAddress: Prisma.PrismaPromise<unknown>[] = [];
  for (const address of [user.email, ...realAddresses]) {
    byAddress.push(
      ...(await addressErasureOps({ address, orgId: user.orgId, fallbackOrgId, tombstoneId: userId, userId })),
    );
  }
  if (nameOnlyCompanyIds.length) {
    byAddress.push(...(await letterSnapshotOps({ id: { in: nameOnlyCompanyIds } }, user.orgId, fallbackOrgId)));
  }
  return [
    ...byAddress,
    ...contactScrubOps(user.email, user.orgId, userId, fallbackOrgId),
    prisma.subscriber.deleteMany({ where: { email: user.email.trim().toLowerCase(), orgId: user.orgId ?? fallbackOrgId } }),
    // A lead on a stand-in address (#3136): the person's REAL address is on the
    // account it is linked to. Forgotten through the same builder as any other
    // contact address — the account, its address book and its enquiries.
    ...realAddresses.flatMap((address) => contactScrubOps(address, user.orgId, userId, fallbackOrgId)),
    // The person a lead of theirs is bound to (#4273), with or without an address.
    ...(contactIds.length ? [prisma.companyContact.updateMany({ where: { id: { in: contactIds } }, data: addressBookErasureData() })] : []),
    ...(nameOnlyCompanyIds.length
      ? [
          prisma.accountNote.updateMany({
            where: { company: erasureScoped({ id: { in: nameOnlyCompanyIds } }, user.orgId, fallbackOrgId) },
            data: { body: '' },
          }),
          // Same clock as in contactScrubOps(), before the name goes: a
          // company matched by name has no stored address, so its address-less
          // (phone/post) proofs are this person's.
          stampContactProofsErased(
            erasureScoped({ companyId: { in: nameOnlyCompanyIds }, address: null }, user.orgId, fallbackOrgId),
          ),
          prisma.company.updateMany({
            where: erasureScoped({ id: { in: nameOnlyCompanyIds } }, user.orgId, fallbackOrgId),
            data: companyContactErasureData(),
          }),
        ]
      : []),
    // A pull connector's profile of this person (as its lead, or by address)
    // becomes a tombstone, or the next sync writes them back
    // (src/lib/externalProfileErasure.ts).
    // Its events and list/segment memberships go with it (read off the live
    // links now, before the op above blanks them).
    ...(await externalProfileDataErasureOps({
      orgId: erasureOrgId(user.orgId, fallbackOrgId),
      emails: [user.email, ...realAddresses],
      leadUserId: userId,
    })),
    externalProfileErasureOp({
      orgId: erasureOrgId(user.orgId, fallbackOrgId),
      emails: [user.email, ...realAddresses],
      leadUserId: userId,
    }),
  ];
}

/**
 * The accounts on which the erased person is the named contact although the
 * address does not say so (#3136): a lead created on a generated stand-in. Read
 * through the lead's LINKS to accounts — its own `companyId`, its relations',
 * and a connector link's — inside the lead's tenant, then decided per account
 * by `leadIsAccountContact()` (src/lib/companyContactErasure.ts). Returns the
 * real addresses found (to forget everywhere the shared builder reaches) and
 * the accounts that name the person without any address.
 */
async function leadAccountContacts(
  userId: string,
  user: { email: string; orgId: string | null; fullName: string | null; companyId: string | null },
  fallbackOrgId: string,
): Promise<{ realAddresses: string[]; nameOnlyCompanyIds: string[]; contactIds: string[] }> {
  const [relations, links] = await Promise.all([
    prisma.mentorshipRelation.findMany({
      where: { menteeId: userId, companyId: { not: null } },
      select: { companyId: true, contact: { select: { id: true, email: true } } },
    }),
    prisma.externalProfileLink.findMany({
      where: { leadUserId: userId, erasedAt: null, companyId: { not: null } },
      select: { companyId: true },
    }),
  ]);
  const ids = [
    ...new Set(
      [user.companyId, ...relations.map((r) => r.companyId), ...links.map((l) => l.companyId)].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  ];
  if (!ids.length) return { realAddresses: [], nameOnlyCompanyIds: [], contactIds: [] };
  const companies = await runUnscoped(() =>
    prisma.company.findMany({
      where: erasureScoped({ id: { in: ids } }, user.orgId, fallbackOrgId),
      select: { id: true, contactEmail: true, contactName: true },
    }),
  );
  const bound = relations.flatMap((r) => (r.contact ? [r.contact] : []));
  const realAddresses = new Set<string>(bound.flatMap((c) => (c.email ? [normalizeContactEmail(c.email)] : [])));
  const nameOnlyCompanyIds: string[] = [];
  for (const company of companies) {
    if (!leadIsAccountContact(user, company, leadStandInEmail)) continue;
    const address = normalizeContactEmail(company.contactEmail ?? '');
    if (!address) nameOnlyCompanyIds.push(company.id);
    else if (address !== normalizeContactEmail(user.email)) realAddresses.add(address);
  }
  return { realAddresses: [...realAddresses], nameOnlyCompanyIds, contactIds: [...new Set(bound.map((c) => c.id))] };
}

/**
 * The mentor application the person sent before they had an account (#2098):
 * `MentorApplication` has no link to a `User` at all — name, address, phone and
 * two free-text answers keyed by nothing but the ADDRESS — so neither erasure
 * path reached it, and a hard delete left the whole application behind. Matched
 * on the address inside the erased person's own tenant (`erasureScoped`, the
 * same rule as the company contact above), so the other world's application
 * under the same address is untouched. The row and its status stay: an admin's
 * decision is the org's record, the person on it goes. Pre-read like
 * `companyContactOps`, because anonymise rewrites the address it matches on.
 */
async function mentorApplicationOps(userId: string): Promise<Prisma.PrismaPromise<unknown>[]> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, orgId: true } });
  if (!user?.email) return [];
  return [mentorApplicationErasureOp(user.email, user.orgId, await defaultOrgId(), userId)];
}

function mentorApplicationErasureOp(email: string, orgId: string | null, fallbackOrgId: string, tombstoneId: string) {
  return prisma.mentorApplication.updateMany({
      where: erasureScoped({ email }, orgId, fallbackOrgId),
      data: {
        fullName: 'Erased applicant',
        email: erasedAddress(tombstoneId),
        phone: null,
        linkedinUrl: null,
        experience: null,
        motivation: null,
        rejectReason: null,
        adminNote: null,
        // The screening record (#1807): the interview notes are about the
        // applicant, the reference is a third party's contact — both go.
        interviewNotes: null,
        referenceName: null,
        referenceContact: null,
        referenceOutcome: null,
        // Answers to the org's own questions, staged until an account exists (#1803).
        formAnswers: Prisma.DbNull,
      },
  });
}

/**
 * The roster-feed run log (#1964/#1966, docs/roster-feed.md) names people: a
 * `RosterRowResult` carries the person's key (their e-mail, or the HR system's
 * personnel number) and their `userId`, and a run's `absentKeys` lists the keys
 * the feed did not mention. `RosterRowResult.userId` has NO foreign key, so a
 * hard delete does not cascade it either. Both paths therefore forget the
 * person here: their row results go (matched by id, and by key for a row the
 * engine could not tie to an account), and their key is cut out of every run's
 * `absentKeys` in their org. The run rows themselves — counts, hash, status —
 * stay: they are the feed's record, not the person's. Pre-read (like
 * `companyContactOps`) because the key is the address, which anonymise rewrites
 * in the same transaction.
 */
async function rosterLogOps(userId: string): Promise<Prisma.PrismaPromise<unknown>[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, externalId: true, orgId: true },
  });
  if (!user) return [];
  // The engine stores keys trimmed and lower-cased (rosterRowKey in rosterIngest.ts).
  const keys = [user.email, user.externalId]
    .map((k) => (k ?? '').trim().toLowerCase())
    .filter(Boolean);
  const ops: Prisma.PrismaPromise<unknown>[] = [
    prisma.rosterRowResult.deleteMany({
      where: { OR: [{ userId }, ...(user.orgId && keys.length ? [{ orgId: user.orgId, key: { in: keys } }] : [])] },
    }),
  ];
  if (!user.orgId || !keys.length) return ops;
  const runs = await prisma.rosterRun.findMany({
    where: { orgId: user.orgId, NOT: { absentKeys: { equals: Prisma.DbNull } } },
    select: { id: true, absentKeys: true },
  });
  for (const run of runs) {
    if (!Array.isArray(run.absentKeys)) continue;
    const kept = run.absentKeys.filter((k) => !(typeof k === 'string' && keys.includes(k.trim().toLowerCase())));
    if (kept.length !== run.absentKeys.length) {
      ops.push(prisma.rosterRun.update({ where: { id: run.id }, data: { absentKeys: kept as Prisma.InputJsonValue } }));
    }
  }
  return ops;
}

/**
 * The two writes that forget a company contact, for both callers: an erased
 * ACCOUNT (above) and a contact who never had one (`forgetCompanyContact`,
 * #2559). One builder, so the two paths cannot scrub different columns or scope
 * the address differently — the #2434 rule is the whole rule for both.
 */
function contactScrubOps(
  email: string,
  subjectOrgId: string | null,
  tombstoneId: string,
  fallbackOrgId: string,
): [
  Prisma.PrismaPromise<Prisma.BatchPayload>,
  Prisma.PrismaPromise<Prisma.BatchPayload>,
  Prisma.PrismaPromise<Prisma.BatchPayload>,
  Prisma.PrismaPromise<Prisma.BatchPayload>,
  Prisma.PrismaPromise<Prisma.BatchPayload>,
  Prisma.PrismaPromise<Prisma.BatchPayload>,
] {
  return [
    // Before the address goes, like the proof below: what was written on an
    // account that names this person (#4162) is text about them — emptied, the
    // row and its date stay.
    prisma.accountNote.updateMany({
      where: {
        company: erasureScoped(
          { OR: [{ contactEmail: email }, { contacts: { some: { email } } }] },
          subjectOrgId,
          fallbackOrgId,
        ),
      },
      data: { body: '' },
    }),
    // Also while `Company.contactEmail` still names the person: their UWG § 7
    // proof is kept as evidence (#2098), and this stamp starts its clock — the
    // `contactPermissionProof` retention entry deletes it three years after the
    // end of this year. A row is theirs when it was established for their
    // address, or carries no address (phone/post) on the company they are the
    // contact of. The first erasure's date wins; a re-run does not restart it.
    stampContactProofsErased(
      erasureScoped(
        { OR: [{ address: email }, { address: null, company: { contactEmail: email } }] },
        subjectOrgId,
        fallbackOrgId,
      ),
    ),
    prisma.companyInquiry.updateMany({
      where: erasureScoped({ email }, subjectOrgId, fallbackOrgId),
      data: inquiryErasureData(tombstoneId),
    }),
    // The company itself stays, with its name, needs, offers, requisitions,
    // interests and relations; only the named person on it goes.
    prisma.company.updateMany({
      where: erasureScoped({ contactEmail: email }, subjectOrgId, fallbackOrgId),
      data: companyContactErasureData(),
    }),
    // An address-book entry (#2442) is nothing BUT the person — name, address,
    // line, title — so it is deleted rather than scrubbed; the account keeps
    // its other contacts. Addresses are stored lower-cased, like `email` here.
    prisma.companyContact.deleteMany({
      where: erasureScoped({ email, leads: { none: {} } }, subjectOrgId, fallbackOrgId),
    }),
    // Unless a lead is about this person (#4273): without its row the lead would
    // show the account's primary contact — somebody else. The row stays, empty.
    prisma.companyContact.updateMany({
      where: erasureScoped({ email, leads: { some: {} } }, subjectOrgId, fallbackOrgId),
      data: addressBookErasureData(),
    }),
  ];
}

/**
 * Forget a company contact who has NO account (#2559, DSGVO Art. 17): a web
 * enquiry's sender or an imported account's named person. Matched on the
 * address inside ONE tenant — `orgId` is the requesting admin's org, and the
 * org-less/default rule is the same as for an erased account (rule 3 in
 * companyContactErasure.ts). One transaction; returns how many rows each table
 * gave up. A person who does have an account in this org goes through the
 * account erasure instead, which also reaches their messages and notes — the
 * route refuses the address before calling this.
 */
export async function forgetCompanyContact(
  email: string,
  orgId: string | null,
  randomId: string,
): Promise<{ inquiries: number; companies: number; contacts: number }> {
  const fallbackOrgId = await defaultOrgId();
  const address = normalizeContactEmail(email);
  const profileData = await externalProfileDataErasureOps({ orgId: erasureOrgId(orgId, fallbackOrgId), emails: [address] });
  const tombstoneId = accountlessTombstoneId(randomId);
  // Everything else in this tenant that knows the person by this address only
  // (#4572) — the same builder as an erased account's.
  const byAddress = await addressErasureOps({ address, orgId, fallbackOrgId, tombstoneId });
  const [, , inquiries, companies, contacts, leadContacts] = await prisma.$transaction([
    ...contactScrubOps(address, orgId, tombstoneId, fallbackOrgId),
    // The pull connector's profile of this address: a tombstone, so the next
    // sync does not write the contact straight back onto the account.
    externalProfileErasureOp({ orgId: erasureOrgId(orgId, fallbackOrgId), emails: [address] }),
    // …and its events and list/segment memberships.
    ...profileData,
    ...byAddress,
    // A mentor application and a product-update sign-up under the same address,
    // and the log of the mails this tenant sent to it.
    mentorApplicationErasureOp(address, orgId, fallbackOrgId, tombstoneId),
    prisma.subscriber.deleteMany({ where: { email: address, orgId: erasureOrgId(orgId, fallbackOrgId) } }),
    prisma.emailLog.deleteMany({ where: erasureScoped({ to: address }, orgId, fallbackOrgId) }),
  ]);
  // A held mail to this contact (#2960) carries their address and the words
  // about them: it goes with them, inside the requesting org only.
  await forgetOutboundDrafts({ address: normalizeContactEmail(email), orgId: orgId ?? (await defaultOrgId()) });
  return { inquiries: inquiries.count, companies: companies.count, contacts: contacts.count + leadContacts.count };
}

// ── Free text: what each surface gets, and why (#2052) ───────────────────────
//
// Rewriting the `User` row is not erasure. Everything the person ever typed —
// and everything typed about them — lives in other tables, most of them with no
// FK to `User` at all, so no cascade and no `user.update` reaches it. Two
// different rules, because "anonymise" means different things per surface:
//
// 1. Content the person WROTE is TOMBSTONED, not deleted: the body is emptied
//    and the attachment rows are dropped, but the row survives. This reuses the
//    existing "delete for everyone" mechanism (`Message.deletedForEveryoneAt`,
//    src/app/api/messages/[id]/route.ts) so the other participant's thread
//    still reads as a conversation with a "message deleted" placeholder instead
//    of silently losing half its turns.
//      Message.body + MessageAttachment, SupportMessage.body +
//      SupportAttachment, SupportTicket.subject (copied verbatim from the first
//      80 characters of the requester's own first message — scrubbing the body
//      and leaving the subject would erase nothing), MentorshipRequest.message,
//      CompanyInquiry.message (via companyContactOps, #2434), and the person's
//      own PersonalNote rows (private to them, nobody else's view depends on
//      them, so those are deleted outright).
//
// 2. Content written ABOUT them is SCRUBBED: the free text goes, the row and
//    its dates/types/stage stay. Those columns are the organisation's
//    operational history and carry no PII once the prose is gone.
//      InteractionLog.notes + subject, RelationNote.body, AccountNote.body on
//      an account whose contact they are (#4162), any PersonalNote
//      taken in a meeting that belongs to them, and — matched on their address,
//      inside their own tenant only — CompanyInquiry.contactName/email/phone/
//      note and Company.contactName/contactEmail/contactPhone (#2434); for a
//      lead on a stand-in address, through the accounts it is linked to (#3136).
//
// Scope of "about them": relation-scoped free text is scrubbed on relations
// where the erased person is the MENTEE — the relation whose subject they are.
// On a relation where they were the *mentor*, the same columns are a third
// party's record and erasing them would delete someone else's history; a hard
// delete removes those relations wholesale through the cascade anyway.
// `PersonalNote` is keyed to its *author*, never to the subject, so it is
// reached through `meetingId` → the meeting's relation (mentee = this person)
// or its DIRECT (1:1) conversation with them.
//
// COVERAGE against the inventory in scripts/sanitize-db.mjs ("Emptied"), #2106.
// Every per-person free-text column listed there is scrubbed here, EXCEPT the
// ones below — each with the reason, so a gap is a decision, not an accident:
//   - a free-standing `PersonalNote` (`meetingId: null`) has no link to any
//     subject at all; there is no query that can tell a note about this person
//     from a note about anyone else, so it is left alone. Closing it needs a
//     product decision (an optional subject link, or notes that require a
//     context), not a query.
//   - notes and titles of a GROUP-conversation or project meeting the person
//     attended: they are about the meeting, not about them.
//   - the person QUOTED in someone else's text: an admin pasting their phone
//     number into a reply on a ticket another user opened, or a mentor naming
//     them in a free-standing note (#2098). Reachable only by full-text search,
//     and a search is not a key: it finds namesakes and misses a paraphrase,
//     and running one across private notes would itself read text nobody
//     asked the author to share. Not reached, by decision — and the privacy
//     notice says so (`privacy.erasureScope`, the rights holder's wording).
//   - `Meeting.meetLink`: a room URL, not personal data; sanitize-db drops it
//     only so a preview link cannot open a live room.
//   - `MenteeOnboarding.steps` and `Announcement`: checklist state and org-wide
//     broadcast copy, not text about a person.
//   - Notifications in OTHER people's bells that name this person ("Ayşe sent
//     you a message"): the name sits in `params` JSON beside no stable id, so
//     nothing can tell it from a namesake's (the `signup.companyInquiry` notice
//     every admin gets is the company-side case). Bounded instead by the
//     `notification` retention entry (notificationRetentionDays, 180 by
//     default). Their OWN bell is deleted above.
//   - The audit trail — `ActivityLog` (actorEmail, detail, ip, userAgent) and
//     `AuditLog.detail` — is KEPT, by decision: a ledger that erasure rewrites
//     cannot answer "who did what" for the security review or legal claim it
//     exists for (GDPR Art. 17(3)(b)/(e)). It is bounded by the `activityLog`
//     retention entry (activityLogRetentionDays, 365 by default), and nothing
//     here may start rewriting it without revisiting that decision in
//     docs/pii-access-lifecycle.md.
//   - a company contact who never had an ACCOUNT is not reachable from a `User`
//     row; `forgetCompanyContact()` below (#2559) forgets them by address
//     through the SAME scrub builder, and unconverted enquiries age out through
//     the `companyInquiry` retention entry.
//   - the roster-feed run log (`RosterRowResult.key/message`, `RosterRun.absentKeys`)
//     is not free text but names the person by key: forgotten by `rosterLogOps()`
//     on both paths, and bounded by the `rosterRowResult` retention entry (90 days).
//   - company-side proof and bookkeeping, KEPT for a fixed period and then
//     removed by the retention sweep (the rights holder's decision, #2098; the
//     rule and its legal anchors in src/lib/erasureRetentionRule.ts):
//       · `ContactPermission` (`reason` and the rest of the UWG § 7 proof) —
//         stamped `subjectErasedAt` here, the row deleted three years after the
//         end of the erasure's calendar year (`contactPermissionProof`);
//       · `AffiliatePartner.payoutDetailsCipher` (IBAN, account holder) —
//         stamped `accountErasedAt` here, cleared ten years after the end of
//         the year the relationship ended: the latest of the erasure, the
//         termination and the last payout (`affiliatePayoutDetails`).
//   - the suppression list (`EmailSuppression`, `EmailDeliveryEvent.detail`):
//     erasing it would mail a bounced/complaining address again.
//   - a to-do on a shared PROJECT that they wrote or were assigned: the team's
//     work item. Their own list (no project) is deleted, and a to-do that came
//     out of one of their goals or sessions is emptied (#4572).
//   - the partner record of an affiliate (`AffiliatePartner.displayName`,
//     `contactEmail`): the party to the payouts, kept with them.
// Two gaps a free-text list cannot see, closed in #4572: rows that hold only an
// ADDRESS and no key to the account (src/lib/addressErasure.ts), and rows a hard
// delete removes by cascade while anonymise keeps the user row
// (`cascadeOnlyOps()`).
// A new `@db.Text` column about a person belongs in BOTH lists — here and in
// the sanitize-db header — or in this block with its reason. Since #2098 that
// is enforced: `npm run check:erasure-coverage` fails on a free-text column
// with no decision in scripts/check-erasure-coverage.mjs — and since #4572 also
// on a short column whose name says it holds a person, and on a table that
// cascades from `User` which anonymise neither touches nor explains.
//
// Emptying rather than nulling is forced by the schema: `Message.body`,
// `SupportMessage.body`, `PersonalNote.body`, `RelationNote.body` and
// `InteractionLog.notes` are all required columns, and an empty body is an
// already-reachable, already-rendered state on every one of those surfaces
// (an attachment-only support message, a tombstoned chat message). No schema
// change — nothing here adds a column.
const ERASED_TITLE = '—';

function scrubFreeTextOps(userId: string, now: Date): Prisma.PrismaPromise<unknown>[] {
  // Relations whose subject this person is. Nested filters (not a pre-read list
  // of ids) so every statement stays inside the caller's $transaction.
  const asSubject = { relation: { menteeId: userId } };
  // A meeting is about this person when it hangs off their relation
  // (`asSubject`), or off a DIRECT (1:1) conversation they are in (#1051 made
  // the second shape legal).
  const directMeeting = { conversation: { type: 'DIRECT' as const, participants: { some: { userId } } } };
  return [
    // ── Content the person WROTE → tombstone ────────────────────────────────
    // Attachments first: once the message row is masked there is no way back to
    // its bytes, and `MessageAttachment` is reached only through the message.
    prisma.messageAttachment.deleteMany({ where: { message: { senderId: userId } } }),
    // Safeguarding flags on their messages (#2056): the flag points at text that
    // is emptied on the next line, and it names the person as its subject. An
    // escalated case belongs in the institution's own case file, not here.
    prisma.safeguardingFlag.deleteMany({ where: { message: { senderId: userId } } }),
    // `Message.senderId` has NO foreign key to `User` (see prisma/schema.prisma
    // — the model declares `relation`, `conversation`, `attachments`,
    // `hiddenFor` and `reactions`, but no `sender`), so a hard delete does not
    // cascade here either: a conversation-layer message (`relationId: null`)
    // outlives the account entirely. Already-tombstoned rows keep their own
    // timestamp — re-stamping would rewrite when the sender deleted it.
    prisma.message.updateMany({
      where: { senderId: userId, deletedForEveryoneAt: null },
      data: { body: '', deletedForEveryoneAt: now },
    }),
    prisma.supportAttachment.deleteMany({ where: { message: { senderId: userId } } }),
    prisma.supportMessage.updateMany({ where: { senderId: userId }, data: { body: '' } }),
    prisma.supportTicket.updateMany({ where: { requesterId: userId }, data: { subject: null } }),
    // Their in-app bug reports (#3130): their words and a picture of their
    // screen, theirs alone — deleted (the files cascade), not emptied.
    prisma.supportReport.deleteMany({ where: { userId } }),
    // The person's own private notes: theirs alone, so deleted rather than kept
    // as an empty row. (A hard delete cascades these; anonymise does not.)
    prisma.personalNote.deleteMany({ where: { userId } }),
    // Their own canned replies (#2098): their wording, theirs alone. Org-wide
    // templates they merely created (`createdById`) are the org's and stay.
    prisma.messageTemplate.deleteMany({ where: { ownerId: userId } }),
    // The mentee's own words in their self-serve mentorship request, and the
    // reason they gave when asking for a different mentor (#2098).
    // `cancelReason` (#1775) is what an admin wrote ABOUT this person's request — scrubbed with the rest.
    prisma.mentorshipRequest.updateMany({
      where: { menteeId: userId },
      data: { message: null, rematchNote: null, cancelReason: null, targetPosition: null, preferredField: null },
    }),
    // A mentor's own words in a Mentor Offer (#1809), written to a mentee: about
    // the mentee when the mentee is erased, the mentor's text when the mentor is.
    prisma.mentorOffer.updateMany({ where: { OR: [{ mentorId: userId }, { menteeId: userId }] }, data: { message: null } }),
    // Their own bell. A hard delete cascades it; anonymise used to keep every
    // rendered sentence ("Ayşe sent you a message", with the link) under a row
    // that claimed to be anonymous. Theirs alone, so deleted (#2106).
    prisma.notification.deleteMany({ where: { userId } }),
    // What they asked their mentor, and what they wrote on a project join
    // request (the decider's note on it is about them, so it goes too).
    prisma.mentorQuestion.updateMany({ where: { askedById: userId }, data: { question: '' } }),
    prisma.meetingRequest.updateMany({ where: { requestedById: userId }, data: { topic: '' } }),
    prisma.projectJoinRequest.updateMany({ where: { userId }, data: { message: null, decisionNote: null } }),
    // Their words as an AUTHOR, whoever the subject: an evaluation comment and
    // the excerpt that would be quoted from it, a mentor's answer, a weekly
    // report review. The scores and dates stay — the counterpart's record keeps
    // its shape, only the prose written by the erased person goes.
    prisma.evaluation.updateMany({ where: { authorId: userId }, data: { comment: null, publicExcerpt: null } }),
    prisma.mentorQuestion.updateMany({ where: { relation: { mentorId: userId } }, data: { answer: null } }),
    prisma.weeklyReport.updateMany({ where: { reviewedById: userId }, data: { mentorComment: null } }),

    // ── Content written ABOUT the person → scrub, keep the row ──────────────
    prisma.interactionLog.updateMany({ where: asSubject, data: { notes: '', subject: null } }),
    prisma.relationNote.updateMany({ where: asSubject, data: { body: '' } }),
    // The administration's notes are about nobody else: the rows go.
    prisma.personNote.deleteMany({ where: { userId } }),
    // The pair's shared minutes (#1847) are about the mentee as much as the
    // mentor's private note is — body and every kept revision.
    prisma.sessionNote.updateMany({ where: asSubject, data: { body: '' } }),
    prisma.sessionNoteRevision.updateMany({ where: { note: asSubject }, data: { body: '' } }),
    // A thank-you (#1868) is prose about its recipient written by its sender:
    // the words go either way, the dated row stays.
    prisma.kudo.updateMany({ where: { OR: [{ senderId: userId }, { recipientId: userId }] }, data: { reason: '' } }),
    prisma.personalNote.updateMany({
      where: { OR: [{ meeting: asSubject }, { meeting: directMeeting }] },
      data: { body: '' },
    }),
    // The rest of the per-person inventory in scripts/sanitize-db.mjs (#2106).
    // Required columns are emptied, optional ones nulled; every date, status,
    // score and type stays. Most of these cascade on a hard delete (through the
    // relation or the user) and all of them survived anonymise — the gentler
    // mode the account page offers.
    prisma.evaluation.updateMany({
      where: { OR: [{ relation: { menteeId: userId } }, { subjectId: userId }] },
      data: { comment: null, publicExcerpt: null },
    }),
    prisma.weeklyReport.updateMany({ where: asSubject, data: { summary: '', blockers: null, mentorComment: null } }),
    prisma.mentorQuestion.updateMany({ where: asSubject, data: { question: '', answer: null } }),
    prisma.meetingRequest.updateMany({ where: asSubject, data: { topic: '' } }),
    // A meeting title often names the person ("Mock interview with Ayşe"), and
    // a cancel reason is free text about the same meeting. Only meetings that
    // are ABOUT them — their relation, or a 1:1 they were in; a project or
    // group meeting they attended is about the meeting.
    prisma.meeting.updateMany({
      where: { OR: [asSubject, directMeeting] },
      data: { title: '', cancelReason: null },
    }),
    // …and a recurring 1:1 with them (#4572): its title, and no further
    // occurrence. On a hard delete the series loses its relation (SetNull) and
    // would have gone on naming them.
    prisma.meetingSeries.updateMany({ where: asSubject, data: { title: ERASED_TITLE, active: false } }),
    // A goal's title is the person's aim in their own words (#4572). A dash, not
    // an empty string: the pair's list still shows that there was one.
    prisma.goal.updateMany({ where: asSubject, data: { title: ERASED_TITLE, description: null, successCriteria: null } }),
    // The frozen letter names them and states their pay; the click-to-accept
    // record is their IP and browser (#1857).
    prisma.offer.updateMany({
      where: asSubject,
      data: {
        compensationNote: null, equityNote: null, declineNote: null, letterSnapshot: null, acceptedIp: null, acceptedUserAgent: null,
      },
    }),
    prisma.statusChange.updateMany({ where: asSubject, data: { reasonNote: null } }),
    prisma.relationLifecycleEvent.updateMany({ where: asSubject, data: { reasonNote: null } }),
    // The owner's follow-up lines about them (#3819): the dates stay, the prose goes.
    prisma.followUpEvent.updateMany({ where: asSubject, data: { fromNote: null, toNote: null } }),
    // …and the screenshots beside those lines (#3931): an image of a screen about them can hold anything, so it goes.
    prisma.followUpImage.deleteMany({ where: asSubject }),
    // The pair's agreed next steps (#1795): prose about the pairing whose subject they are.
    // …and the owner's current follow-up line (#4572): its history was emptied, the live one was not.
    prisma.mentorshipRelation.updateMany({ where: { menteeId: userId }, data: { closurePlan: null, nextActionNote: null } }),
    prisma.companyInterest.updateMany({ where: { menteeId: userId }, data: { note: null } }),
    // The fit sentence (#2042) is prose about the candidate; the score, the
    // breakdown and the rule-set version stay — they are the explainability record.
    prisma.requisitionFit.updateMany({ where: { menteeId: userId }, data: { reason: null, reasonSource: null } }),
    prisma.interviewRequest.updateMany({
      where: { menteeId: userId },
      data: { note: null, declineNote: null, cancelReason: null },
    }),
    // Free text added to the schema after #2106 (#2098). Same split as above:
    // the person's own words wherever they wrote them, the prose written about
    // them on the rows whose subject they are; every stage, date and score stays.
    //   - their answers to a free-text survey question (an ANONYMOUS response
    //     has no respondent and is not theirs to find). `respondentId` is
    //     SetNull, so on a hard delete these outlived the account.
    prisma.surveyAnswer.updateMany({ where: { response: { respondentId: userId } }, data: { text: null } }),
    //   - meeting feedback: what they wrote, and what the other side wrote
    //     about a meeting that is about them.
    prisma.meetingFeedback.updateMany({
      where: { OR: [{ raterId: userId }, { meeting: { OR: [asSubject, directMeeting] } }] },
      data: { note: null },
    }),
    //   - the hiring rows (#1828): their cover note, the disposition note and
    //     every stage-change note on their applications.
    prisma.application.updateMany({
      where: { menteeId: userId },
      data: { coverNote: null, dispositionNote: null, screeningAnswers: Prisma.DbNull },
    }),
    prisma.applicationEvent.updateMany({ where: { application: { menteeId: userId } }, data: { note: null } }),
    //   - a company's first message to them, a matching decision's reason and
    //     a placement note — each about them as the candidate.
    prisma.candidateOutreach.updateMany({ where: { menteeId: userId }, data: { firstMessage: null } }),
    prisma.matchFeedback.updateMany({ where: { menteeId: userId }, data: { reasonNote: null } }),
    prisma.placement.updateMany({ where: { menteeId: userId }, data: { note: null } }),
    //   - the matching round's proposal note and the recorded match decision's
    //     "why this mentor" (#1793): prose about a pairing, so it goes when
    //     either side of the pair is erased; the proposal and decision rows,
    //     their state and scores stay.
    prisma.matchProposal.updateMany({ where: { OR: [{ menteeId: userId }, { mentorId: userId }] }, data: { note: null } }),
    prisma.matchDecision.updateMany({ where: { OR: [{ menteeId: userId }, { mentorId: userId }] }, data: { note: null } }),
    //   - the session agenda of their relation (required column → emptied).
    prisma.sessionAgendaItem.updateMany({ where: { agenda: asSubject }, data: { text: '' } }),
    // Short text columns no `@db.Text` guard ever saw (#4572):
    //   - why they were absent, on the attendance record;
    prisma.meetingAttendance.updateMany({ where: { userId }, data: { note: null } }),
    //   - the title of their interview panel, which usually is their name;
    prisma.interviewPanel.updateMany({ where: { subjectId: userId }, data: { title: null } }),
    //   - what they wrote when reviewing somebody's document;
    prisma.documentReview.updateMany({ where: { reviewerId: userId }, data: { note: null } }),
    //   - the to-dos that came out of a session or a goal of theirs, and their
    //     own to-do list (no project). `assigneeId`/`createdById` are SetNull,
    //     so on a hard delete those outlived the account with nobody to read
    //     them. A to-do on a shared PROJECT is the team's work item and stays.
    prisma.projectTask.updateMany({
      where: { OR: [{ goal: asSubject }, { minutesItem: { note: asSubject } }] },
      data: { title: ERASED_TITLE },
    }),
    prisma.sessionNoteActionItem.updateMany({ where: { note: asSubject }, data: { text: '' } }),
    prisma.projectTask.deleteMany({
      where: { projectId: null, OR: [{ assigneeId: userId }, { assigneeId: null, createdById: userId }] },
    }),
  ];
}

/**
 * Rows a HARD delete removes through `onDelete: Cascade` and an anonymised
 * account therefore kept (#4572): the user row survives, so no cascade ever
 * runs. Each is about the person or opens something in their name.
 * `npm run check:erasure-coverage` compares this with the schema: a new table
 * that cascades from `User` needs an op in this file or a reason there.
 */
function cascadeOnlyOps(userId: string): Prisma.PrismaPromise<unknown>[] {
  return [
    // What they answered: the org's own profile questions and custom fields,
    // and the transcript of their practice interviews.
    prisma.formResponse.deleteMany({ where: { userId } }),
    prisma.userAttributeValue.deleteMany({ where: { userId } }),
    prisma.practiceSession.deleteMany({ where: { userId } }),
    // Where they went in the app (only ever recorded with their consent).
    prisma.pageView.deleteMany({ where: { userId } }),
    // Their devices: a push would still have reached the person's phone.
    prisma.pushSubscription.deleteMany({ where: { userId } }),
    prisma.nativePushToken.deleteMany({ where: { userId } }),
    // Every other door that is a row: mail links, recovery codes, and the
    // short-lived grants a sign-in leaves behind.
    prisma.loginLinkToken.deleteMany({ where: { userId } }),
    prisma.emailVerificationToken.deleteMany({ where: { userId } }),
    prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } }),
    prisma.ssoLoginGrant.deleteMany({ where: { userId } }),
    prisma.chatLoginGrant.deleteMany({ where: { userId } }),
    prisma.sessionRefreshGrant.deleteMany({ where: { userId } }),
    // What they wrote to mentees and had not been sent yet.
    prisma.plannedEmail.deleteMany({ where: { senderId: userId } }),
    // Their own saved filters and scheduled reports.
    prisma.savedView.deleteMany({ where: { createdById: userId } }),
    prisma.reportSubscription.deleteMany({ where: { recipientUserId: userId } }),
  ];
}

/**
 * The person's org's open-text summaries (#2046): subject-less artefacts that
 * may quote what they wrote. A cache, so it is wiped rather than scrubbed.
 */
async function openTextArtifactOps(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true } });
  if (!user) return [];
  const orgId = user.orgId ?? (await defaultOrgId());
  return [prisma.aiArtifact.deleteMany({ where: { orgId, subjectUserId: null, taskId: { in: [...OPEN_TEXT_TASKS] } } })];
}

/**
 * An affiliate partner's payout details (IBAN, account holder) are KEPT by an
 * erasure, for the bookkeeping duty (#2098). This stamp is when the account
 * went; the `affiliatePayoutDetails` retention entry clears the details ten
 * years after the end of the year of the last of this, the termination and
 * the last payout (src/lib/erasureRetentionRule.ts). The first erasure wins.
 */
function affiliatePayoutStampOp(userId: string) {
  return prisma.affiliatePartner.updateMany({
    where: { userId, accountErasedAt: null },
    data: { accountErasedAt: new Date() },
  });
}

export async function hardDeleteUser(userId: string): Promise<void> {
  await forgetEmailLog(userId);
  // Built while the row — and with it the address and the org — still exists.
  const companyContact = await companyContactOps(userId);
  const openText = await openTextArtifactOps(userId);
  const rosterLog = await rosterLogOps(userId);
  const mentorApplication = await mentorApplicationOps(userId);
  // BEFORE the relations go: deleting a relation cascades to its meetings, and
  // `PersonalNote.meetingId` is SetNull — so a note taken in this person's
  // meeting would survive with its text intact and its only link to them
  // nulled, unreachable by any later query (#2052). One $transaction so a
  // partial scrub cannot happen; the deletes below keep their existing failure
  // mode (an FK that neither cascades nor is detached).
  await prisma.$transaction([
    ...scrubFreeTextOps(userId, new Date()),
    // Before the delete SetNulls `AffiliatePartner.userId` and the row stops
    // pointing at anyone (#2098) — see affiliatePayoutStampOp().
    affiliatePayoutStampOp(userId),
    ...companyContact,
    ...openText,
    ...rosterLog,
    ...mentorApplication,
  ]);
  await prisma.mentorshipRelation.deleteMany({ where: { OR: [{ mentorId: userId }, { menteeId: userId }] } });
  await prisma.statusChange.deleteMany({ where: { changedById: userId } });
  await prisma.relationLifecycleEvent.deleteMany({ where: { changedById: userId } });
  // Optional references without a DB-level cascade (FK restrict) would abort
  // the delete instead of cascading — and the rows themselves belong to the
  // org, not to the user, so they are detached rather than deleted. Without
  // this, deleting a mentor who owns a project or an admin who is assigned a
  // support ticket failed with an opaque FK error.
  await prisma.supportTicket.updateMany({ where: { assignedAdminId: userId }, data: { assignedAdminId: null } });
  await prisma.mentorshipRequest.updateMany({ where: { decidedById: userId }, data: { decidedById: null } });
  await prisma.mentorshipRequest.updateMany({ where: { cancelledById: userId }, data: { cancelledById: null } });
  await prisma.project.updateMany({ where: { ownerUserId: userId }, data: { ownerUserId: null } });
  // Revoked at Google first (#2098): the cascade would drop our copy of the
  // token but leave the grant live on the person's Google account.
  await disconnectGoogleCalendar(userId);
  // And a Microsoft 365 connection (#1991): its tokens forgotten here too.
  await disconnectMicrosoftCalendar(userId);
  await prisma.user.delete({ where: { id: userId } });
}

export async function anonymizeUser(userId: string): Promise<void> {
  // Before the address is rewritten to erased-*@erased.local below, or the log
  // keeps the real one forever. The company-side ops are matched on that same
  // address, so they are built here too — and run inside the transaction that
  // rewrites it, so the two cannot come apart (#2434).
  await forgetEmailLog(userId);
  const companyContact = await companyContactOps(userId);
  const openText = await openTextArtifactOps(userId);
  const rosterLog = await rosterLogOps(userId);
  const mentorApplication = await mentorApplicationOps(userId);
  await prisma.$transaction([
    ...openText,
    ...rosterLog,
    ...mentorApplication,
    // The browsers they signed in from (#1717): user-agent and last IP. A hard
    // delete cascades them; anonymise keeps the user row, so they went nowhere
    // until the housekeeping purge (#2098).
    prisma.signInDevice.deleteMany({ where: { userId } }),
    // Who they are in a chat workspace (#1937): a chat member id and display
    // name. A hard delete cascades them; anonymise keeps the user row, and a
    // linked identity would keep delivering to a person who is gone.
    prisma.chatIdentity.deleteMany({ where: { userId } }),
    // Social sign-in identities (#1962): a provider subject and an address. An
    // anonymised account must not be reachable through Google any more either.
    prisma.userIdentity.deleteMany({ where: { userId } }),
    // The remember-me rows carry the same two columns. They are revoked below
    // (outside this transaction, through the one revoker), not deleted: a
    // revoked row is what turns a replayed cookie into a refusal.
    prisma.trustedDevice.updateMany({ where: { userId }, data: { userAgent: null, lastIp: null, label: null } }),
    // Remove uploaded file bytes; anonymize doesn't need the CV/photo to remain.
    prisma.cvFile.deleteMany({ where: { userId } }),
    // What an AI wrote about the person (#2044): the row stays, the person's
    // data does not. A hard delete takes these with the cascade.
    prisma.aiArtifact.deleteMany({ where: { subjectUserId: userId } }),
    // Their fit scores against requisitions (#2042): a breakdown of them and a
    // written sentence about them. A hard delete cascades these; the record of
    // a ranking about a person who is gone explains nothing to anyone.
    prisma.requisitionFit.deleteMany({ where: { menteeId: userId } }),
    prisma.avatarFile.deleteMany({ where: { userId } }),
    prisma.document.deleteMany({ where: { ownerId: userId } }),
    // The canonical twin of `skills`/`skillLevels` below (#1818/#1822): the
    // rows carry the levels, and their history goes with them by cascade.
    prisma.userSkill.deleteMany({ where: { userId } }),
    // Their profile digest (#2038): a summary written about them, from their
    // own words. A hard delete cascades it.
    prisma.profileDigest.deleteMany({ where: { userId } }),
    ...cascadeOnlyOps(userId),
    // Every free-text surface outside the User row — see scrubFreeTextOps. This
    // is the half that used to be missing: the row claimed to be anonymous
    // while the person's messages, their support thread and the notes written
    // about them sat untouched next to it.
    ...scrubFreeTextOps(userId, new Date()),
    // The enquiry they sent and the company they are the contact of: the
    // person goes, the company and its history stay.
    ...companyContact,
    affiliatePayoutStampOp(userId),
    // Revoke consents — nothing left to process on their behalf.
    prisma.userConsent.updateMany({ where: { userId }, data: { revokedAt: new Date() } }),
    // And any outstanding password link. A hard delete takes these through the
    // cascade; anonymise keeps the row, so a live SET_INITIAL token (7-day TTL,
    // and every /apply account is issued one — #1780) would still set a
    // password on the account that was just erased. `/api/auth/reset` checks
    // only the token's own validity, not the state of the user behind it.
    prisma.passwordResetToken.deleteMany({ where: { userId } }),
    // The row survives, so the FK's SetNull never fires: an erased person
    // looks after no account (#4162).
    prisma.company.updateMany({ where: { accountOwnerId: userId }, data: { accountOwnerId: null } }),
    prisma.user.update({
      where: { id: userId },
      data: {
        fullName: 'Erased candidate',
        email: erasedAddress(userId),
        phone: null,
        whatsapp: null,
        city: null,
        // country and referralSource sit on the very row this rewrites and are
        // as identifying as the rest of it (scripts/sanitize-db.mjs treats all
        // three as PII); they were simply missed.
        country: null,
        referralSource: null,
        // Same row, missed the same way (#4572): a personal video room, the
        // languages and the year, and the reason a photo or SSO sync failed.
        personalMeetingUrl: null,
        languages: [],
        graduationYear: null,
        ssoPhotoUrlHash: null,
        ssoSyncError: null,
        // Credentials of a person who is gone. The calendar feed URL is a
        // bearer token that asks for no session, so `isActive: false` alone
        // left it answering; the password hash and the TOTP secret open nothing
        // any more and are still theirs.
        icsFeedToken: null,
        password: ERASED_NO_LOGIN_PASSWORD,
        twoFactorEnabled: false,
        twoFactorSecret: null,
        lastTotpStep: null,
        notificationPrefs: Prisma.DbNull,
        // `externalId` stays on purpose: it is the tombstone that stops the next
        // roster feed from writing the person back (src/lib/rosterIngest.ts).
        birthDate: null,
        university: null,
        department: null,
        bio: null,
        displayName: null,
        avatarUrl: null,
        cvUrl: null,
        linkedinUrl: null,
        githubUrl: null,
        portfolioUrl: null,
        interests: null,
        targetPosition: null,
        // Free text an admin wrote about this person ("call them in September,
        // they said …"). The re-engagement promise is void once the account is
        // erased, so the note goes with it.
        reEngageNote: null,
        // The admin's bench reason (#1778) is prose about them.
        benchedReason: null,
        referralCode: null,
        // Who switched the account off. A roster feed reactivates what a feed
        // deactivated (rosterIngestStore.ts); after an erasure nobody does.
        deactivatedBy: null,
        skills: [],
        skillLevels: {},
        publicProfile: false,
        isActive: false,
        // An erased account must not keep a live session. `isActive` is only
        // read at sign-in, so without this cutoff the person whose data was
        // just scrubbed stayed signed in on their existing 12-hour JWT — and
        // browsing an anonymized profile of themselves. lib/auth.ts rejects
        // every token minted before this instant on its next request.
        sessionsValidFrom: new Date(),
      },
    }),
  ]);
  // And the remembered devices, or one of them silently mints a new session
  // moments later (docs/remember-me.md). A hard delete needs no equivalent:
  // TrustedDevice cascades with the user row.
  await revokeAllTrustedDevices(userId);
  // And the calendar grant (#2098): anonymise keeps the user row, so nothing
  // cascaded it — an erased account kept OAuth tokens to the person's own
  // Google calendar. Revoked at Google, then forgotten here.
  await disconnectGoogleCalendar(userId);
  // And a Microsoft 365 connection (#1991): its tokens forgotten here too.
  await disconnectMicrosoftCalendar(userId);
}
