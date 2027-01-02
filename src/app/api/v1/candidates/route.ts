import { prisma } from '@/lib/prisma';
import { syncUserSkills } from '@/lib/skillsResolve';
import { IMPORTED_NO_LOGIN_PASSWORD } from '@/lib/menteeAccount';
import { createUser } from '@/lib/userCreate';
import { sourceOnly, withApiKey } from '@/lib/apiKey';
import { KEYSET_ORDER, apiError, apiOk, keysetWhere, paginate, parseFilters, parseListQuery } from '@/lib/api/v1';
import { apiWrite, writeOk } from '@/lib/api/v1Write';
import { candidateForSource, candidateSelect, serializeCandidate } from '@/lib/api/v1Resources';
import { checkSkills, createCandidateSchema } from '@/lib/api/v1Candidates';
import { findPossibleDuplicates } from '@/lib/duplicateDetection';
import { findUsersInWorld, worldOfOrg } from '@/lib/userWorld';

// Public, read-only programmatic API authenticated with a Bearer API key.
// Returns a candidate (mentee) summary — no contact PII.
//
// Everything about the credential — is it live, does it hold `candidates:read`,
// which organisation is it — is decided by withApiKey() before this body runs
// (#1546). What is left here is the query, and the query is scoped EXPLICITLY
// by the key's org: the tenant middleware only engages when
// MT_ENFORCE_ISOLATION is on, and a cross-tenant read must not wait for a flag.
//
// The shape is the v1 contract (#1988, src/lib/api/v1.ts): `{ data, page }`,
// a keyset cursor over (updatedAt, id) and `?updatedSince=`. The pre-#1988
// `candidates` key is kept as a deprecated alias of `data` until 2027-01-31
// (published in the OpenAPI document and docs/public-api.md). Not a
// `Deprecation` header: that would mark the whole endpoint, not one key.
const RESOURCE = 'candidates';

export async function GET(request: Request) {
  return withApiKey(request, 'candidates:read', async (key) => {
    const query = parseListQuery(request, RESOURCE);
    if (query instanceof Response) return query;
    // `email` (#2004): an exact lookup — "do we already have this person?", the
    // question a connector's search step asks before it creates. The address is
    // matched, never returned: no resource carries one.
    const filters = parseFilters(request, { email: 'string' });
    if (filters instanceof Response) return filters;

    const mentees = await prisma.user.findMany({
      where: {
        AND: [
          { role: 'MENTEE', orgId: key.orgId },
          sourceOnly(key),
          keysetWhere(query),
          filters.email ? { email: filters.email.trim().toLowerCase() } : {},
        ],
      },
      orderBy: KEYSET_ORDER,
      take: query.limit + 1,
      select: candidateSelect,
    });
    const { rows, page } = paginate(RESOURCE, mentees, query.limit);
    const all = rows.map(serializeCandidate);
    const data = key.sourceId ? all.map(candidateForSource) : all;
    return apiOk(data, page, { candidates: data });
  }, { sourceScoped: true });
}

// POST /api/v1/candidates (#1996) — create a mentee in the key's org.
//
// Never a near-duplicate: an e-mail already in use in this product's world is
// always a 409 `duplicate_candidate` (with the id only when the match is in
// the key's own org — another tenant's account is not named), and a look-alike
// by the shared duplicate rule (src/lib/duplicateDetection.ts, the one the CSV
// import and /admin/duplicates use) is a 409 with the matches unless the caller
// sends `allowPossibleDuplicate: true`. The account gets a password nobody
// knows, exactly like a CSV-imported one: it is claimed through a reset.
export async function POST(request: Request) {
  return withApiKey(request, 'candidates:write', (key) =>
    apiWrite(request, key, createCandidateSchema, async (body) => {
      const skills = checkSkills(body.skills);
      if (skills instanceof Response) return skills;

      const existing = await findUsersInWorld(body.email, await worldOfOrg(key.orgId), { id: true, orgId: true });
      if (existing.length > 0) {
        const mine = existing.find((u) => u.orgId === key.orgId);
        return apiError(409, 'duplicate_candidate', 'This candidate already exists', 'An account with this e-mail address already exists.', {
          matches: mine ? [{ id: mine.id, signals: ['email'] }] : [],
        });
      }
      if (!body.allowPossibleDuplicate) {
        const matches = await findPossibleDuplicates({ fullName: body.fullName, email: body.email, university: body.university, orgId: key.orgId });
        if (matches.length > 0) {
          return apiError(409, 'duplicate_candidate', 'A similar candidate already exists', 'Resend with allowPossibleDuplicate: true to create it anyway.', {
            matches: matches.slice(0, 5).map((m) => ({ id: m.id, signals: m.signals, score: m.score })),
          });
        }
      }

      const created = await createUser(prisma, {
        data: {
          email: body.email,
          fullName: body.fullName,
          university: body.university ?? null,
          department: body.department ?? null,
          graduationYear: body.graduationYear ?? null,
          ...(skills ? { skills } : {}),
          password: IMPORTED_NO_LOGIN_PASSWORD,
          role: 'MENTEE',
          orgId: key.orgId,
        },
        select: candidateSelect,
      }, { source: 'api' });
      // The canonical twin of the list (#1818), as every form writes it.
      if (skills) await syncUserSkills(created.id, key.orgId, skills);
      return writeOk(apiOk(serializeCandidate(created), undefined, undefined, { status: 201 }), {
        action: 'api.candidate.create',
        targetType: 'user',
        targetId: created.id,
      });
    }),
  );
}
