import { pageNumber } from '@/lib/listUrlState';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { publishRealtime } from '@/lib/realtimeBus';
import { getServerDictionary } from '@/i18n/server';
import { renderNotification } from '@/lib/notificationText';
import { notificationTypeLabel } from '@/lib/notificationTypeLabel';
import { searchWhere } from '@/lib/searchText';
import type { Prisma } from '@prisma/client';

const markReadSchema = z.object({
  id: z.string().min(1).optional(),
  // Mark everything up to this instant: the newest row the reader was shown. A
  // row that arrived after it has not been seen by anybody.
  before: z.iso.datetime().optional(),
});

const READ_FILTERS = new Set(['all', 'read', 'unread']);

// Longest `q` the search accepts (#1646). A `contains` on a TEXT column is a
// scan; the cap keeps the pattern short and makes the parameter uninteresting
// to anyone probing it. Longer input is truncated rather than rejected — a
// pasted paragraph should narrow the list, not error.
const MAX_SEARCH_LENGTH = 100;

// GET — the current user's notifications. With no query params this returns
// the last 20 (unfiltered) + unread count, exactly as before (NotificationBell
// depends on this default shape). Optional `page`/`pageSize`/`read`/`type`/`q`
// params add pagination, filtering and text search for the /notifications
// history page.
//
// WHAT `q` CAN AND CANNOT SEE. It matches `Notification.text`, and `text` is
// null on every row written through the i18n contract (#921): those carry
// `params` and are rendered from the dictionary in the READER'S locale at
// display time, so the sentence the user is searching for exists only in the
// browser and never in a column. `q` therefore finds announcements and legacy
// rows, and misses the templated ones — searching the rendered label would mean
// re-rendering every row in every locale on the server, which is a different
// feature (deliberately out of scope here). The type filter is the usable
// handle on templated rows.
//
// That limitation is stated to the READER too, not only here: /notifications
// carries it as a hint under the search box and repeats it when a search
// matches nothing (`notifications.searchHint`). A silent "no notification
// matches your search" over a row that is sitting unfiltered one keystroke away
// reads as a broken search, which is worse than a narrow one.
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const page = pageNumber(searchParams.get('page'));
  const pageSize = Math.min(50, Math.max(1, parseInt(searchParams.get('pageSize') || '20', 10) || 20));
  const readParam = searchParams.get('read') || 'all';
  const read = READ_FILTERS.has(readParam) ? readParam : 'all';
  const type = searchParams.get('type') || undefined;
  const q = (searchParams.get('q') || '').trim().slice(0, MAX_SEARCH_LENGTH);

  // The web bell (#3573, src/components/notificationFeed.ts): the newest 20
  // rows and the unread count — no server-rendered `display` (the web renders
  // from type/params itself), no total, no type list. Two indexed queries and
  // no dictionary build, on a request every signed-in page makes. Any other
  // caller (the native app, /notifications) keeps the default shape below.
  //
  // `display=1` (#4116) adds each row's sentence, rendered here in the reader's
  // locale, vertical and terminology — the bell no longer carries the 31 KB
  // `notifications` namespace on every signed-in page to render it itself. The
  // feed asks for it only when a sentence is about to be read: a bell opening
  // (or hovered), or a new unread row raising a browser notification. The
  // 60-second poll stays the cheap read above.
  if (searchParams.get('view') === 'bell') {
    const [items, unread] = await Promise.all([
      prisma.notification.findMany({ where: { userId: session.user.id }, orderBy: { createdAt: 'desc' }, take: 20 }),
      prisma.notification.count({ where: { userId: session.user.id, read: false } }),
    ]);
    if (searchParams.get('display') !== '1') return NextResponse.json({ items, unread });
    const { t, locale } = await getServerDictionary();
    return NextResponse.json({ items: items.map((n) => ({ ...n, display: renderNotification(n, t, locale) })), unread });
  }

  const where = {
    userId: session.user.id,
    ...(read === 'unread' ? { read: false } : read === 'read' ? { read: true } : {}),
    ...(type ? { type } : {}),
    // See the note above: only rows that actually store their sentence.
    ...searchWhere<Prisma.NotificationWhereInput>(q ?? '', (text) => [{ text }]),
  };

  const [items, total, unread, typeRows] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: session.user.id, read: false } }),
    prisma.notification.findMany({
      where: { userId: session.user.id },
      distinct: ['type'],
      select: { type: true },
      orderBy: { type: 'asc' },
    }),
  ]);

  // `display` is each row rendered in the reader's locale and vertical — the
  // sentence the bell shows. Added for the native app (#2775), which cannot
  // carry the web dictionary; the web keeps rendering from `type`/`params`
  // itself, so the field is additive and the default shape is otherwise as it
  // was.
  const { t, locale } = await getServerDictionary();

  return NextResponse.json({
    items: items.map((n) => ({ ...n, display: renderNotification(n, t, locale) })),
    unread,
    total,
    page,
    pageSize,
    types: typeRows.map((r) => r.type),
    // #4070: the filter's labels, resolved here because the catalog and the
    // category labels are server knowledge the client dictionary lacks.
    typeLabels: Object.fromEntries(typeRows.map((r) => [r.type, notificationTypeLabel(r.type, t)])),
  });
}

// POST — mark notifications read: all, all up to { before }, or one via { id }.
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const parsed = markReadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
  }

  const { id, before } = parsed.data;
  const { count } = await prisma.notification.updateMany({
    where: {
      userId: session.user.id,
      read: false,
      ...(id ? { id } : {}),
      ...(before ? { createdAt: { lte: new Date(before) } } : {}),
    },
    data: { read: true },
  });
  // The reader's other tabs drop their badge now instead of on the next poll,
  // and so does the bell above the /notifications list.
  if (count > 0) publishRealtime([session.user.id], { type: 'notification' });
  return NextResponse.json({ ok: true });
}
