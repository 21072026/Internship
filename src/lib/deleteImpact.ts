// What deleting a record would cost, per model (#2441, extended in #4810).
//
// Read off `prisma/schema.prisma`, not a policy of its own: a relation declared
// `onDelete: Cascade` disappears with the record, an optional one survives with
// its link emptied. `scripts/test/delete-impact.test.mjs` compares these lists
// with the schema, so a new relation has to be named here or put in
// `UNNAMED_RELATIONS` with its reason. Every key has a label in the
// `deleteImpact.labels` dictionary block.

export interface ImpactLists {
  /** Deleted by the database together with the record. */
  cascade: readonly string[];
  /** Kept, without its link to the record. */
  detach: readonly string[];
}

export interface DeleteImpact {
  cascade: Record<string, number>;
  detach: Record<string, number>;
}

export const DELETE_IMPACT = {
  Company: {
    cascade: [
      'contacts', 'needs', 'requisitions', 'applications', 'interests', 'interviewRequests', 'candidateOutreach',
      'accountNotes', 'channels', 'contactPermissions', 'postRecipients', 'entitlements', 'needAlerts', 'apiKeys', 'webhooks',
    ],
    detach: ['mentorships', 'projects', 'offers', 'placements', 'users', 'fromInquiries', 'todos'],
  },
  Cohort: {
    cascade: ['steps', 'eligibilityRules', 'stageSlas', 'settings', 'adminScopeGrants'],
    detach: ['relations', 'events', 'programCosts', 'matchRounds', 'mentorshipRequests'],
  },
  Project: {
    // A recurring meeting keeps its row but is switched off by the delete route.
    cascade: ['tasks', 'taskTemplates', 'members', 'meetings', 'meetingSeries', 'joinRequests'],
    detach: ['relations', 'conversations'],
  },
  Source: { cascade: ['apiKeys', 'webhooks'], detach: ['users'] },
} as const satisfies Record<string, ImpactLists>;

/** Relations the dialog leaves out, and why. */
export const UNNAMED_RELATIONS: Record<string, string> = {
  'Company.memberships': 'the seat of a company login, which `users` already counts',
  'Company.usage': 'a monthly usage counter, not something a person entered',
  'Company.externalProfiles': 'the technical link to an upstream record',
  'Company.adminScopeGrants': 'an access grant that only makes sense with the company',
  'Company.attributeValues': 'fields of the company itself',
  'Company.tags': 'a label on the company; the tag itself stays',
  'Company.logo': 'part of the company itself',
};

/** The `_count` select for both lists. */
export function impactSelect(lists: ImpactLists): Record<string, true | { where: { active: true } }> {
  return Object.fromEntries(
    // A recurring meeting that was already called off is nothing to lose.
    [...lists.cascade, ...lists.detach].map((key) => [key, key === 'meetingSeries' ? { where: { active: true as const } } : (true as const)]),
  );
}

/** Only what is there: a dialog that lists "0 offers" hides the lines that matter. */
export function impactOf(lists: ImpactLists, counts: Record<string, number>): DeleteImpact {
  const pick = (keys: readonly string[]) =>
    Object.fromEntries(keys.map((key) => [key, counts[key] ?? 0] as const).filter(([, n]) => n > 0));
  return { cascade: pick(lists.cascade), detach: pick(lists.detach) };
}
