import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { collectPersonalData } from '@/lib/personalExport';
import { logActivity } from '@/lib/activity';
import { withTenantScope } from '@/lib/orgContext';
import { getServerDictionary } from '@/i18n/server';
import { renderNotification } from '@/lib/notificationText';

// GET — the current user downloads their own data as JSON (GDPR Art. 15 / 20).
// What is in the file, and what stays out of it, is src/lib/personalExport.ts.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // The file carries what the person wrote for nobody else (private notes,
  // private goals, their messages), so an admin looking through their eyes
  // does not get it. The admin's own path is the organization export.
  if (session.user.impersonatorId) {
    return NextResponse.json({ error: 'Cannot export personal data while impersonating', code: 'impersonating' }, { status: 403 });
  }
  return await withTenantScope(session, async () => {
  const id = session.user.id;

  const row = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true, orgId: true, email: true, fullName: true, role: true, phone: true, whatsapp: true,
      city: true, birthDate: true, university: true, department: true, graduationYear: true,
      skills: true, cvUrl: true, publicProfile: true, profileViews: true, createdAt: true, consentAt: true,
      displayName: true, bio: true, country: true, timezone: true, languages: true, skillLevels: true,
      interests: true, targetPosition: true, linkedinUrl: true, githubUrl: true, portfolioUrl: true,
      personalMeetingUrl: true, mentorCapacity: true, openToOffers: true, preferredLanguage: true,
      emailNotifications: true, notificationPrefs: true, lastLoginAt: true,
    },
  });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { orgId, ...user } = row;

  const [data, notifications] = await Promise.all([
    collectPersonalData({ id, email: user.email, orgId }),
    prisma.notification.findMany({ where: { userId: id }, select: { type: true, text: true, params: true, createdAt: true } }),
  ]);

  // i18n rows (#921) store params instead of text — render them in the user's
  // locale so the export carries the content, not just a key — and in the
  // user's product's words, the same dictionary the bell rendered them with.
  const { locale, t: dict } = await getServerDictionary();
  const renderedNotifications = notifications.map((n) => ({
    type: n.type,
    text: renderNotification(n, dict, locale),
    createdAt: n.createdAt,
  }));

  await logActivity({ action: 'account.export', actorId: id, actorEmail: user.email });

  const payload = { exportedAt: new Date().toISOString(), user, ...data, notifications: renderedNotifications };
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="my-data.json"`,
    },
  });
  });
}
