import { pageNumber } from '@/lib/listUrlState';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { readerLocale } from '@/i18n/requestLocale';
import { announcementImageUrl } from '@/lib/announcementImage';
import { resolveAnnouncementText, resolveAnnouncementLang, isAnnouncementFallback } from '@/lib/announcementText';
import { contentLang } from '@/lib/contentLanguage';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

// GET — paginated announcement history for the signed-in user. Admin
// broadcasts (POST /api/admin/announcements) always target every active user
// and the Announcement model carries no per-role/org/user targeting fields,
// so the only thing that varies per reader is *when they joined*.
//
// A user sees nothing that was broadcast before their account existed (#1161).
// An announcement is a message to the people who were there — "the meeting has
// started", "re-point your git remote today" — not a history lesson for
// whoever signs up next month; read weeks late it is noise at best and
// actively misleading at worst. This covers both surfaces that read this route:
// the dashboard card and the /announcements archive. The per-user notification
// bell already behaves this way for free (rows are created at broadcast time,
// so a later account simply has none). The full record stays available to
// admins at /admin/announcements, which is the sending log.
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const page = pageNumber(searchParams.get('page'));
  const pageSize = Math.min(50, Math.max(1, parseInt(searchParams.get('pageSize') || '10', 10) || 10));

  // The cutoff is read from the DB, never from the session/JWT: a token minted
  // before this shipped has no joinedAt claim, and a client-supplied date would
  // be a trivial way to read back the whole archive.
  const me = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { createdAt: true, preferredLanguage: true },
  });
  // A session pointing at a user row that no longer exists gets an empty feed
  // rather than the entire history.
  if (!me) return NextResponse.json({ announcements: [], total: 0, page, pageSize });
  // Nothing saved yet: the language this page is being read in, not English.
  const language = me.preferredLanguage ?? (await readerLocale());
  // Only the reader's OWN tenant's broadcasts (#2542, #2590). The archive used to
  // be every announcement ever sent by anyone, so a reader of the marketing
  // product saw the internship product's broadcasts on their dashboard card (and
  // the reverse) — and one person with an account in each world saw both feeds
  // in each. The recipients of a broadcast are scoped the same way on the
  // sending side (POST /api/admin/announcements); this is the reading side of the
  // same wall, and the middleware scopes nothing while MT_ENFORCE_ISOLATION is
  // off. A no-op for a single-tenant deployment.
  // Targeting (#1721): only SENT broadcasts, and a targeted one only for the
  // people it was delivered to — the bell rows it wrote are that list, so the
  // feed reads them rather than re-evaluating criteria that may have changed
  // since. An untargeted one (every row before #1721) stays everyone's.
  const mine = await prisma.notification.findMany({
    where: { userId: session.user.id, announcementId: { not: null } },
    select: { announcementId: true },
  });
  const deliveredToMe = mine.map((n) => n.announcementId).filter((v): v is string => !!v);
  const where = withinTenant(
    {
      createdAt: { gte: me.createdAt },
      status: 'SENT' as const,
      OR: [{ targeted: false }, { id: { in: deliveredToMe } }],
    },
    await tenantWhere(session),
  );

  const [total, announcements] = await Promise.all([
    prisma.announcement.count({ where }),
    prisma.announcement.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      // The attached image is referenced by URL, never inlined — selecting
      // `image: { id: true }` keeps the blob out of the JSON payload.
      select: {
        id: true,
        text: true,
        translations: true,
        link: true,
        createdAt: true,
        image: { select: { id: true, altText: true } },
      },
    }),
  ]);

  return NextResponse.json({
    // `text` is resolved server-side into this reader's language (#1163), so
    // every client — the card, the archive — stays a plain string renderer and
    // the per-locale bodies never travel to a browser that cannot use them.
    announcements: announcements.map(({ image, translations, ...a }) => {
      const text = resolveAnnouncementText({ text: a.text, translations }, language);
      return {
      ...a,
      text,
      // The language of `text` for its `lang` attribute (#3283): the locale
      // of the translation shown, else detected, else none.
      lang: contentLang(text, resolveAnnouncementLang({ translations }, language)) ?? null,
      // True when this announcement was written in other languages but not the
      // reader's — the UI says so instead of silently presenting a foreign
      // message as if it had been meant for them.
      languageFallback: isAnnouncementFallback({ translations }, language),
      imageUrl: image ? announcementImageUrl(a.id) : null,
      imageAlt: image?.altText ?? null,
      };
    }),
    total,
    page,
    pageSize,
  });
}
