import { gunzipSync } from 'node:zlib';
import { NextResponse, after } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { listMyFeedbackReports } from '@/lib/myFeedbackReports';
import { enforceRateLimit } from '@/lib/rateLimit';
import { withRequestScope } from '@/lib/requestContext';
import { APP_VERSION, GIT_SHA } from '@/lib/version';
import { APP_ENV } from '@/lib/appEnv';
import { announceSupportReport } from '@/lib/supportReportNotify';
import { buildSupportAttachments } from '@/lib/supportMessageRequest';
import { IS_DEMO_MODE } from '@/lib/demoMode';
import { SUPPORT_ATTACHMENT_MAX_COUNT } from '@/lib/supportAttachments';
import {
  FEEDBACK_CONTEXT_MAX_BYTES,
  FEEDBACK_DESCRIPTION_MAX,
  maskUrl,
  sanitizeFeedbackContext,
} from '@/lib/feedbackContext';
import {
  FEEDBACK_REPLAY_MAX_BYTES,
  FEEDBACK_REPLAY_MAX_JSON_BYTES,
  checkReplayEvents,
  isGzip,
  replayConfig,
} from '@/lib/feedbackReplayRule';

// In-app bug / feedback report (#3130). Any signed-in role may send one; the
// row lands in the reporter's own org and is read only through
// /api/admin/support/reports. The browser's context is re-sanitized here
// (feedbackContext.ts) — the client masked it already, but a body is never
// trusted — and version/env/user agent are stamped by the server.
// A session replay (#3131) is accepted only while the switch is on, and only
// as a gzip that decodes, within a ceiling, to rrweb events.

const schema = z.object({
  type: z.enum(['BUG', 'FEEDBACK']),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  description: z.string().trim().min(1).max(FEEDBACK_DESCRIPTION_MAX),
  contactAllowed: z.enum(['true', 'false']),
  url: z.string().max(4096).optional().default(''),
  // Empty allowed: the regex also judges the default, so a client that omits
  // the field was refused with a bare 400.
  viewport: z.string().regex(/^(\d{1,5}x\d{1,5})?$/).optional().default(''),
  context: z.string().max(FEEDBACK_CONTEXT_MAX_BYTES).optional().default('{}'),
});

// The caller's own reports (#3877): what they sent and what became of it —
// never the files, the context or another person's report.
export async function GET(request: Request) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return withTenantScope(session, async () => NextResponse.json({ reports: await listMyFeedbackReports(session) }));
  });
}

export async function POST(request: Request) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    // Per person, not per IP: a report may carry 10 MB of images.
    const limited = enforceRateLimit(request, 'support-report', { limit: 5, windowMs: 15 * 60 * 1000, subject: session.user.id });
    if (limited) return limited;

    return withTenantScope(session, async () => {
      if (!request.headers.get('content-type')?.includes('multipart/form-data')) {
        return NextResponse.json({ error: 'Expected multipart/form-data' }, { status: 415 });
      }
      const form = await request.formData().catch(() => null);
      if (!form) return NextResponse.json({ error: 'Invalid multipart request' }, { status: 400 });

      const fields: Record<string, string> = {};
      const screenshots: File[] = [];
      const files: File[] = [];
      const replays: File[] = [];
      for (const [key, value] of form.entries()) {
        if (typeof value === 'string') fields[key] = value;
        // The demo keeps no file of a visitor's; the report itself is still taken.
        else if (IS_DEMO_MODE) continue;
        else if (key === 'screenshot') screenshots.push(value);
        else if (key === 'files') files.push(value);
        else if (key === 'replay') replays.push(value);
      }
      const parsed = schema.safeParse(fields);
      if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
      if (screenshots.length > 1) return NextResponse.json({ error: 'One screenshot at most' }, { status: 400 });
      if (screenshots.length + files.length > SUPPORT_ATTACHMENT_MAX_COUNT) {
        return NextResponse.json({ error: `Too many attachments (max ${SUPPORT_ATTACHMENT_MAX_COUNT})` }, { status: 400 });
      }
      // Same type / size / magic-byte rules as every support upload.
      const shot = await buildSupportAttachments(screenshots);
      if (!shot.ok) return NextResponse.json({ error: shot.error }, { status: shot.status });
      if (shot.attachments.some((a) => !a.contentType.startsWith('image/'))) {
        return NextResponse.json({ error: 'Screenshot must be an image' }, { status: 400 });
      }
      const extra = await buildSupportAttachments(files);
      if (!extra.ok) return NextResponse.json({ error: extra.error }, { status: extra.status });

      let replay: Buffer | null = null;
      if (replays.length > 0) {
        if (replays.length > 1) return NextResponse.json({ error: 'One replay at most' }, { status: 400 });
        if (!replayConfig(process.env, APP_ENV).enabled) {
          return NextResponse.json({ error: 'Session replay is off', code: 'replay_disabled' }, { status: 400 });
        }
        const file = replays[0];
        if (file.size === 0 || file.size > FEEDBACK_REPLAY_MAX_BYTES) {
          return NextResponse.json({ error: 'Replay too large', code: 'replay_too_large' }, { status: 400 });
        }
        const bytes = Buffer.from(await file.arrayBuffer());
        let events: unknown;
        try {
          if (!isGzip(bytes)) throw new Error('not gzip');
          events = JSON.parse(gunzipSync(bytes, { maxOutputLength: FEEDBACK_REPLAY_MAX_JSON_BYTES }).toString('utf8'));
        } catch {
          return NextResponse.json({ error: 'Invalid replay', code: 'replay_invalid' }, { status: 400 });
        }
        if (checkReplayEvents(events)) {
          return NextResponse.json({ error: 'Invalid replay', code: 'replay_invalid' }, { status: 400 });
        }
        replay = bytes;
      }

      let rawContext: unknown = {};
      try {
        rawContext = JSON.parse(parsed.data.context);
      } catch {
        return NextResponse.json({ error: 'Invalid context' }, { status: 400 });
      }

      const d = parsed.data;
      const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { orgId: true } });
      const orgId = me?.orgId ?? resolveOrgId(session) ?? (await defaultOrgId());

      const report = await prisma.supportReport.create({
        data: {
          orgId,
          userId: session.user.id,
          type: d.type,
          rating: d.rating ?? null,
          description: d.description,
          url: maskUrl(d.url),
          appVersion: `${APP_VERSION} (${GIT_SHA})`.slice(0, 64),
          env: APP_ENV,
          userAgent: (request.headers.get('user-agent') ?? '').slice(0, 512),
          viewport: d.viewport,
          context: sanitizeFeedbackContext(rawContext) as object,
          contactAllowed: d.contactAllowed === 'true',
          // `altText` (#3441) belongs to a support-conversation image; a report
          // file has no such column, so only the file's own fields go in.
          files: {
            create: [
              ...shot.attachments.map(({ altText: _alt, ...a }) => ({ ...a, kind: 'SCREENSHOT' as const })),
              ...extra.attachments.map(({ altText: _alt, ...a }) => ({ ...a, kind: 'ATTACHMENT' as const })),
              ...(replay
                ? [{ kind: 'REPLAY' as const, filename: 'replay.json.gz', contentType: 'application/gzip', size: replay.length, data: replay }]
                : []),
            ],
          },
        },
        select: { id: true },
      });

      // The support team is told after the response (#3132): a slow mail relay
      // or Slack must not hold the reporter's Send button.
      after(() => announceSupportReport(report.id));
      return NextResponse.json({ id: report.id }, { status: 201 });
    });
  });
}
