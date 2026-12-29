import { test, expect, type BrowserContext, type Page } from '@playwright/test';

// The harness itself (#4311): e2e/support/test.ts makes every navigation wait
// for React's streamed copy to go and for the buttons to be hydrated, and closes
// the contexts a test left open. If the mapping in e2e/tsconfig.json is lost,
// every spec silently falls back to the plain Playwright `test` and the random
// failures return, so this file is what notices. The page is a stub: the delays
// are fixed, and nothing here needs the database.

const HTML = `<!doctype html><title>stub</title>
<body>
  <main><button data-testid="save" type="button">Save</button></main>
  <div hidden id="S:0"><button data-testid="save" type="button">Save</button></div>
  <script src="/_next/static/stub.js"></script>
</body>`;

// The copy goes after 300 ms, the handler arrives after 600 ms.
const SCRIPT = `
  setTimeout(() => document.getElementById('S:0').remove(), 300);
  setTimeout(() => {
    for (const b of document.querySelectorAll('button')) {
      b['__reactProps$stub'] = {};
      b.addEventListener('click', () => { b.textContent = 'Saved'; });
    }
  }, 600);`;

async function stub(page: Page) {
  await page.route('**/settle-stub', (r) => r.fulfill({ contentType: 'text/html', body: HTML }));
  await page.route('**/_next/static/stub.js', (r) => r.fulfill({ contentType: 'text/javascript', body: SCRIPT }));
}

/** One click and no retry: it works only when the navigation has waited. */
async function clickAtOnce(page: Page) {
  await page.getByTestId('save').click();
  await expect(page.getByTestId('save')).toHaveText('Saved', { timeout: 1_000 });
}

test('goto and reload return once the page is single and hydrated', async ({ page }) => {
  await stub(page);
  await page.goto('/settle-stub');
  await clickAtOnce(page);
  await page.reload();
  await clickAtOnce(page);
});

// A sign-in lands on its page by a redirect: the spec only sees waitForURL.
test('waitForURL waits for the page a redirect ends on', async ({ page }) => {
  await stub(page);
  await page.route('**/settle-redirect', (r) =>
    r.fulfill({ contentType: 'text/html', body: `<script>location.assign('/settle-stub')</script>` })
  );
  await page.goto('/settle-redirect', { waitUntil: 'commit' });
  await page.waitForURL('**/settle-stub');
  await clickAtOnce(page);
});

test.describe('a second context', () => {
  let left: BrowserContext | undefined;

  test('waits too', async ({ browser }) => {
    left = await browser.newContext();
    const page = await left.newPage();
    await stub(page);
    await page.goto('/settle-stub');
    await clickAtOnce(page);
    // Deliberately not closed: the next test looks for it.
  });

  test('is closed when its test ends', async ({ browser }) => {
    test.skip(!left, 'needs the test above in the same worker');
    expect(browser.contexts()).not.toContain(left);
  });
});
