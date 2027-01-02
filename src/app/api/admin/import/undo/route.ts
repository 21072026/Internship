import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { hardDeleteUser } from '@/lib/accountErasure';
import { logActivity } from '@/lib/activity';
import { requirePermission } from '@/lib/authz';
import { logger } from '@/lib/logger';
import { IMPORTED_NO_LOGIN_PASSWORD } from '@/lib/menteeAccount';
import { withTenantScope } from '@/lib/orgContext';
import { withRequestScope } from '@/lib/requestContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

// The screen sends the import in parts: one person takes a few dozen statements.
const bodySchema = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(25) });

const WINDOW_MS = 24 * 60 * 60 * 1000;
/** `createdAt` and `updatedAt` of one insert are written a moment apart. */
const SAME_WRITE_MS = 5_000;

/**
 * POST — takes back what a people import has just created: the wrong file, the
 * columns mixed up. Only records nobody has worked with go. Who was edited, sent a
 * sign-in link, paired, or has a note, a document or an application stays and is
 * counted as `kept`; that person is removed one by one, with the password step of
 * /api/admin/users/[id]/erase. An account somebody can sign in to, or one that did
 * not come from an import within the last day, is never touched here.
 */
export async function POST(request: Request) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('user.erase', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;
    if (session.user.impersonatorId) {
      return NextResponse.json({ error: 'Cannot erase accounts while impersonating', code: 'impersonating' }, { status: 400 });
    }

    return withTenantScope(session, async () => {
      const parsed = bodySchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
      const ids = [...new Set(parsed.data.ids)];

      const found = await prisma.user.findMany({
        where: withinTenant(
          {
            id: { in: ids },
            role: 'MENTEE' as const,
            password: IMPORTED_NO_LOGIN_PASSWORD,
            lastLoginAt: null,
            createdAt: { gte: new Date(Date.now() - WINDOW_MS) },
            menteeRelations: { none: {} },
            applications: { none: {} },
            notesAboutMe: { none: {} },
            documents: { none: {} },
            companyInterests: { none: {} },
            interviewRequests: { none: {} },
            attributeValues: { none: {} },
            passwordResetTokens: { none: {} },
          },
          await tenantWhere(session),
        ),
        select: { id: true, createdAt: true, updatedAt: true },
      });

      let removed = 0;
      for (const user of found) {
        if (user.updatedAt.getTime() - user.createdAt.getTime() > SAME_WRITE_MS) continue;
        try {
          await hardDeleteUser(user.id);
          removed += 1;
        } catch (error) {
          // Something else refers to them by now, so they are not untouched.
          logger.error('Import undo failed for a person', { error });
        }
      }
      if (removed > 0) {
        await logActivity({
          action: 'users.bulk_import_undone',
          level: 'warning',
          actorId: session.user.id,
          actorEmail: session.user.email ?? null,
          detail: `removed ${removed}`,
          request,
        });
      }
      return NextResponse.json({ removed, kept: ids.length - removed });
    });
  });
}
