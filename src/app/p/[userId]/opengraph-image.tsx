import { ImageResponse } from 'next/og';
import { prisma } from '@/lib/prisma';
import { getCardDictionary, resolveRequestVertical } from '@/i18n/server';
import { toVerticalKey, type VerticalKey } from '@/lib/verticals';
import { THEME_COLOR } from '@/lib/accent';
import { hostBrand } from '@/lib/hostBrand';
import { cardFonts } from '@/lib/ogFonts';

// OpenGraph card for public profiles (#966, extracted from PR #1221): when a
// /p/<userId> link is shared on LinkedIn/WhatsApp/Slack/X, the scraper gets a
// 1200×630 PNG rendered from the same PII-safe field set as the page itself.
//
// Node runtime, not Edge — the query goes through the shared Prisma client.
export const runtime = 'nodejs';
// Static by Next's contract, so it names no product; the card itself does.
// A per-host alt needs generateImageMetadata, which moves the image to
// /opengraph-image/<id> on both hosts — a bigger change to every shared link
// than the two words dropped here.
export const alt = 'Public profile';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// The card wears the product of the host it is fetched from (docs/worlds.md).
// The accent is the browser-UI tint each world already uses (THEME_COLOR) —
// or, on a host bound to an organization with brand data (#2922), that
// organization's colour, and its palette's two lightest shades as the
// background (a brand without a palette keeps the world's background).
const BRAND_BACKGROUNDS: Record<VerticalKey, { light: string; tint: string }> = {
  INTERNSHIP: { light: '#EFF6FF', tint: '#E0E7FF' },
  MARKETING: { light: '#EFF6FF', tint: '#E0E7FF' },
};

export default async function OpengraphImage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const { userId } = await params;
  const world = await resolveRequestVertical();
  const { t } = await getCardDictionary();
  const brandName = t.publicProfile.poweredBy;
  const host = await hostBrand();
  const org = host.source === 'org' && host.vertical === world ? host : null;
  const BRAND_ACCENT = org ? org.themeColor : THEME_COLOR[world];
  const BRAND_BG = org?.palette ? org.palette[0] : BRAND_BACKGROUNDS[world].light;
  const BRAND_TINT = org?.palette ? org.palette[1] : BRAND_BACKGROUNDS[world].tint;

  // Same visibility gate as the page: only opted-in mentee/mentor profiles,
  // and only on the owner's own product's host.
  const found = await prisma.user.findFirst({
    where: { id: userId, publicProfile: true, role: { in: ['MENTEE', 'MENTOR'] } },
    select: {
      fullName: true,
      displayName: true,
      role: true,
      university: true,
      department: true,
      city: true,
      country: true,
      skills: true,
      targetPosition: true,
      bio: true,
      avatarUrl: true,
      org: { select: { vertical: true } },
    },
  });
  const user = found && toVerticalKey(found.org?.vertical) === world ? found : null;

  if (!user) {
    // Non-public and nonexistent profiles get the same generic brand card, so
    // the image response never reveals whether a given user id exists.
    return new ImageResponse(
      (
        <div
          style={{
            width: 1200,
            height: 630,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: BRAND_BG,
            fontFamily: 'sans-serif',
          }}
        >
          <div style={{ color: BRAND_ACCENT, fontSize: 48, fontWeight: 700 }}>{brandName}</div>
        </div>
      ),
      { width: 1200, height: 630, ...(await cardFonts()) }
    );
  }

  // avatarUrl is a relative path (/api/avatar/<id>), which satori cannot
  // fetch — embed the stored bytes as a data URI instead of dialing back
  // into our own HTTP server.
  let avatarSrc: string | null = null;
  if (user.avatarUrl) {
    const avatar = await prisma.avatarFile.findUnique({
      where: { userId },
      select: { data: true, contentType: true },
    });
    if (avatar) {
      avatarSrc = `data:${avatar.contentType};base64,${Buffer.from(avatar.data).toString('base64')}`;
    }
  }

  const headline = user.displayName || user.fullName;
  const location = [user.city, user.country].filter(Boolean).join(', ');
  const skills = (Array.isArray(user.skills) ? (user.skills as string[]) : []).slice(0, 5);
  const isMentor = user.role === 'MENTOR';
  const sub = isMentor ? t.publicProfile.mentor : (user.targetPosition ?? user.department ?? user.university ?? '');
  const initials = (headline ?? '?').slice(0, 2).toUpperCase();
  // Truncate in JS — satori does not support -webkit-box line clamping.
  const bio = user.bio && user.bio.length > 160 ? `${user.bio.slice(0, 157)}…` : user.bio;

  return new ImageResponse(
    (
      <div
        style={{
          width: 1200,
          height: 630,
          display: 'flex',
          flexDirection: 'column',
          background: `linear-gradient(135deg, ${BRAND_BG} 0%, ${BRAND_TINT} 100%)`,
          fontFamily: 'sans-serif',
          padding: 64,
        }}
      >
        {/* Header brand */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 48 }}>
          <div
            style={{
              width: 40,
              height: 40,
              background: BRAND_ACCENT,
              borderRadius: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div style={{ color: '#fff', fontSize: 22, fontWeight: 700 }}>{brandName.slice(0, 1).toLowerCase()}</div>
          </div>
          <div style={{ color: BRAND_ACCENT, fontSize: 22, fontWeight: 700, letterSpacing: '-0.5px' }}>
            {brandName}
          </div>
        </div>

        {/* Main card */}
        <div
          style={{
            flex: 1,
            background: '#ffffff',
            borderRadius: 24,
            padding: 48,
            display: 'flex',
            alignItems: 'center',
            gap: 48,
            boxShadow: '0 4px 32px rgba(30,64,175,0.10)',
          }}
        >
          {/* Avatar */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={user.fullName}
                width={140}
                height={140}
                style={{ borderRadius: 20, objectFit: 'cover', border: '3px solid #E0E7FF' }}
              />
            ) : (
              <div
                style={{
                  width: 140,
                  height: 140,
                  background: BRAND_BG,
                  borderRadius: 20,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 56,
                  fontWeight: 700,
                  color: BRAND_ACCENT,
                  border: '3px solid #E0E7FF',
                }}
              >
                {initials}
              </div>
            )}
          </div>

          {/* Text content */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 52, fontWeight: 800, color: '#111827', letterSpacing: '-1px' }}>
              {headline}
            </div>
            {sub && (
              <div style={{ fontSize: 26, color: BRAND_ACCENT, fontWeight: 600 }}>{sub}</div>
            )}
            {location && (
              <div style={{ fontSize: 22, color: '#6B7280', marginTop: 4 }}>{location}</div>
            )}
            {bio && (
              <div style={{ fontSize: 20, color: '#374151', marginTop: 12, lineHeight: 1.4 }}>
                {bio}
              </div>
            )}
            {skills.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
                {skills.map((s) => (
                  <div
                    key={s}
                    style={{
                      background: BRAND_BG,
                      color: BRAND_ACCENT,
                      borderRadius: 999,
                      padding: '6px 16px',
                      fontSize: 18,
                      fontWeight: 600,
                    }}
                  >
                    {s}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, ...(await cardFonts()) }
  );
}
