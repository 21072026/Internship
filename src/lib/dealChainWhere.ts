// One deal, one row (#4274). A hand-over closes a relation and opens a successor
// on the same stage (`previousRelationId`), so the closed predecessor keeps
// that stage forever. A report that counts relations has to pick ONE link of
// such a chain, or every handed-over record counts twice.
//
// A win-back also links to its predecessor, but it IS a new journey (#2845,
// `cutChurnLinks()` in funnelKpi.ts): there both links count.
//
// Pure `where` fragments. AND them with the caller's own filter and tenant.

const CHURNED = 'ENDED_CHURNED';

/** The newest link of each chain: where the deal stands TODAY. For counts by current stage. */
export const CURRENT_LINK_WHERE = {
  OR: [{ nextRelations: { none: {} } }, { lifecycleState: CHURNED }],
};

/** The first link of each chain: when the deal BEGAN. For counts of new records. */
export const FIRST_LINK_WHERE = {
  OR: [{ previousRelationId: null }, { previousRelation: { is: { lifecycleState: CHURNED } } }],
};
