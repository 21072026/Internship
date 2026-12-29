import { test as base, type Browser, type BrowserContext, type Page } from 'playwright/test';

/**
 * What `import { test, expect } from '@playwright/test'` means inside e2e/
 * (e2e/tsconfig.json maps the name here).
 *
 * WHY. Two windows after a navigation made specs fail at random, one or two
 * different ones per scheduled run, and each was being fixed one spec at a time:
 *
 *   1. STREAMED SUSPENSE. For up to ~300ms after a full page load the document
 *      holds two copies of the page segment (`settleStreamedSuspense` in
 *      helpers/auth.ts has the full story). Strict mode throws on the first
 *      query, so the assertion never gets to poll.
 *   2. HYDRATION. A server-rendered button is visible and enabled before React
 *      has attached its handler. A click in that window succeeds and does
 *      nothing, and the test then waits for a result that cannot come.
 *
 * `gotoSettled` covers the first, but only where somebody remembered it: most
 * `page.goto()` calls do not use it. So the wait belongs to the navigation
 * itself, for every page a spec opens, in any context.
 *
 * A WAIT, NOT A MASK. It is bounded and never throws. A copy that stays, or a
 * button that never hydrates, is still there afterwards, and the spec's own
 * assertion reports it.
 *
 * The same file closes the contexts a test opened with `browser.newContext()`
 * and left open. Their pages kept polling and kept an SSE stream open for the
 * rest of the shard: five signed-in admin pages were still calling the API
 * five minutes after their test had ended.
 */

const SETTLE_TIMEOUT = 5_000;
const patched = new WeakSet<object>();

/** Resolves once the streamed copy is gone and the page's buttons are hydrated. */
async function settle(page: Page) {
  await page
    .waitForFunction(
      () => {
        if (document.querySelector('body > div[hidden][id^="S:"]')) return false;
        // Not an app page (a mock server, an XML/JSON document, about:blank).
        if (!document.querySelector('script[src*="/_next/"]')) return true;
        const buttons = Array.from(document.querySelectorAll('button'));
        return buttons.every((b) => Object.keys(b).some((k) => k.startsWith('__reactProps$')));
      },
      undefined,
      { timeout: SETTLE_TIMEOUT }
    )
    // React marks a button while it is still rendering; effects run after the
    // commit. A window-level shortcut (`n` on a lead) is attached in an effect,
    // so a key pressed right here was lost. Idle means both are through.
    .then(() => page.evaluate(() => new Promise<void>((done) => requestIdleCallback(() => done(), { timeout: 1_000 }))))
    .catch(() => {});
}

function patchPage(page: Page) {
  if (patched.has(page)) return;
  patched.add(page);
  // waitForURL: a sign-in ends in a redirect to the landing page, a full load
  // that no goto() of the spec ever sees.
  for (const name of ['goto', 'reload', 'goBack', 'goForward', 'waitForURL'] as const) {
    const original = (page[name] as (...args: unknown[]) => Promise<unknown>).bind(page);
    (page as unknown as Record<string, unknown>)[name] = async (...args: unknown[]) => {
      const result = await original(...args);
      await settle(page);
      return result;
    };
  }
}

function patchContext(context: BrowserContext) {
  if (patched.has(context)) return;
  patched.add(context);
  context.pages().forEach(patchPage);
  // Emitted before newPage() resolves, and for popups as well.
  context.on('page', patchPage);
}

function patchBrowser(browser: Browser) {
  if (patched.has(browser)) return;
  patched.add(browser);
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    patchContext(context);
    return context;
  };
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...args) => {
    const page = await newPage(...args);
    patchPage(page);
    return page;
  };
}

// The worker's browser, once a test has asked for one. The per-test fixture
// below reads it here instead of depending on `browser`, which would launch
// Chromium for every browserless `*.unit.spec.ts` too.
let launched: Browser | null = null;

export * from 'playwright/test';

export const test = base.extend<{ closeLeftOpenContexts: void }>({
  browser: [
    async ({ browser }, use) => {
      patchBrowser(browser);
      launched = browser;
      await use(browser);
      launched = null;
    },
    { scope: 'worker' },
  ],
  // Contexts that existed before the test (opened in a beforeAll and shared by
  // a serial file) are left alone.
  closeLeftOpenContexts: [
    async ({}, use) => {
      const before = new Set(launched?.contexts() ?? []);
      await use();
      for (const context of launched?.contexts() ?? []) {
        if (!before.has(context)) await context.close().catch(() => {});
      }
    },
    { auto: true },
  ],
});
