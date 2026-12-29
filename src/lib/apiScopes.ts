// The scope vocabulary for programmatic API keys (#1545).
//
// CLIENT-SAFE on purpose: the admin integrations screen renders the checkbox
// list from here, so this module must never import prisma or anything
// server-only. The server-side helpers that touch the DB live in lib/apiKey.ts.
//
// Naming shape: `<resource>:<action>`, lowercase, singular action verbs
// (`read`, `write`). `candidates:read` is `GET /api/v1/candidates`;
// `companies:write` (#2450) is the first WRITE scope — the machine-to-machine
// account ingest, `POST /api/integrations/<source>/events` (#2914), deliberately
// outside the frozen /api/v1. Never a default: an admin grants it to the one key
// an upstream source system uses. A key carrying an unknown scope string is
// treated as holding nothing.
//
// Which product a scope belongs to (MKT-6b): SCOPE_CAPABILITY below. A scope
// whose capability the org's vertical lacks is neither offered, nor granted,
// nor honoured at the door.
//
// NOTE: nothing here enforces anything. Checking a scope at the door of an
// /api/v1 route is #1546; this module defines and parses the vocabulary.

import type { VerticalCapability } from '@/lib/verticals';

export const API_SCOPES = [
  'candidates:read',
  // Read breadth (#1990): one scope per resource family, so a BI tool can be
  // given relationships without being given meetings.
  'relationships:read',
  'interactions:read',
  // The free-text body of an interaction log — the most sensitive text in the
  // product. Never implied by interactions:read; granted on its own, on purpose.
  'interactions:read_notes',
  'meetings:read',
  'companies:read',
  // Requisitions, offers and interview requests: what an ATS reacts to.
  'hiring:read',
  // The /api/v1 write family (#1994). Each is granted on its own: a key that
  // reads candidates writes nothing until an admin says so.
  'candidates:write',
  'relationships:write',
  'interactions:write',
  // A connector managing its OWN webhook subscriptions (#2002): POST/GET/DELETE
  // /api/v1/hooks: only the subscriptions this key made, never an admin-created one.
  'hooks:write',
  'companies:write',
  // In-app bug reports and feedback of the org (SupportReport, #3130), READ
  // ONLY: GET /api/v1/support/reports and one report by id. Real people and
  // their text: masked by the one masking path (src/lib/feedbackContext.ts),
  // every read audited. Never a default, never in the sandbox
  // (src/lib/api/sandboxKeyRule.ts).
  'support:read',
  // The screenshot of a report: an image of a real screen, so never implied
  // by support:read and granted on its own, like interactions:read_notes.
  'support:read_screenshots',
  // The screenshot of a report an ADMIN shared for the feedback review (#3936),
  // and no other: `SupportReport.screenshotSharedAt` set. Like the one above,
  // never implied by support:read and never a default; a review key holds this
  // one instead of support:read_screenshots.
  'support:read_shared_screenshots',
  // The ONE write of the feedback review (#3937): the status of a report (NEW → TRIAGED /
  // IN_PROGRESS / WONT_FIX) and the issue it opened in this repository —
  // nothing else, and nothing the reporter is told. PATCH
  // /api/v1/support/reports/{id}; every write audited. Never a default.
  'support:triage',
  // The partner list the upstream source system of a tenant pulls (#4078): GET
  // /api/integrations/<source>/partners, outside /api/v1 like companies:write.
  // Codes, names, contact addresses, status, links — never payout details.
  // Never a default, never in the sandbox.
  'affiliates:read',
] as const;

export type ApiScope = (typeof API_SCOPES)[number];

// What a key gets when nothing else is said (and what the backfill writes onto
// rows minted before scopes existed): exactly the surface those keys could
// already read.
export const DEFAULT_API_SCOPES: readonly ApiScope[] = ['candidates:read'];

// Which paid feature a scope belongs to (#1744), or null with the reason it is
// not sold. A Record over every scope, so a new scope cannot be added without
// deciding: the door (withApiKey) and API-key issuing both read this, and
// scripts/check-api-key-routes.mjs fails an /api/v1 route whose scope maps to
// anything but INTEGRATIONS_API.
//   candidates:read  — the public API the plans sell ("public API + webhooks").
//   companies:write  — NOT the public API: the account-event ingest a
//                      tenant's own registered source system posts to (#2450,
//                      docs/integrations/account-events.md). Gating it would
//                      switch off the tenant's own data feed.
export const SCOPE_ENTITLEMENT: Record<ApiScope, 'INTEGRATIONS_API' | null> = {
  'candidates:read': 'INTEGRATIONS_API',
  'relationships:read': 'INTEGRATIONS_API',
  'interactions:read': 'INTEGRATIONS_API',
  'interactions:read_notes': 'INTEGRATIONS_API',
  'meetings:read': 'INTEGRATIONS_API',
  'companies:read': 'INTEGRATIONS_API',
  'hiring:read': 'INTEGRATIONS_API',
  'candidates:write': 'INTEGRATIONS_API',
  'relationships:write': 'INTEGRATIONS_API',
  'interactions:write': 'INTEGRATIONS_API',
  'hooks:write': 'INTEGRATIONS_API',
  'companies:write': null,
  'support:read': 'INTEGRATIONS_API',
  'support:read_screenshots': 'INTEGRATIONS_API',
  'support:read_shared_screenshots': 'INTEGRATIONS_API',
  'support:triage': 'INTEGRATIONS_API',
  // Not the public API: the tenant's own source system syncing its partners
  // (#4078), like companies:write. Gating it would switch off the tenant's own feed.
  'affiliates:read': null,
};

// ── Vertical (MKT-6b) ─────────────────────────────────────────────────────────
// The vertical capability (src/lib/verticals.ts) each scope reads or writes. A
// Record over every scope, so a new scope cannot be added without deciding, and
// `npm run check:api-scope-capabilities` (CI) pins the same for every /api/v1
// prefix below. INTERNSHIP carries every capability, so for it nothing changes.
//   pipeline   — people, their pipeline records, interactions, meetings and a
//                connector's own hooks: what every vertical has.
//   companies  — the company directory (and the account-event ingest).
//   placements — requisitions, offers, interview requests: internship hiring.
//   support:*  — 'pipeline': the feedback button is in every product, and
//                'pipeline' is the capability every vertical carries.
export const SCOPE_CAPABILITY: Record<ApiScope, VerticalCapability> = {
  'candidates:read': 'pipeline',
  'relationships:read': 'pipeline',
  'interactions:read': 'pipeline',
  'interactions:read_notes': 'pipeline',
  'meetings:read': 'pipeline',
  'companies:read': 'companies',
  'hiring:read': 'placements',
  'candidates:write': 'pipeline',
  'relationships:write': 'pipeline',
  'interactions:write': 'pipeline',
  'hooks:write': 'pipeline',
  'companies:write': 'companies',
  'support:read': 'pipeline',
  'support:read_screenshots': 'pipeline',
  'support:read_shared_screenshots': 'pipeline',
  'support:triage': 'pipeline',
  'affiliates:read': 'affiliate',
};

// The capability behind every top-level /api/v1 path segment. `null` means the
// route picks its scope per request (or needs none) and the scope decides:
//   me           — the key's own handshake, any live key (#2002)
//   openapi.json — the public description, anonymous
//   exports      — the export of a resource needs that resource's read scope
//   imports      — candidates:write, decided per import kind
// A prefix missing from this map fails `npm run check:api-scope-capabilities`.
export const V1_PREFIX_CAPABILITY: Record<string, VerticalCapability | null> = {
  candidates: 'pipeline',
  relationships: 'pipeline',
  interactions: 'pipeline',
  meetings: 'pipeline',
  hooks: 'pipeline',
  companies: 'companies',
  requisitions: 'placements',
  offers: 'placements',
  'interview-requests': 'placements',
  support: 'pipeline',
  me: null,
  'openapi.json': null,
  exports: null,
  imports: null,
  // The 404 of a path that does not exist (#4275).
  '[[...path]]': null,
};

/** Whether a scope's product module is part of an org with these capabilities. */
export function scopeAvailable(scope: string, capabilities: readonly VerticalCapability[]): boolean {
  return isApiScope(scope) && capabilities.includes(SCOPE_CAPABILITY[scope]);
}

/** The scope catalogue an org with these capabilities is offered, in catalogue order. */
export function scopesForCapabilities(capabilities: readonly VerticalCapability[]): ApiScope[] {
  return API_SCOPES.filter((s) => capabilities.includes(SCOPE_CAPABILITY[s]));
}

/**
 * The scopes a stored key actually holds in an org with these capabilities.
 * A known scope of a module the org lacks is IGNORED, not deleted: the row
 * keeps it (a key minted before MKT-6b, or an org whose vertical changed), the
 * door never honours it. Unknown strings pass through untouched — they already
 * grant nothing (requireApiScope only matches real scopes).
 */
export function effectiveScopes(scopes: readonly string[], capabilities: readonly VerticalCapability[]): string[] {
  return scopes.filter((s) => !isApiScope(s) || capabilities.includes(SCOPE_CAPABILITY[s]));
}

/** The stored scopes `effectiveScopes` ignores, for the key list. */
export function ignoredScopes(scopes: readonly string[], capabilities: readonly VerticalCapability[]): ApiScope[] {
  return scopes.filter((s): s is ApiScope => isApiScope(s) && !capabilities.includes(SCOPE_CAPABILITY[s]));
}

/** The scopes among `scopes` that need INTEGRATIONS_API. */
export function publicApiScopes(scopes: readonly string[]): ApiScope[] {
  return scopes.filter((s): s is ApiScope => isApiScope(s) && SCOPE_ENTITLEMENT[s] === 'INTEGRATIONS_API');
}

export function isApiScope(value: string): value is ApiScope {
  return (API_SCOPES as readonly string[]).includes(value);
}

// Storage format is one comma-separated string (see ApiKey.scopes) — a String
// column keeps the model portable and keeps `db push` additive. Parsing
// tolerates stray whitespace, duplicates and empty segments.
export function parseScopes(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
}

export function serializeScopes(scopes: readonly string[]): string {
  return Array.from(new Set(scopes.map((s) => s.trim()).filter(Boolean))).join(',');
}

// ── Expiry ───────────────────────────────────────────────────────────────────
// A key may be minted without an expiry (the admin UI warns about it), but an
// expiry that IS given can never be further out than a year: a credential
// nobody remembers is the one that leaks.
export const MAX_API_KEY_EXPIRY_MONTHS = 12;

export function maxApiKeyExpiry(from: Date = new Date()): Date {
  const max = new Date(from);
  max.setMonth(max.getMonth() + MAX_API_KEY_EXPIRY_MONTHS);
  return max;
}

// ── Derived status ───────────────────────────────────────────────────────────
// Revocation wins over expiry: a key that was withdrawn stays "revoked" even
// after its expiry date passes, because that is the fact an auditor cares about.
export type ApiKeyStatus = 'active' | 'expired' | 'revoked';

export function apiKeyStatus(
  key: { expiresAt?: Date | string | null; revokedAt?: Date | string | null },
  now: Date = new Date(),
): ApiKeyStatus {
  if (key.revokedAt) return 'revoked';
  if (key.expiresAt && new Date(key.expiresAt).getTime() <= now.getTime()) return 'expired';
  return 'active';
}
