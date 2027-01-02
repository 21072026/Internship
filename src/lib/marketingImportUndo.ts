import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { hardDeleteUser } from '@/lib/accountErasure';
import { logger } from '@/lib/logger';
import { NO_LOGIN_PASSWORD } from '@/lib/menteeAccount';

// Takes back the accounts a marketing import has just ADDED (docs/marketing-import.md).
// Only what the import's own writer puts there may hang on an account: the lead and its
// funnel record, contacts, channels, notes and the e-mail row with no permission. Anything
// else, or anything written later than the account itself, means somebody works with it, and
// it stays. What the import changed on an account that existed before is not taken back.

const WINDOW_MS = 24 * 60 * 60 * 1000;
/** An account and its people, notes and contacts are written a moment apart. */
const SAME_WRITE_MS = 5_000;

const none = { none: {} };

/** A funnel record as `placeOnFunnel()` leaves it; its value and first follow-up line are its own. */
const UNTOUCHED_RELATION = {
  interactions: none, statusChanges: none, lifecycleEvents: none, followUpImages: none, agreementAcceptances: none,
  slaBreaches: none, meetings: none, attendance: none, messages: none, evaluations: none, goals: none, tasks: none,
  sessionAgendas: none, sessionNotes: none, meetingRequests: none, questions: none, relationNotes: none, kudos: none,
  offers: none, weeklyReports: none, trialReminders: none, placement: { is: null }, participants: none,
  rematchRequests: none, nextRelations: none, meetingSeries: none,
} satisfies Prisma.MentorshipRelationWhereInput;

/** A lead the import created: nobody signs in to it, nobody wrote about it. */
const UNTOUCHED_LEAD = {
  role: 'MENTEE', password: NO_LOGIN_PASSWORD, lastLoginAt: null, applications: none, notesAboutMe: none, documents: none,
  companyInterests: none, interviewRequests: none, attributeValues: none, passwordResetTokens: none, referredUsers: none,
  supportTickets: none, eventRegistrations: none, formResponses: none, surveyResponses: none, plannedEmails: none,
} satisfies Prisma.UserWhereInput;

const UNTOUCHED_COMPANY = {
  archivedAt: null, createdBySource: null,
  needs: none, candidateOutreach: none, memberships: none, projects: none, interests: none, entitlements: none,
  needAlerts: none, offers: none, requisitions: none, interviewRequests: none, applications: none, placements: none,
  fromInquiries: none, usage: none, postRecipients: none, tags: none, attributeValues: none, todos: none,
  externalProfiles: none, adminScopeGrants: none, apiKeys: none, webhooks: none, logo: { is: null },
  contactPermissions: { none: { OR: [{ basis: { not: 'NONE' } }, { revokedAt: { not: null } }] } },
  users: { every: UNTOUCHED_LEAD },
  mentorships: { every: UNTOUCHED_RELATION },
} satisfies Prisma.CompanyWhereInput;

/** Removes the untouched ones of `ids` with their leads; answers how many went. `scope` is the caller's tenant filter. */
export async function undoMarketingAccounts(ids: string[], scope: (where: Prisma.CompanyWhereInput) => Prisma.CompanyWhereInput): Promise<number> {
  const found = await prisma.company.findMany({
    where: scope({ ...UNTOUCHED_COMPANY, id: { in: ids }, createdAt: { gte: new Date(Date.now() - WINDOW_MS) } }),
    select: {
      id: true, createdAt: true, updatedAt: true,
      contacts: { select: { createdAt: true, updatedAt: true } },
      channels: { select: { createdAt: true, updatedAt: true } },
      accountNotes: { select: { createdAt: true } },
      mentorships: { select: { menteeId: true, updatedAt: true, value: { select: { updatedAt: true } }, followUpEvents: { select: { createdAt: true } } } },
      users: {
        select: { id: true, createdAt: true, updatedAt: true, menteeRelations: { select: { companyId: true } } },
      },
    },
  });

  let removed = 0;
  for (const company of found) {
    const end = company.createdAt.getTime() + SAME_WRITE_MS;
    const leads = new Set(company.users.map((u) => u.id));
    const written = [
      company.updatedAt,
      ...[...company.contacts, ...company.channels, ...company.users].flatMap((r) => [r.createdAt, r.updatedAt]),
      ...company.accountNotes.map((n) => n.createdAt),
      ...company.mentorships.flatMap((m) => [m.updatedAt, ...(m.value ? [m.value.updatedAt] : []), ...m.followUpEvents.map((e) => e.createdAt)]),
    ];
    // A lead that was there before the import, or is on another company's record too, is not ours to remove.
    const ours =
      company.users.every((u) => u.createdAt >= new Date(company.createdAt.getTime() - SAME_WRITE_MS) && u.menteeRelations.every((r) => r.companyId === company.id)) &&
      company.mentorships.every((m) => leads.has(m.menteeId));
    if (!ours || written.some((at) => at.getTime() > end)) continue;
    try {
      for (const lead of company.users) await hardDeleteUser(lead.id);
      await prisma.company.delete({ where: { id: company.id } });
      removed += 1;
    } catch (error) {
      // Something else refers to it by now, so it is not untouched.
      logger.error('Import undo failed for an account', { error });
    }
  }
  return removed;
}
