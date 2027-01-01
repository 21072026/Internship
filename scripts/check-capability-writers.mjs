#!/usr/bin/env node
/**
 * Guard: every writer of a vertical-gated model goes through requireCapability().
 *
 * WHY THIS EXISTS (#2364, epic #2348). A capability gate is only worth the
 * import if it sits on ALL of a module's write paths. #2352 gated the mentorship
 * modules and its own review found two Evaluation/Goal writers that had been
 * missed; #2363's review found more. The failure mode is always the same and it
 * is invisible to the type system: one route is gated, a second route (or a new
 * handler in the same file) writes the same model and is not, so the module is
 * "switched off" for a vertical that can still reach it with a direct POST.
 *
 * THE RULE. For every `*.<model>.<create|update|delete|upsert|…>(` call under
 * `src/`, walk back to the nearest preceding TOP-LEVEL EXPORT. That export owns
 * the write; if it is a mutating HTTP handler (`POST|PUT|PATCH|DELETE`), the
 * text between its first line and the write must contain a
 * `requireCapability(..., '<capability>')` call for the model's capability. Any
 * other enclosing export — a `GET`, a helper — means the write is not behind a
 * gated request path at all, so its FILE must carry an explicit, reasoned entry
 * in EXEMPT below — never a comment somewhere else.
 *
 * Walking back to the nearest export of ANY name, rather than to the nearest
 * *mutating handler*, is what makes a second handler underneath a gated one
 * visible in both directions: `export async function GET()` writing the model
 * below a gated POST is a leak, and before #2364's review it passed silently
 * because the backward walk skipped straight over GET to POST's gate.
 *
 * WHAT IT CANNOT SEE, stated plainly so nobody reads a pass as a proof:
 *  - A write inside a NON-EXPORTED helper declared after a handler is attributed
 *    to that handler, so the guard would accept it on the handler's gate. That
 *    matches the truth in this tree today (the helpers that write these models
 *    live in `src/lib`, which has no handlers at all and is therefore handled by
 *    EXEMPT), but it is a heuristic, not a parser.
 *  - `e2e/`, `scripts/` and `prisma/` are deliberately out of scope: a spec, a
 *    deploy backfill and a CLI have no session to resolve a vertical from. They
 *    are reviewed as sessionless paths, the same way the tenant middleware's
 *    sessionless writers are.
 *  - It says nothing about READ paths. Capabilities gate writes (#2352); hiding
 *    a module from the nav is #2351's job.
 *
 * Run: node scripts/check-capability-writers.mjs   (npm run check:capability-writers)
 * Optional first argument: a root directory to scan instead of `src` (used by
 * scripts/test/capability-writers.test.mjs to exercise the guard on a fixture).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Model name as Prisma's client spells it → the capability its writes need.
// Extend this map when a module is gated; the guard then covers it from the
// same commit. Today it holds the `placements` module (#2364): offers,
// requisitions, interview requests and interview panels. The mentorship models
// gated by #2352 are NOT here yet — their writers reach into account erasure,
// duplicate merging and testimonials, each of which needs its own reasoned
// exemption, and that review is a separate change rather than a drive-by.
const MODELS = {
  offer: 'placements',
  requisition: 'placements',
  interviewRequest: 'placements',
  interviewPanel: 'placements',
  interviewPanelMember: 'placements',
  // The hiring funnel's own row and its audit trail (#1828/#1836).
  application: 'placements',
  applicationEvent: 'placements',
  // The account address book (#2442).
  companyContact: 'companies',
};

// Files that write a gated model outside any request handler. Each entry is a
// promise that the path is sessionless and was reasoned about, with the reason
// in the value — a reader should never have to go find out why.
const EXEMPT = {
  'src/lib/interviewCancel.ts':
    'callOffInterviewRequest() is the body of the gated /cancel route, and callOffInterviewsOfClosedApplication() follows ' +
    'an application that a gated route just rejected or withdrew (the interview-cancel subscriber). Both only move an ' +
    'existing request to CANCELLED, never create one.',
  'src/lib/offerWithdraw.ts':
    'withdrawOffersOfClosedApplication() follows an application that a gated route just closed (the offer-withdraw ' +
    'subscriber). It only moves an existing SENT offer to WITHDRAWN, never creates one.',
  'src/lib/interviewMeeting.ts':
    'interviewMeetingsCalledOff() / interviewMeetingsMoved() follow a Meeting that PATCH/DELETE /api/meetings/[id] ' +
    'just cancelled, deleted or moved. They touch only a request that is already SCHEDULED — a row only the gated ' +
    '/schedule route can produce — to copy the meeting\'s own time or end onto it, and never create one. The meeting ' +
    'route is open to every vertical, so a 403 there would block the meeting itself.',
  'src/lib/interviewRequestDecision.ts':
    'decideInterviewRequest() (#1949) IS the body of PATCH /api/interview-requests/[id], moved to a lib so the chat ' +
    "card's Approve/Decline call the same code. Its FIRST statement is requireCapability(session.user.orgId, " +
    "'placements') — the gate runs inside the writer itself, before the role check and before the guarded " +
    'updateMany, for both callers (the route, and the chat dispatcher acting as a verified ChatIdentity).',
  'src/lib/applicationStage.ts':
    'moveApplicationStage() is the ONE writer of Application.stage (#1836) and the two write-through hooks ' +
    'beside it (a company shortlist, an approved interview request) run through it. Every caller is a ' +
    "mutating handler that calls requireCapability(..., 'placements') before anything else — PATCH " +
    '/api/applications/[id]/stage, POST /api/applications/bulk-stage, POST /api/company/interests and PATCH ' +
    '/api/interview-requests/[id] — and hands it the transaction client. It opens no request path of its own.',
  'src/lib/orgSampleProgram.ts':
    'The starter pack\'s sample programme (#2066) creates one sample requisition and removes the rows it tagged. ' +
    'It is sessionless by design (provisioning #2065/#1749 call it with an org they just created) and asks the ' +
    "org's own vertical itself: a requisition is written only when verticalHasCapability(vertical, 'placements'). " +
    'Its request paths are POST …/starter-pack and DELETE …/sample-data, both ADMIN-of-that-org only.',
  'src/lib/companyContacts.ts':
    'The address-book writes (#2442) live in a lib so the one-primary swap and the company-row lock have one ' +
    'home. Its only callers are the handlers under src/app/api/companies/[id]/contacts, each of which passes ' +
    "adminCompany() or contactEditor() (src/lib/companyContactsAccess.ts) — requireCapability(..., 'companies') + the " +
    'tenant lookup, for an ADMIN or the rep whose account it is — before calling in. It opens no request path of its own.',
  'src/lib/secondLead.ts':
    'createLeadAtAccount() (#4273) keeps the new person of a further lead at an account as a CompanyContact. Its only ' +
    "callers are POST /api/sales/leads and POST /api/admin/marketing-accounts, both behind requireCapability(..., 'companies') " +
    "and 'pipeline' plus the MARKETING check. It opens no request path of its own.",
  'src/lib/mergeCompanies.ts':
    'mergeCompanies() (#4352) keeps the second primary contact of two merged accounts as a CompanyContact. Its only ' +
    "caller is POST /api/admin/duplicates/companies/merge, which passes company.write and requireCapability(..., 'companies') " +
    'before the call. It opens no request path of its own.',
  'src/lib/accountErasure.ts':
    'Erasure (#2434/#2559, DSGVO Art. 17) deletes the address-book rows that carry an erased address. It runs from ' +
    'the account-erasure paths and the retention sweep, which have no vertical to gate on: a right to erasure is ' +
    'not a product module, and it must reach the rows whatever the org sells.',
  'src/lib/prospectRetention.ts':
    'eraseProspectContact() (MKT-4) deletes the address-book rows of ONE overdue prospect account, as part of ' +
    'erasing its contact data after the 24 months every postal letter promises. Its one caller is POST ' +
    "/api/admin/retention/prospects/[id]/erase, which calls requireCapability(..., 'companies') first; the " +
    'helper itself also refuses any org outside the sales-surface vertical before it writes anything.',
  'src/lib/hiringOutcome.ts':
    'applyAcceptedOffer() (#1411/#1854) is a helper with one caller: the accept branch of PATCH ' +
    '/api/offers/[id], which calls requireCapability(..., \'placements\') before anything else and ' +
    'hands it the transaction client. It exists as a lib only so the counting rule has one home; ' +
    'it opens no request path of its own, so a vertical without `placements` cannot reach it.',
  'src/lib/offerNotify.ts':
    'expireOffers() is the scheduled expiry sweep (`offers.expire`). It runs with no session, so there ' +
    'is no actor whose vertical could be read; its own query names the internship organizations ' +
    'instead, so an offer in any other vertical is never touched by it.',
  'src/lib/mergeUsers.ts':
    'The duplicate-user merge re-points existing InterviewRequest rows at the surviving user. It ' +
    'creates no placement and changes no placement state; it is an admin identity operation whose ' +
    'own gate belongs to the merge endpoint. For a vertical without `placements` the loop has no ' +
    'rows to walk, so gating it would only fail merges over a module that tenant never used.',
  'src/lib/accountErasure.ts':
    'Erasure (#2106) nulls the free-text notes on Offer and InterviewRequest rows about the erased ' +
    'person. It creates no placement and changes no placement state, only removes prose from rows a ' +
    'gated handler already wrote. It is a data-subject right, so it must work whatever the tenant ' +
    'vertical is now: a tenant that has since lost `placements` still has to be able to erase what ' +
    'it holds. Its own gates (ADMIN, password step-up) belong to the erase endpoints.',
};

const WRITE_METHODS = ['create', 'createMany', 'update', 'updateMany', 'delete', 'deleteMany', 'upsert'];
const MUTATING_HANDLERS = ['POST', 'PUT', 'PATCH', 'DELETE'];

const DEFAULT_ROOT = 'src';
const root = process.argv[2] ?? DEFAULT_ROOT;

function sourceFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path);
  }
  return out;
}

const modelNames = Object.keys(MODELS).join('|');
const writeCall = new RegExp(`\\.(${modelNames})\\.(${WRITE_METHODS.join('|')})\\s*\\(`, 'g');
// EVERY exported top-level binding, not only the mutating handlers: a handler's
// region ends where the next export begins. Matching only POST/PUT/PATCH/DELETE
// left `export async function GET()` invisible, so a write inside a read handler
// declared BELOW a gated POST was credited to that POST's gate — the exact leak
// this guard exists to catch, and the ordering exists in the tree today
// (src/app/api/interview-panels/route.ts declares POST above GET). The `const`
// arm covers `export const POST = async (…) => {}`, which Next.js accepts too.
const exportStart = new RegExp(
  'export\\s+(?:async\\s+)?(?:function\\s+(\\w+)|const\\s+(\\w+)\\s*=)',
  'g',
);

const problems = [];
const unusedExemptions = new Set(Object.keys(EXEMPT));
let writes = 0;
let gatedWrites = 0;

for (const file of sourceFiles(root)) {
  const source = readFileSync(file, 'utf8');
  if (!new RegExp(`\\.(${modelNames})\\.`).test(source)) continue;

  const exported = [];
  exportStart.lastIndex = 0;
  for (let m = exportStart.exec(source); m; m = exportStart.exec(source)) {
    exported.push({ at: m.index, name: m[1] ?? m[2] });
  }

  writeCall.lastIndex = 0;
  for (let m = writeCall.exec(source); m; m = writeCall.exec(source)) {
    writes++;
    const [, model, method] = m;
    const capability = MODELS[model];
    const line = source.slice(0, m.index).split('\n').length;
    // The write belongs to the nearest export ABOVE it, whatever that export is;
    // only a mutating handler can carry a gate.
    const enclosing = [...exported].reverse().find((e) => e.at < m.index);
    const handler = enclosing && MUTATING_HANDLERS.includes(enclosing.name) ? enclosing : null;

    if (!handler) {
      if (EXEMPT[file]) {
        unusedExemptions.delete(file);
        continue;
      }
      problems.push(
        `${file}:${line}  ${model}.${method}() is not inside an exported POST/PUT/PATCH/DELETE ` +
          `handler${enclosing ? ` (the nearest export above it is \`${enclosing.name}\`)` : ''}, so no ` +
          'capability gate can run in front of it. Move it behind a gated handler, ' +
          `or add ${file} to EXEMPT in this script with the reason it is sessionless.`,
      );
      continue;
    }

    const preamble = source.slice(handler.at, m.index);
    // Bounded, not paren-free. `[^)]*` could not cross the closing paren of a
    // nested call, so the idiomatic
    // `requireCapability(resolveOrgId(session), 'placements')` was reported as
    // ungated — the "cries wolf" direction this guard cannot afford. `[^;]`
    // keeps the match inside the one statement that opened the call.
    if (new RegExp(`requireCapability\\([^;]{0,200}?'${capability}'`).test(preamble)) {
      gatedWrites++;
      continue;
    }
    problems.push(
      `${file}:${line}  ${handler.name} writes ${model}.${method}() without ` +
        `requireCapability(…, '${capability}') in front of it. Gate the handler right after its ` +
        'session check, the way src/app/api/offers/route.ts does (#2364).',
    );
  }
}

// A stale exemption is drift in the other direction: it reads as a standing
// decision about a write path that is no longer there. Only meaningful against
// the real tree — a fixture root legitimately contains none of these files.
if (root === DEFAULT_ROOT) {
  for (const file of unusedExemptions) {
    problems.push(
      `${file} is listed in EXEMPT but no longer writes a gated model outside a handler — delete the entry.`,
    );
  }
}

if (problems.length > 0) {
  console.error('capability writers FAILED — a gated module has a write path that is not gated:\n');
  for (const problem of problems) console.error(`  • ${problem}`);
  console.error('\nSee src/lib/capabilityGate.ts and the header of this script.');
  process.exit(1);
}

console.log(
  `capability writers OK — ${writes} write(s) to ${Object.keys(MODELS).length} gated model(s) under ` +
    `${root}/: ${gatedWrites} behind a capability gate, ${writes - gatedWrites} in ` +
    `${Object.keys(EXEMPT).length} documented sessionless file(s).`,
);
