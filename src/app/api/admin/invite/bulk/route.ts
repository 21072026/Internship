import { demoBulkRefusal } from '@/lib/demoUploads';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { resolveOrgId } from '@/lib/orgScope';
import { withTenantScope } from '@/lib/orgContext';
import { enforceRateLimit } from '@/lib/rateLimit';
import { findPossibleDuplicates } from '@/lib/duplicateDetection';
import { createInvitation, discardInvitation, invitationOrgWhere } from '@/lib/inviteCreate';
import { worldOfOrg, worldUserWhere } from '@/lib/userWorld';
import { locales } from '@/i18n/config';
import { mailQueueNotice } from '@/lib/mailOutbox';
import { bulkInvitationLane, fanOutWidth, mailPolicy } from '@/lib/mailWorkerRule';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { WITHOUT_ACCESS_WHERE } from '@/lib/menteeAccount';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import {
  BULK_INVITE_MAX_CHARS,
  BULK_INVITE_ROLES,
  mapWithConcurrency,
  parseBulkInvite,
  summarizeBulkInvite,
  validateBulkInvite,
  type BulkInviteReportRow,
} from '@/lib/bulkInvite';
import { logger } from '@/lib/logger';

// POST /api/admin/invite/bulk — one paste, one preview, one send (#2070).
//
// Two modes over ONE validator (src/lib/bulkInvite.ts): `dryRun: true` returns
// the verdict, `dryRun` absent creates exactly the rows that verdict called
// invitable. Both answer 200 with the full per-row report — a 500 in the middle
// of 300 addresses tells the admin nothing about what did or did not happen.
//
// Creation goes through createInvitation(), the same path the single-address
// form uses, so orgId (#678), the auto-pairing pointers and the mail template
// cannot drift between the two entry points.

const schema = z.object({
  rows: z.string().min(1).max(BULK_INVITE_MAX_CHARS),
  defaultRole: z.enum(BULK_INVITE_ROLES),
  dryRun: z.boolean().optional(),
  // One language for the whole paste (#1720). A roster is normally one cohort,
  // and the alternative — a per-row language column — is a parsing feature
  // nobody asked for. Omitted → the admin's own UI language, resolved below.
  locale: z.enum(locales).optional().nullable(),
});

// Duplicate pre-flight is a full mentee scan per row, so it is only worth
// running for a roster a human is about to read. Beyond this the report keeps
// its shape and simply carries no `possibleDuplicates`.
const DUPLICATE_SCAN_MAX_ROWS = 100;

// Chunked so a 5 000-address paste never builds one enormous IN (...) list.
const LOOKUP_CHUNK = 500;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function POST(request: Request) {
  try {
    // Checked in the handler, not in middleware: inviting a whole roster is an
    // admin act, and a MENTOR (who may invite a single mentee) gets a 403 here.
    const gate = await requirePermission('org.invite', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;

    // Per user, not just per IP: several admins behind one office NAT should
    // not spend each other's budget, and one admin cannot loop the send.
    const limited = enforceRateLimit(request, `invite-bulk:${session.user.id}`, {
      limit: 10,
      windowMs: 10 * 60 * 1000,
    });
    if (limited) return limited;

    return await withTenantScope(session, async () => {
      const parsedBody = schema.safeParse(await request.json().catch(() => null));
      if (!parsedBody.success) {
        return NextResponse.json(
          { error: 'Validation failed', details: z.flattenError(parsedBody.error) },
          { status: 400 },
        );
      }
      const { defaultRole } = parsedBody.data;
      const dryRun = parsedBody.data.dryRun === true;
      const demo = demoBulkRefusal(!dryRun);
      if (demo) return demo;
      // #1720: same precedence as the single-address form — the admin's explicit
      // choice, then their own UI language, then (null) the deployment default.
      const bulkInviter = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { preferredLanguage: true },
      });
      const inviteLocale = parsedBody.data.locale ?? bulkInviter?.preferredLanguage ?? null;
      const orgId = resolveOrgId(session);

      const parsed = parseBulkInvite(parsedBody.data.rows);
      const candidates = [...new Set(parsed.rows.map((r) => r.email.trim().toLowerCase()).filter(Boolean))];

      const existingUserEmails = new Set<string>();
      const pendingInviteEmails = new Set<string>();
      // On this organization's list, never given a password (WITHOUT_ACCESS_WHERE).
      const needsAccessEmails = new Set<string>();
      const tenant = await tenantWhere(session);
      const signsPeopleIn = !(await requireCapability(orgId, 'mentorship'));
      const now = new Date();
      // WORLDS (#2590). Both pre-flight questions — "does this address already
      // have an account?" and "is there already a live invitation for it?" — are
      // asked about the INVITER'S product only, exactly like the single-address
      // form (/api/invite). A mailbox can hold an internship account and a
      // marketing account; a row whose address lives only in the other world is
      // invitable here (the acceptance creates the second, independent account)
      // and is reported as a plain `invite`, so the report can't be read as a
      // probe of who holds an account in a product the admin does not run. A
      // single-world deployment gets the same two sets it always did.
      const inviterWorld = await worldOfOrg(orgId);
      const pendingOrgWhere = await invitationOrgWhere(orgId);
      for (const part of chunk(candidates, LOOKUP_CHUNK)) {
        const users = await prisma.user.findMany({
          where: { email: { in: part }, ...worldUserWhere(inviterWorld) },
          select: { email: true },
        });
        for (const u of users) existingUserEmails.add(u.email.toLowerCase());
        if (signsPeopleIn && users.length > 0) {
          const records = await prisma.user.findMany({
            where: withinTenant({ email: { in: part }, role: 'MENTEE' as const, ...WITHOUT_ACCESS_WHERE }, tenant),
            select: { email: true },
          });
          for (const r of records) needsAccessEmails.add(r.email.toLowerCase());
        }
        const tokens = await prisma.invitationToken.findMany({
          where: { email: { in: part }, ...pendingOrgWhere, used: false, expiresAt: { gt: now } },
          select: { email: true },
        });
        for (const t of tokens) if (t.email) pendingInviteEmails.add(t.email.toLowerCase());
      }

      const report = validateBulkInvite(parsed, {
        defaultRole,
        existingUserEmails,
        pendingInviteEmails,
        needsAccessEmails,
      });

      // Warn-only look-alike check (#841), same as the CSV importer.
      const named = parsed.rows.filter((r) => r.fullName);
      if (named.length <= DUPLICATE_SCAN_MAX_ROWS) {
        const byRow = new Map(report.map((r) => [r.row, r]));
        for (const raw of named) {
          const entry = byRow.get(raw.row);
          if (!entry || entry.status !== 'invite' || !raw.fullName) continue;
          const matches = await findPossibleDuplicates({ orgId, fullName: raw.fullName });
          if (matches.length > 0) {
            entry.possibleDuplicates = matches.map((m) => ({ id: m.id, fullName: m.fullName, matchedOn: m.signals }));
          }
        }
      }

      const summary = summarizeBulkInvite(report);
      if (dryRun) {
        return NextResponse.json({ dryRun: true, truncated: parsed.truncated, created: 0, ...summary, rows: report });
      }

      // Real run — create exactly the rows the verdict called invitable.
      const byRowNumber = new Map(parsed.rows.map((r) => [r.row, r]));
      const toSend = report.filter((r) => r.status === 'invite');
      let created = 0;
      // Of the mailed invitations, the ones waiting on the mail queue (#2951).
      let queued = 0;
      // The lane and the width follow MAIL_QUEUE_LANES (#2951): with the
      // TRANSACTIONAL lane queued, every invitation goes through it — a paste
      // of 300 addresses is not 300 people at a sign-in screen, so it must not
      // spend the critical reserve — one enqueue at a time, and the mail
      // queue paces the relay. Without it, the invitation's own lane and the
      // four in flight it always had (fanOutWidth).
      const policy = mailPolicy(process.env);
      const lane = bulkInvitationLane(policy);
      await mapWithConcurrency(toSend as BulkInviteReportRow[], fanOutWidth(policy, lane ?? 'CRITICAL'), async (entry) => {
        const raw = byRowNumber.get(entry.row);
        try {
          const result = await createInvitation({
            actor: { id: session.user.id, email: session.user.email },
            orgId,
            email: entry.email,
            label: raw?.label ?? null,
            role: entry.role,
            locale: inviteLocale,
            request,
            lane,
          });
          if (result.mailError) {
            // Not half-created: the token goes away with the failed send, so
            // the address can be retried by pasting it again.
            await discardInvitation(result.invitationId);
            entry.status = 'error';
            entry.reason = 'send_failed';
            return;
          }
          if (result.emailQueued) queued++;
          // "The transport did not throw" is NOT "the mail was delivered"
          // (#1431): sendEmail() answers SKIPPED without throwing in demo mode
          // and on any env with no SMTP_USER. Carry the transport's own verdict
          // into the row so a created-but-unmailed invitation cannot be
          // reported as one that was sent.
          entry.emailSent = result.emailSent;
          // Its link, only when it was not mailed: GET /api/invite withholds
          // the token of every invitation that has an email address, so this
          // response is the admin's one chance to keep a link they now have to
          // deliver by hand.
          if (!result.emailSent) entry.registerUrl = result.registerUrl;
          created++;
        } catch (err) {
          logger.error('Bulk invite row failed', { error: err });
          entry.status = 'error';
          entry.reason = 'send_failed';
        }
      });

      const outcome = summarizeBulkInvite(report);

      await logActivity({
        action: 'invite.bulk_created',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        detail: `created ${created}/${summary.invitable} · emailed ${outcome.emailed} · ${defaultRole}`,
        request,
      });

      return NextResponse.json({
        dryRun: false,
        truncated: parsed.truncated,
        created,
        ...outcome,
        rows: report,
        // How many wait on the mail queue and roughly how long they take at
        // this environment's pace (#2951) — the board says so.
        ...(queued > 0 ? { mailQueue: await mailQueueNotice(queued, { orgId }) } : {}),
      });
    });
  } catch (error) {
    logger.error('Bulk invite error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
