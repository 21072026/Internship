/**
 * Declarative role × endpoint read matrix (#899).
 *
 * The 2026-07 audit's most serious finding — COMPANY and SOURCE reading every
 * mentee's interaction log — was found by hand, and it survived a *closed* RBAC
 * epic (#278) because nothing executable said "this role must not see that".
 * This table is that statement.
 *
 * ⚠️ Checking the status code is not enough. The leak returned `200` on every
 * request; it lived in the rows. So an `'own'` cell asserts that **every row
 * that came back belongs to the caller**, via the `ownership` predicate.
 *
 * The prose version, and what to do when adding a role, live in
 * `docs/role-access-matrix.md`. Keep the two in step.
 */

export type Role = 'ADMIN' | 'MENTOR' | 'MENTEE' | 'COMPANY' | 'SOURCE';

/**
 * - `all`  — sees the whole tenant, by design.
 * - `own`  — may see rows, but only rows `ownership` accepts.
 * - `deny` — must be refused (401/403).
 */
export type Expectation = 'all' | 'own' | 'deny';

export interface MatrixUser {
  id: string;
  role: Role;
  companyId?: string | null;
  sourceId?: string | null;
  /**
   * Companies reachable through a relation this user is named in — the seeded
   * ground truth for MENTOR's company cells. A company row does not say which
   * relations point at it, so the spec fills this from what it created rather
   * than trusting the response to describe itself (same idea as SOURCE).
   */
  relationCompanyIds?: string[];
}

/**
 * Where the spec substitutes the seeded company ids. An entry whose `path`
 * carries it is probed TWICE — once with the caller's own company, once with
 * the foreign one — and the `ownership` predicate decides, per probe, whether
 * the expected answer is 200 (in scope) or 404 (outside a defined scope).
 */
export const COMPANY_ID_PARAM = ':companyId';

export interface MatrixEntry {
  path: string;
  /** Key in the JSON response holding the array of rows (or the one row, see `single`). */
  collection: string;
  /**
   * The response holds ONE row under `collection`, not an array (a detail
   * route). For an `own` cell the spec then expects **200** when `ownership`
   * accepts the probed id and **404** when it does not — never 403, which is
   * reserved for a role whose scope is UNDEFINED (`deny`). That split is the
   * repo convention documented in `src/lib/authzScope.ts` and
   * `docs/role-access-matrix.md`, not something this fixture invents.
   */
  single?: boolean;
  expect: Record<Role, Expectation>;
  /** True when `row` legitimately belongs to `user`. Only consulted for `own`. */
  ownership: (row: Record<string, unknown>, user: MatrixUser) => boolean;
}

type Relation = {
  mentorId?: string;
  menteeId?: string;
  companyId?: string | null;
  mentee?: { id?: string; sourceId?: string | null };
};

function relationBelongsTo(rel: Relation | undefined, user: MatrixUser): boolean {
  if (!rel) return false;
  switch (user.role) {
    case 'MENTOR':
      return rel.mentorId === user.id;
    case 'MENTEE':
      return rel.menteeId === user.id;
    case 'COMPANY':
      return !!user.companyId && rel.companyId === user.companyId;
    case 'SOURCE':
      // The list payload doesn't carry the mentee's sourceId, so the spec
      // resolves ownership against the seeded set instead of guessing here.
      return false;
    default:
      return false;
  }
}

/**
 * A company row is the caller's when it is their own account (COMPANY) or is
 * reached through a relation they are named in (MENTOR). MENTEE and SOURCE
 * never own one: their cells are `deny`, so this is not consulted for them.
 */
function companyBelongsTo(row: { id?: string }, user: MatrixUser): boolean {
  if (!row.id) return false;
  switch (user.role) {
    case 'COMPANY':
      return !!user.companyId && row.id === user.companyId;
    case 'MENTOR':
      return (user.relationCompanyIds ?? []).includes(row.id);
    default:
      return false;
  }
}

export const MATRIX: MatrixEntry[] = [
  {
    path: '/api/mentorship',
    collection: 'relations',
    expect: { ADMIN: 'all', MENTOR: 'own', MENTEE: 'own', COMPANY: 'own', SOURCE: 'own' },
    ownership: (row, user) => relationBelongsTo(row as Relation, user),
  },
  {
    path: '/api/interactions',
    collection: 'interactions',
    expect: { ADMIN: 'all', MENTOR: 'own', MENTEE: 'own', COMPANY: 'own', SOURCE: 'own' },
    ownership: (row, user) => relationBelongsTo((row as { relation?: Relation }).relation, user),
  },
  {
    path: '/api/users',
    collection: 'users',
    // Admin-only listing; MENTOR gets a deliberately PII-free picker instead.
    expect: { ADMIN: 'all', MENTOR: 'all', MENTEE: 'deny', COMPANY: 'deny', SOURCE: 'deny' },
    ownership: () => true,
  },
  {
    // Needs `q` (a shorter query short-circuits to an empty result), so the
    // point of this row is the deny side: it is admin/mentor-only.
    path: '/api/search?q=matrix',
    collection: 'users',
    expect: { ADMIN: 'all', MENTOR: 'all', MENTEE: 'deny', COMPANY: 'deny', SOURCE: 'deny' },
    ownership: () => true,
  },
  {
    path: '/api/admin/analytics',
    collection: '',
    expect: { ADMIN: 'all', MENTOR: 'deny', MENTEE: 'deny', COMPANY: 'deny', SOURCE: 'deny' },
    ownership: () => true,
  },
  {
    // The closure report (#1795): the close-loop survey's answers, in
    // aggregate. Neither participant reads it — the other side's answer is
    // never read back to the person it is about — nor anyone but an admin.
    path: '/api/admin/analytics/closure',
    collection: '',
    expect: { ADMIN: 'all', MENTOR: 'deny', MENTEE: 'deny', COMPANY: 'deny', SOURCE: 'deny' },
    ownership: () => true,
  },
  {
    path: '/api/admin/activity',
    collection: 'items',
    expect: { ADMIN: 'all', MENTOR: 'deny', MENTEE: 'deny', COMPANY: 'deny', SOURCE: 'deny' },
    ownership: () => true,
  },
  {
    // The referrer picker's source list (#1296) — names only, and open to
    // MENTOR because the merged referrer field sits on screens mentors use.
    path: '/api/sources',
    collection: 'sources',
    expect: { ADMIN: 'all', MENTOR: 'all', MENTEE: 'deny', COMPANY: 'deny', SOURCE: 'deny' },
    ownership: () => true,
  },
  {
    path: '/api/source/mentees',
    collection: 'mentees',
    expect: { ADMIN: 'deny', MENTOR: 'deny', MENTEE: 'deny', COMPANY: 'deny', SOURCE: 'own' },
    ownership: () => true, // the route scopes to the caller's own source by construction
  },
  {
    // The company book (#2396/#2432). Until #2431 this answered every signed-in
    // role with every company in the tenant, contactEmail included — a 200 on
    // every request, so only the row check below could have caught it.
    // MENTEE/SOURCE have no company scope at all (docs/role-access-matrix.md
    // § MARKETING dikeyi) → 403 + an `authz.scope_denied` activity row.
    //
    // `all=1` since #2437 paged this route. The cell under test is "every row
    // returned belongs to the caller", and against a paged answer that claim
    // would only ever be checked over the first 24 rows — a leak surfacing on
    // page 2 would pass. The deny cells are unaffected: the scope refusal
    // happens before any query parameter is read.
    path: '/api/companies?all=1',
    collection: 'companies',
    expect: { ADMIN: 'all', MENTOR: 'own', MENTEE: 'deny', COMPANY: 'own', SOURCE: 'deny' },
    ownership: (row, user) => companyBelongsTo(row as { id?: string }, user),
  },
  {
    // The detail route, probed with the own AND the foreign company id. Scope
    // undefined (MENTEE/SOURCE) → 403 for both; id outside a defined scope
    // (the foreign company for MENTOR, both for an unassigned COMPANY) → 404,
    // indistinguishable from an id that does not exist.
    path: `/api/companies/${COMPANY_ID_PARAM}`,
    collection: 'company',
    single: true,
    expect: { ADMIN: 'all', MENTOR: 'own', MENTEE: 'deny', COMPANY: 'own', SOURCE: 'deny' },
    ownership: (row, user) => companyBelongsTo(row as { id?: string }, user),
  },
  {
    // One company, one JSON file (#2435). ADMIN-only: MENTOR and COMPANY may
    // READ a company, but no role other than the operator may take the whole
    // account book away in one file (the route header says why), so both of
    // their cells are `deny` here where the detail route above says `own`.
    // Probed with the own and the foreign id like the detail route; the file's
    // contents, the cross-org 404 and the audit row are pinned by
    // e2e/company-export.spec.ts.
    path: `/api/companies/${COMPANY_ID_PARAM}/export`,
    collection: 'company',
    single: true,
    expect: { ADMIN: 'all', MENTOR: 'deny', MENTEE: 'deny', COMPANY: 'deny', SOURCE: 'deny' },
    ownership: () => true,
  },
];

/**
 * Cross-TENANT rows (#2542). Everything above is one organization, so `all`
 * there means "the whole tenant" and says nothing about a second one. Since
 * the MARKETING vertical became a real tenant on the same database, "which
 * org" is a question every read has to answer — with MT_ENFORCE_ISOLATION off,
 * which is every deployment today. The spec seeds a foreign MARKETING org
 * (a mentee, an admin and a company) and probes each path below as every role:
 *
 * - `list`   — whatever the status, the body must not carry a foreign id (a
 *              200 that leaks is the whole failure mode, see the ⚠️ above).
 * - `detail` — never 200. A role allowed on the route gets 404, the same answer
 *              as an id that does not exist; the others keep their 401/403.
 *
 * Adding a tenant-held list or detail route an ADMIN can reach? Add it here.
 */
export const FOREIGN_USER_ID_PARAM = ':foreignUserId';
export const FOREIGN_COMPANY_ID_PARAM = ':foreignCompanyId';

export interface CrossTenantEntry {
  path: string;
  kind: 'list' | 'detail';
}

export const CROSS_TENANT: CrossTenantEntry[] = [
  { path: '/api/users', kind: 'list' },
  { path: '/api/users?role=MENTEE', kind: 'list' },
  { path: '/api/users?view=directory', kind: 'list' },
  { path: '/api/users?page=1&perPage=100', kind: 'list' },
  { path: '/api/candidates?all=1', kind: 'list' },
  { path: '/api/companies?all=1', kind: 'list' },
  { path: '/api/companies?all=1&sort=movement', kind: 'list' },
  { path: `/api/users/${FOREIGN_USER_ID_PARAM}`, kind: 'detail' },
  { path: `/api/users/${FOREIGN_USER_ID_PARAM}/activity`, kind: 'detail' },
  { path: `/api/companies/${FOREIGN_COMPANY_ID_PARAM}`, kind: 'detail' },
  { path: `/api/companies/${FOREIGN_COMPANY_ID_PARAM}/delete-impact`, kind: 'detail' },
  // Analytics and invitations (leak audit WP3/WP5): the payloads carry mentor,
  // mentee and inviter ids, so a foreign one in the body is the leak.
  { path: '/api/admin/analytics', kind: 'list' },
  { path: '/api/admin/analytics/funnel', kind: 'list' },
  { path: '/api/admin/analytics/aging', kind: 'list' },
  { path: '/api/admin/analytics/closure', kind: 'list' },
  { path: '/api/invite', kind: 'list' },
  { path: '/api/admin/invitations', kind: 'list' },
  // Relations, meetings and the calendar (#2542 follow-up): the ADMIN relation
  // scope and the meeting/calendar ADMIN branches were `{}`. The seeded foreign
  // mentee has no relation here, so these are regression tripwires on the
  // payload; e2e/tenant-isolation-relations.spec.ts seeds the rows and pins
  // them in both directions.
  { path: '/api/mentorship', kind: 'list' },
  { path: '/api/meetings', kind: 'list' },
  { path: '/api/calendar-events', kind: 'list' },
  { path: `/api/people/${FOREIGN_USER_ID_PARAM}/card`, kind: 'detail' },
  // Audit trail, support queue and content pools (cross-world isolation):
  // each carries user ids (actorId / requester.id / createdById) a leak would
  // expose. e2e/tenant-isolation-content.spec.ts covers them row by row.
  { path: '/api/admin/activity', kind: 'list' },
  { path: '/api/admin/support', kind: 'list' },
  { path: '/api/admin/message-templates', kind: 'list' },
  { path: '/api/admin/goal-templates', kind: 'list' },
  { path: '/api/message-templates', kind: 'list' },
];

/**
 * Cross-TENANT writes: opening a 1:1 chat with another tenant's user. The
 * admin door of canMessage() used to cross orgs (src/lib/messageAdminRule.ts):
 * org A's admin opened a chat with org B's user, wrote into it and was read.
 * Every role now gets the same 404 a non-existent id gets — never a 403 that
 * would confirm the id — and no conversation is created.
 */
export const CROSS_TENANT_WRITES: Array<{ method: 'POST'; path: string; body: Record<string, unknown>; why: string }> = [
  { method: 'POST', path: '/api/conversations', body: { userId: FOREIGN_USER_ID_PARAM }, why: "open a chat with another tenant's user" },
];

/**
 * Instance-level writes only a SUPER ADMIN may make (#1535). Every role in the
 * matrix — the plain tenant ADMIN included, which is exactly the case this list
 * exists for — must be refused (401/403), and the refusal must happen before
 * anything is written. `:orgId` is the foreign MARKETING org the spec seeds: the
 * realistic target, "a tenant admin minting an admin login for somebody else's
 * tenant". Mirrored in docs/role-access-matrix.md.
 */
export const TARGET_ORG_ID_PARAM = ':orgId';

export interface SuperAdminProbe {
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  body: Record<string, unknown>;
  why: string;
}

export const SUPER_ADMIN_ONLY: SuperAdminProbe[] = [
  {
    method: 'POST',
    path: `/api/admin/organizations/${TARGET_ORG_ID_PARAM}/invite-admin`,
    body: { email: '' },
    why: 'invite an ADMIN into any organization (docs/worlds.md § İkinci dünyaya davet)',
  },
];

/**
 * The mail queue's operator surface (#2953): deployment-wide, so only a super
 * admin or the ADMIN of the deployment's default organization may read or act
 * on it (`queueScopeFor()`, src/lib/mailOpsRule.ts). Every role in the matrix
 * is refused — the matrix ADMIN administers its own tenant, not the default
 * organization. `:jobId` is a mail row of the FOREIGN tenant the spec seeds, so
 * an action that got through would show on the row.
 */
export const MAIL_JOB_ID_PARAM = ':jobId';

/**
 * The outbound approval inbox (#2960): a held mail of the FOREIGN (MARKETING)
 * tenant. Every role here is refused — the matrix's own ADMIN and MENTOR live
 * in an internship org, which has no outbox (403), the other roles have no
 * outbox at all (401), and nobody may reach another tenant's draft (404 from
 * inside a MARKETING org, e2e/outbound-approval.spec.ts). `:draftId` is that
 * foreign draft, so an action that got through would show on the row.
 */
export const OUTBOX_DRAFT_ID_PARAM = ':draftId';

export const OUTBOX_FOREIGN: Array<{ method: 'GET' | 'POST'; path: string; why: string; body?: Record<string, unknown> }> = [
  { method: 'GET', path: '/api/admin/outbox', why: 'the outbox list' },
  { method: 'GET', path: `/api/admin/outbox/${OUTBOX_DRAFT_ID_PARAM}`, why: 'preview a held mail' },
  { method: 'POST', path: `/api/admin/outbox/${OUTBOX_DRAFT_ID_PARAM}/send`, why: 'send a held mail' },
  { method: 'POST', path: `/api/admin/outbox/${OUTBOX_DRAFT_ID_PARAM}/discard`, why: 'discard a held mail' },
  {
    method: 'POST',
    path: `/api/admin/outbox/${OUTBOX_DRAFT_ID_PARAM}/schedule`,
    why: 'schedule a held mail',
    body: { at: '2099-01-01T09:00:00.000Z' },
  },
  { method: 'POST', path: '/api/admin/outbox/bulk', why: 'bulk-discard held mail', body: { action: 'discard', ids: [OUTBOX_DRAFT_ID_PARAM] } },
];

export const MAIL_QUEUE_OPERATOR_ONLY: Array<{ method: 'GET' | 'POST'; path: string; why: string }> = [
  { method: 'GET', path: '/api/admin/mail-queue', why: 'the deployment-wide mail queue view' },
  { method: 'GET', path: '/api/admin/mail-queue?probe=1', why: 'the Queue tab probe' },
  { method: 'GET', path: '/api/admin/operations', why: 'the operations console (#1607), same operator rule' },
  { method: 'GET', path: '/api/admin/operations/errors', why: 'the application errors of the whole deployment' },
  { method: 'POST', path: '/api/admin/operations/errors/0000', why: 'resolve an application error' },
  { method: 'POST', path: `/api/admin/mail-queue/${MAIL_JOB_ID_PARAM}/retry`, why: 'retry a dead mail' },
  { method: 'POST', path: `/api/admin/mail-queue/${MAIL_JOB_ID_PARAM}/cancel`, why: 'cancel a waiting mail' },
];

/**
 * Writes into ONE organization's own setup (#2922): only that organization's
 * ADMIN or a super admin of its world may make them — the door of PATCH
 * /api/admin/organizations (src/lib/orgAdminGate.ts). Probed against the
 * FOREIGN org (`:orgId`), so every role in the matrix is refused, the plain
 * tenant ADMIN included: it administers a different tenant. The spec seeds the
 * foreign org WITH a mark first, so a delete that got through would show too.
 * `ownToo` probes the caller's own org as well, for every role but ADMIN (who
 * may — the plan, not the role, decides there).
 */
export interface OrgSetupWriteProbe {
  method: 'POST' | 'DELETE';
  path: string;
  /** Send a real, valid mark as multipart — a refusal must not be a parse error. */
  upload?: boolean;
  ownToo?: boolean;
  why: string;
}

export const ORG_SETUP_WRITES: OrgSetupWriteProbe[] = [
  {
    method: 'POST',
    path: `/api/admin/organizations/${TARGET_ORG_ID_PARAM}/brand-mark`,
    upload: true,
    ownToo: true,
    why: "replace an organization's app icon set (#2922)",
  },
  {
    method: 'DELETE',
    path: `/api/admin/organizations/${TARGET_ORG_ID_PARAM}/brand-mark`,
    ownToo: true,
    why: "remove an organization's app icon set (#2922)",
  },
];

/**
 * The MARKETING sales rep (#2580): a MENTOR of a MARKETING org, on the sales
 * surface. Everything above is an INTERNSHIP-shaped tenant; this block is the
 * same statement for the rep, consumed by `e2e/marketing-sales-surface.spec.ts`
 * and mirrored in `docs/role-access-matrix.md` § "MARKETING satış temsilcisi".
 *
 * Placeholders the spec substitutes from what it seeded:
 * - `:ownRelationId` / `:ownCompanyId` / `:ownLeadId` — the rep's own record,
 *   the account behind it and the lead (MENTEE) on it;
 * - `:colleagueRelationId` / `:colleagueCompanyId` — a record and an account of
 *   ANOTHER rep of the same org;
 * - `:foreignRelationId` / `:foreignCompanyId` — a record and an account of a
 *   second MARKETING org.
 *
 * Expectations:
 * - `deny`      — 401/403 (the 401-for-a-wrong-role answer of older admin
 *                 routes is kept; what matters is that no admin work happens);
 * - `notFound`  — 404, the answer for an id that does not exist;
 * - `forbidden` — 403 exactly;
 * - `refused`   — 403 or 404: a write on a record the caller may read but not
 *                 work (the team view), whichever its route answers — never 2xx;
 * - `ok`        — 200.
 */
export type SalesExpectation = 'deny' | 'notFound' | 'forbidden' | 'refused' | 'ok';

export interface SalesProbe {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
  expect: SalesExpectation;
  why: string;
}

/** Admin-only work: settings, users, invites, deletes, imports, organization. */
export const MARKETING_MENTOR_ADMIN_ONLY: SalesProbe[] = [
  { method: 'GET', path: '/api/admin/settings', expect: 'deny', why: 'tenant settings' },
  { method: 'PUT', path: '/api/admin/settings', body: {}, expect: 'deny', why: 'tenant settings' },
  { method: 'GET', path: '/api/admin/organizations', expect: 'deny', why: 'organization settings' },
  { method: 'PATCH', path: '/api/admin/organizations', body: {}, expect: 'deny', why: 'organization settings' },
  { method: 'GET', path: '/api/admin/invitations', expect: 'deny', why: 'invitation management' },
  { method: 'POST', path: '/api/admin/invite/bulk', body: {}, expect: 'deny', why: 'bulk invite' },
  // The mentor self-invite path is a mentorship-module write; MARKETING has
  // none, so the capability gate answers before the role list (#2580).
  { method: 'POST', path: '/api/invite', body: { role: 'MENTEE', email: '' }, expect: 'forbidden', why: 'invite (capability)' },
  { method: 'POST', path: '/api/admin/import', body: {}, expect: 'deny', why: 'import' },
  { method: 'POST', path: '/api/admin/marketing-accounts', body: {}, expect: 'deny', why: 'account import' },
  { method: 'POST', path: '/api/admin/import/marketing-accounts', body: {}, expect: 'deny', why: 'account file import (#2552)' },
  { method: 'GET', path: '/api/admin/company-inquiries', expect: 'deny', why: 'demo request queue' },
  { method: 'GET', path: '/api/admin/activity', expect: 'deny', why: 'activity log' },
  { method: 'GET', path: '/api/admin/analytics', expect: 'deny', why: 'tenant analytics' },
  { method: 'GET', path: '/api/users/:ownLeadId', expect: 'deny', why: 'user management (read)' },
  { method: 'PATCH', path: '/api/users/:ownLeadId', body: {}, expect: 'deny', why: 'user management (write)' },
  { method: 'POST', path: '/api/admin/users/:ownLeadId/reset-password', body: {}, expect: 'deny', why: 'user management' },
  { method: 'POST', path: '/api/admin/users/:ownLeadId/erase', body: {}, expect: 'deny', why: 'erasure' },
  { method: 'POST', path: '/api/companies', body: { name: 'x' }, expect: 'deny', why: 'create account' },
  { method: 'PUT', path: '/api/companies/:ownCompanyId', body: {}, expect: 'deny', why: 'edit account' },
  { method: 'DELETE', path: '/api/companies/:ownCompanyId', expect: 'deny', why: 'delete account' },
  { method: 'POST', path: '/api/mentorship', body: {}, expect: 'deny', why: 'assign a record' },
  { method: 'POST', path: '/api/mentorship/:ownRelationId/transfer', body: {}, expect: 'deny', why: 'reassign a record' },
];

/** The rep's own rows versus a colleague's and another org's. */
export const MARKETING_MENTOR_ROWS: SalesProbe[] = [
  { method: 'GET', path: '/api/mentorship/:ownRelationId', expect: 'ok', why: 'own record' },
  // The sales board's list (src/lib/salesBookRule.ts): the viewer's own book.
  // Which records it holds per role (rep, dispatcher, ORG_ADMIN, OBSERVER), and
  // that each one opens, is pinned by e2e/sales-book-scope.spec.ts.
  { method: 'GET', path: '/api/mentorship?surface=sales', expect: 'ok', why: 'own sales book' },
  // The team's book, read-only (src/lib/salesTeamBook.ts) — the org setting is on by default.
  { method: 'GET', path: '/api/sales/team-book', expect: 'ok', why: "the team's sales book (read-only)" },
  // Every write on a colleague's record stays refused, whatever the team read
  // shows (salesBookWriteAllowed; each route checks ownership itself).
  { method: 'PATCH', path: '/api/mentorship/:colleagueRelationId/trial', body: { trialEndsAt: '2027-01-31' }, expect: 'refused', why: "move a colleague's trial end" },
  { method: 'PATCH', path: '/api/mentorship/:colleagueRelationId/contract-end', body: { contractEndsAt: '2027-06-30' }, expect: 'refused', why: "set a colleague's notice period" },
  { method: 'PUT', path: '/api/mentorship/:colleagueRelationId/value', body: { valueMinor: 1000, currency: 'EUR' }, expect: 'refused', why: "set a colleague's deal value" },
  { method: 'POST', path: '/api/interactions', body: { relationId: ':colleagueRelationId', date: '2026-11-15T10:00:00.000Z', type: 'Call', notes: 'x' }, expect: 'refused', why: "log on a colleague's record" },
  { method: 'PATCH', path: '/api/sales/leads/:colleagueRelationId/contact', body: { name: 'x' }, expect: 'notFound', why: "edit a colleague's contact" },
  { method: 'GET', path: '/api/mentorship/:colleagueRelationId', expect: 'forbidden', why: "a colleague's record" },
  // Resolved inside the caller's tenant first (#2613): another org's record
  // answers like a missing one, not with a 403 that confirms it exists.
  { method: 'GET', path: '/api/mentorship/:foreignRelationId', expect: 'notFound', why: "another org's record" },
  { method: 'PUT', path: '/api/mentorship/:foreignRelationId', body: { nextActionNote: 'x' }, expect: 'notFound', why: "another org's record" },
  { method: 'PUT', path: '/api/mentorship/:colleagueRelationId', body: { nextActionNote: 'x' }, expect: 'forbidden', why: "a colleague's record" },
  // Re-pointing a record at an account is ADMIN-only in every vertical
  // (#2613); the role check answers before the id is looked up.
  { method: 'PUT', path: '/api/mentorship/:ownRelationId', body: { companyId: ':colleagueCompanyId' }, expect: 'forbidden', why: "re-point own record at a colleague's account" },
  { method: 'PUT', path: '/api/mentorship/:ownRelationId', body: { companyId: ':foreignCompanyId' }, expect: 'forbidden', why: "re-point own record at another org's account" },
  // Same rule for the project (an ACTIVE relation's project is team membership) and cohort (#2618).
  { method: 'PUT', path: '/api/mentorship/:ownRelationId', body: { projectId: 'any-project' }, expect: 'forbidden', why: 'attach own record to a project' },
  { method: 'PUT', path: '/api/mentorship/:ownRelationId', body: { cohortId: 'any-cohort' }, expect: 'forbidden', why: 'move own record to a cohort' },
  { method: 'GET', path: '/api/companies/:ownCompanyId', expect: 'ok', why: 'own account' },
  { method: 'GET', path: '/api/companies/:colleagueCompanyId', expect: 'notFound', why: "a colleague's account" },
  { method: 'GET', path: '/api/companies/:foreignCompanyId', expect: 'notFound', why: "another org's account" },
  // Handing a lead on (#3672): only the owner (or an org admin) may, and "not
  // yours" is a 404, never a 403 that confirms the id. The body names a real
  // colleague so the refusal is the ownership check, not the validator.
  // The rest of the hand-off's answers are pinned by e2e/sales-lead-handoff.spec.ts.
  { method: 'POST', path: '/api/sales/leads/:colleagueRelationId/handoff', body: { toUserId: ':colleagueRepId', action: 'call' }, expect: 'notFound', why: "hand off a colleague's lead" },
  { method: 'POST', path: '/api/sales/leads/:foreignRelationId/handoff', body: { toUserId: ':colleagueRepId', action: 'call' }, expect: 'notFound', why: "hand off another org's lead" },
  // Scheduling a meeting (#3778, the sales calendar's "New meeting"): only on a
  // record the caller may write. Out of reach is a 404 — never "200, created 0".
  { method: 'POST', path: '/api/meetings', body: { relationIds: [':colleagueRelationId'], title: 'x' }, expect: 'notFound', why: "a meeting on a colleague's lead" },
  { method: 'POST', path: '/api/meetings', body: { relationIds: [':foreignRelationId'], title: 'x' }, expect: 'notFound', why: "a meeting on another org's lead" },
  // Team messaging (src/lib/salesTeamMessagingRule.ts): a colleague of the same
  // org yes; a lead the rep does not own and another org's rep never. (The
  // rep's OWN lead stays messageable through the record, as before.) The rest —
  // the team room, a deactivated rep, INTERNSHIP unchanged — is
  // e2e/sales-team-messaging.spec.ts.
  { method: 'POST', path: '/api/conversations', body: { userId: ':colleagueRepId' }, expect: 'ok', why: 'message a colleague' },
  { method: 'POST', path: '/api/conversations', body: { userId: ':colleagueLeadId' }, expect: 'forbidden', why: "message a colleague's lead" },
  // Another org's user answers like a missing id (the admin door no longer crosses orgs either).
  { method: 'POST', path: '/api/conversations', body: { userId: ':foreignRepId' }, expect: 'notFound', why: "message another org's rep" },
];

/**
 * The sales surface pages: every record and account of the rep's org opens
 * while the team read is on (the default; a colleague's read-only, its writes
 * refused by the routes above); another org's is a real 404.
 */
export const MARKETING_MENTOR_PAGES: Array<{ path: string; expect: 200 | 404; why: string }> = [
  { path: '/sales', expect: 200, why: 'dashboard' },
  { path: '/sales/board', expect: 200, why: 'board' },
  { path: '/sales/accounts', expect: 200, why: 'own accounts' },
  { path: '/sales/accounts/:ownCompanyId', expect: 200, why: 'own account' },
  { path: '/sales/leads/:ownRelationId', expect: 200, why: 'own record' },
  { path: '/sales/accounts/:colleagueCompanyId', expect: 200, why: "a colleague's account (team read, read-only)" },
  { path: '/sales/leads/:colleagueRelationId', expect: 200, why: "a colleague's record (team read, read-only)" },
  { path: '/sales/accounts/:foreignCompanyId', expect: 404, why: "another org's account" },
  { path: '/sales/leads/:foreignRelationId', expect: 404, why: "another org's record" },
];

/**
 * A sales rep types in their OWN lead (#2958): `POST /api/sales/leads`, the
 * rep's door into the same create-only writer as the admin form. Consumed by
 * `e2e/marketing-rep-new-lead.spec.ts` (@smoke) and mirrored in
 * `docs/role-access-matrix.md` § "MARKETING satış temsilcisi".
 *
 * Whoever is allowed in is ALWAYS the owner of what they create: the spec sends
 * every probe with a colleague's `ownerId` and another org's `orgId` in the
 * body, and a 201 must still land on the caller's own book, in the caller's own
 * org. `code` is the refusal's machine-readable reason where the route gives one.
 */
export const SALES_LEAD_CREATE_PATH = '/api/sales/leads';

export type SalesLeadCaller =
  | 'marketingMentor'
  | 'marketingAdmin'
  | 'marketingMentee'
  | 'marketingCompany'
  | 'internshipMentor'
  | 'internshipAdmin'
  | 'anonymous';

export const SALES_LEAD_CREATE: Array<{ caller: SalesLeadCaller; expect: 201 | 401 | 403; code?: string; why: string }> = [
  { caller: 'marketingMentor', expect: 201, why: 'the sales rep, on their own book' },
  { caller: 'marketingAdmin', expect: 201, why: 'an admin who also sells (sales mode), on their own book' },
  { caller: 'marketingMentee', expect: 403, why: 'a lead is a record, not an operator' },
  { caller: 'marketingCompany', expect: 403, why: 'the customer login' },
  { caller: 'internshipMentor', expect: 403, code: 'vertical_unavailable', why: 'an INTERNSHIP mentor has the mentor shell, no sales leads' },
  { caller: 'internshipAdmin', expect: 403, code: 'vertical_unavailable', why: 'INTERNSHIP has its own intake paths' },
  { caller: 'anonymous', expect: 401, why: 'no session' },
];

/**
 * The /api/v1 support reads (src/lib/api/v1Support.ts) — scope × endpoint for
 * an API key of the reports' own org, consumed by e2e/v1-support-reports.spec.ts
 * and mirrored in docs/role-access-matrix.md § API keys — support reports. `:own` / `:ownShot`
 * are a report of the key's org (with a screenshot); `:foreign` one of another
 * org. Read only: there is no write route to probe.
 */
export interface SupportApiProbe {
  scopes: string;
  path: string;
  expect: 200 | 401 | 403 | 404;
  why: string;
}
export const V1_SUPPORT_PROBES: SupportApiProbe[] = [
  { scopes: '', path: '/api/v1/support/reports', expect: 401, why: 'no key' },
  { scopes: 'candidates:read', path: '/api/v1/support/reports', expect: 403, why: 'a key without support:read' },
  { scopes: 'candidates:read', path: '/api/v1/support/reports/:own', expect: 403, why: 'a key without support:read' },
  { scopes: 'support:read', path: '/api/v1/support/reports', expect: 200, why: 'the list' },
  { scopes: 'support:read', path: '/api/v1/support/reports/:own', expect: 200, why: 'one report of the key’s org' },
  { scopes: 'support:read', path: '/api/v1/support/reports/:foreign', expect: 404, why: 'another org’s report' },
  { scopes: 'support:read', path: '/api/v1/support/reports/:ownShot/screenshot', expect: 403, why: 'the screenshot needs its own scope' },
  { scopes: 'support:read_screenshots', path: '/api/v1/support/reports/:ownShot/screenshot', expect: 403, why: 'the screenshot scope alone reads nothing' },
  { scopes: 'support:read,support:read_screenshots', path: '/api/v1/support/reports/:ownShot/screenshot', expect: 200, why: 'both scopes' },
  { scopes: 'support:read,support:read_shared_screenshots', path: '/api/v1/support/reports/:ownShot/screenshot', expect: 404, why: 'a screenshot nobody shared (#3936)' },
  { scopes: 'support:read_shared_screenshots', path: '/api/v1/support/reports/:ownShot/screenshot', expect: 403, why: 'the shared-screenshot scope alone reads nothing' },
  { scopes: 'support:read,support:read_screenshots', path: '/api/v1/support/reports/:foreign/screenshot', expect: 404, why: 'another org’s screenshot' },
];
