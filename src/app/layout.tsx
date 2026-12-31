import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import { EARLY_INPUT } from '@/lib/earlyInput';
import { PRINT_LIGHT } from '@/lib/printLight';
import { TRANSLATED_PAGE } from '@/lib/translatedPage';
import { isEmbeddedAppUserAgent } from '@/lib/embeddedApp';
import { getServerSession } from 'next-auth';
import './globals.css';
import { Providers } from './providers';
import { getLocale, getServerDictionary } from '@/i18n/server';
import { pageSiteUrl } from '@/lib/siteUrl';
import { pageTitleFor } from '@/lib/pageTitles';
import { LOCALE_PATH_HEADER } from '@/lib/localePath';
import { pageAlternates, socialMetadata } from '@/lib/pageMetadata';
import { shellDictionary } from '@/i18n/scope';
import { requestDictionary, resolveRequestVertical } from '@/i18n/server';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hasSessionCookie } from '@/lib/sessionCookie';
import { isAccentColor, resolveAccent, themeColorFor } from '@/lib/accent';
import { DENSITY_CLASS, resolveDensity } from '@/lib/density';
import { IS_DEMO_MODE } from '@/lib/demoMode';
import { APP_ENV } from '@/lib/appEnv';
import { replayConfig } from '@/lib/feedbackReplayRule';
import { DemoModeBanner } from '@/components/DemoModeBanner';
import { SystemThemeSync } from '@/components/SystemThemeSync';
import { ServiceWorkerRegistrar } from '@/components/ServiceWorkerRegistrar';
import { appleSplashLinks } from '@/lib/appleSplash';
import { applyHostBrandMetadata } from '@/lib/brandMetadata';
import { clientBrandOf, hostBrand, requestBrand } from '@/lib/hostBrand';
import { paletteCssVars, resolveAccentChoice } from '@/lib/brandRule';

// Vertical-aware tab title / app name (#2498): a marketing host/tenant reads
// its own product name instead of "Internship CRM" — the request brand's name
// (#2936), else the vertical's default. resolveRequestVertical is
// session-first, host-second, so it is right both signed-in (org vertical) and
// signed-out (host vertical).
export async function generateMetadata(): Promise<Metadata> {
  const vertical = await resolveRequestVertical();
  const isMarketing = vertical === 'MARKETING';
  const { t, product: productName } = await getServerDictionary();
  // A page that names nothing itself is named by its path (WCAG 2.4.2).
  const ownTitle = pageTitleFor((await headers()).get(LOCALE_PATH_HEADER), t);
  const metadata: Metadata = {
  // Absolute URLs for file-convention images (OG) follow the host that served
  // the page (#2488), never NEXTAUTH_URL.
  metadataBase: new URL(await pageSiteUrl()),
  // Each public page names itself and the template appends the product (#1376);
  // the default is the home page's. MARKETING's title starts with the
  // product's name: the marketing content probe (#2579) looks for it there.
  title: {
    default: ownTitle ? `${ownTitle} · ${productName}` : isMarketing ? t.seo.homeTitle.replace('{product}', productName) : t.seo.homeTitle,
    template: `%s · ${productName}`,
  },
  // MARKETING's description comes from its overlay (verticalOverlays.ts), so a
  // Turkish or German visitor reads it in their language, like the internship one.
  description: t.seo.homeDescription,
  // The canonical URL of every page: `./` resolves against the request path
  // and the metadataBase above, so it is always the host that served the page
  // with the query string dropped — a link shared with `?utm_…` or `?ref=`
  // does not become a second copy of the page in the index. Nothing below
  // overrides it; protected pages carry `noindex` anyway (NO_INDEX).
  // A language URL (#1386) is canonical to itself and names its two siblings;
  // pageAlternates() reads the path the middleware saw, because `./` would
  // resolve against the rewritten (English) path.
  alternates: await pageAlternates(),
  // The landing's share card (#1378); a page with its own copy replaces it
  // through pageMetadata(). The image is src/app/opengraph-image/route.ts.
  ...(await socialMetadata({
    title: isMarketing ? t.seo.homeTitle.replace('{product}', productName) : t.seo.homeTitle,
    description: t.seo.homeDescription,
  })),
  applicationName: productName,
  appleWebApp: { capable: true, statusBarStyle: 'default', title: productName },
  // The favicon / home-screen icon follow the vertical too (#2492). Both SVGs
  // live in public/: the file-based app/icon.svg convention cannot branch on
  // the host, and Next ignores it anyway once `icons` is set here. Each branch
  // carries a raster fallback after the SVG — Safari loads no SVG favicon and
  // would otherwise fall through to the implicit /favicon.ico, which is the
  // internship cap on both hosts.
  icons: {
    icon: isMarketing
      ? [
          { url: '/icon-core.svg', type: 'image/svg+xml' },
          { url: '/icon-core-192.png', type: 'image/png', sizes: '192x192' },
        ]
      : [
          { url: '/icon.svg', type: 'image/svg+xml' },
          { url: '/favicon.ico', sizes: 'any' },
        ],
    apple: isMarketing ? '/apple-touch-icon-core.png' : '/apple-touch-icon.png',
    // iOS launch screens for the installed app (#2084). Safari ignores the
    // manifest here and wants one media-matched <link> per device resolution,
    // so the list — and the images under public/splash/ — are both generated
    // from the device table in lib/appleSplash.ts. One set per product mark.
    other: appleSplashLinks(isMarketing ? 'core' : ''),
  },
  };
  // A host mapped to an organization that carries brand data (#2922) wears that
  // brand on what an installed app shows — its name and its icon set. Only then:
  // a default brand leaves everything above exactly as it was.
  const brand = await hostBrand();
  if (brand.source === 'org') applyHostBrandMetadata(metadata, brand);
  return metadata;
}

// The browser-UI tint follows the vertical (#2492) — `themeColorFor` is the
// one place the two colours live, shared with the /messages viewport and the
// manifest. resolveRequestVertical is cached per request, so this is free.
export async function generateViewport(): Promise<Viewport> {
  const vertical = await resolveRequestVertical();
  // An organization brand (#2922) — the signed-in person's own, else the
  // host's — tints the browser with its colour; a default brand keeps the
  // vertical's.
  const brand = await requestBrand();
  return {
  themeColor: brand.source === 'org' ? brand.themeColor : themeColorFor(vertical),
  // Shrink the layout viewport when the on-screen keyboard opens instead of
  // letting it overlay the page, so a full-height screen (the chat shell, #1006)
  // keeps its composer above the keyboard rather than behind it.
  interactiveWidget: 'resizes-content',
  };
}

// Runs before paint to set the dark class from the saved preference or the OS,
// so there's no light flash. Mirrors the server-side cookie read below.
// `theme=system` is an explicit stored value (#2078), not the absence of one:
// it is resolved here through matchMedia, which is why SSR can leave the class
// off and this script still paints the right theme on the first frame.
const NO_FLASH = `(function(){try{var h=document.documentElement;var p=function(n,a){var m=document.cookie.match(new RegExp('(?:^|; )'+n+'=([^;]+)'));if(m)return decodeURIComponent(m[1]);var v=null;try{v=localStorage.getItem(n);}catch(e){}return v||h.getAttribute(a);};var e=p('theme','data-theme-pref');var d;if(e==='dark')d=true;else if(e==='light')d=false;else d=!!(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);h.classList.toggle('dark',d);var fe=p('fontSize','data-font-size-pref');if(fe==='sm'||fe==='lg'||fe==='xl')h.classList.add('font-'+fe);h.classList.toggle('density-compact',p('density','data-density-pref')==='compact');}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  // Same vertical overlay the server dictionary gets (#2354), so the client
  // payload and server render agree. INTERNSHIP resolves to an empty overlay,
  // so this is identical to the base client dict for today's product.
  //
  // Overlay FIRST, strip after (#2475): the deep merge ADDS a namespace the
  // base does not have, so stripping first meant every server-only namespace
  // the overlay touches — `landing` above all — was merged back into the
  // browser payload on a marketing host.
  // The overlay's `{product}` is filled with the request brand's name (#2936),
  // and the org's terminology (#1629) swapped in — the one requestDictionary()
  // that getServerDictionary() returns too.
  const vertical = await resolveRequestVertical();
  // Only the shell namespaces (#2987): each top-level layout adds its own
  // through <I18nScope> (src/i18n/scope.tsx, scripts/i18n-scopes.mjs).
  const { t: fullDict } = await requestDictionary(locale);
  const dict = shellDictionary(fullDict);
  const cookieStore = await cookies();
  // Inside the native app's web view (src/lib/embeddedApp.ts).
  const requestHeaders = await headers();
  const embeddedApp = isEmbeddedAppUserAgent(requestHeaders.get('user-agent'));
  const nonce = requestHeaders.get('x-nonce') ?? undefined;
  let theme = cookieStore.get('theme')?.value;
  let fontSize = cookieStore.get('fontSize')?.value;
  let accent = cookieStore.get('accent')?.value;
  let density = cookieStore.get('density')?.value;
  // No device cookie yet? Fall back to the signed-in user's saved preferences
  // so they follow them across devices (the no-flash script still handles OS default).
  // Signed-out visitors have none, and this layout wraps every page — so gate on
  // the session cookie rather than paying a session decode per view (#1197).
  if ((!theme || !fontSize || !accent || !density) && (await hasSessionCookie())) {
    try {
      const session = await getServerSession(authOptions);
      if (session?.user?.id) {
        const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { theme: true, fontSize: true, accentColor: true, density: true } });
        if (!theme && u?.theme) theme = u.theme;
        if (!fontSize && u?.fontSize) fontSize = u.fontSize;
        if (!accent && u?.accentColor) accent = u.accentColor;
        if (!density && u?.density) density = u.density;
      }
    } catch { /* ignore */ }
  }
  const fontSizeClass = fontSize === 'sm' || fontSize === 'lg' || fontSize === 'xl' ? `font-${fontSize}` : undefined;
  const densityClass = resolveDensity(density) === 'compact' ? DENSITY_CLASS : undefined;
  // The organization brand (#2922): its default accent (possibly its own
  // palette, written below as --brand-* variables that globals.css bridges to
  // the accent ramp) — only when the brand comes from an organization. A
  // default brand takes the line it always took.
  const brand = await requestBrand();
  // The public demo runs the preview image. A prospect should see the product as
  // it is sold, not our environment markers: the product blue, and no "preview"
  // badge (globals.css, html[data-demo]). The demo banner says where they are.
  const demoAccent = IS_DEMO_MODE ? 'blue' : undefined;
  const accentAttr = brand.source === 'org' ? resolveAccentChoice(accent, brand, isAccentColor) : resolveAccent(accent ?? demoAccent, vertical);
  const brandStyle = brand.source === 'org' && brand.palette ? (paletteCssVars(brand.palette) as React.CSSProperties) : undefined;

  return (
    <html
      lang={locale}
      className={[theme === 'dark' ? 'dark' : undefined, fontSizeClass, densityClass].filter(Boolean).join(' ') || undefined}
      data-accent={accentAttr}
      style={brandStyle}
      // The preferences this request resolved (cookie, else the signed-in
      // user's saved value). The no-flash script falls back to these when the
      // device itself has stored nothing, so a preference that lives only in
      // the account still paints correctly on the first frame instead of being
      // overruled by the OS setting.
      data-theme-pref={theme || undefined}
      data-font-size-pref={fontSize || undefined}
      data-density-pref={density || undefined}
      data-embedded-app={embeddedApp ? '' : undefined}
      data-demo={IS_DEMO_MODE ? '' : undefined}
      suppressHydrationWarning
    >
      <head>
        {/* The nonce the middleware minted for this request (#1552): the strict
            CSP allows this inline script by it, not by 'unsafe-inline'. The
            browser hides a nonce from the DOM once parsed, so hydration reads
            "" there — hence suppressHydrationWarning, not a real mismatch. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: NO_FLASH + PRINT_LIGHT + TRANSLATED_PAGE + EARLY_INPUT }} />
      </head>
      <body>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:top-2 focus:left-2 focus:rounded-lg focus:bg-blue-600 focus:px-4 focus:py-2 focus:text-white"
        >
          {fullDict.a11y.skipToContent}
        </a>
        {/* Keeps a `system` theme preference following the OS while the tab
            is open (#2078). Renders nothing. */}
        <SystemThemeSync />
        {/* Registers /sw.js on every route, signed in or not (#1550) — the
            offline fallback and the install prompt used to exist only behind
            login. Renders nothing. */}
        <ServiceWorkerRegistrar />
        {/* The bug-report replay switch is read at REQUEST time (#3131), so an
            env change takes effect without a rebuild. */}
        <Providers locale={locale} dict={dict} vertical={vertical} brand={clientBrandOf(brand)} feedbackReplay={replayConfig(process.env, APP_ENV)}>
          {/* Public demo (#966) — above everything, on every route, so a visitor
              never mistakes the demo for their own tenant. */}
          {IS_DEMO_MODE && <DemoModeBanner />}
          {children}
        </Providers>
      </body>
    </html>
  );
}
