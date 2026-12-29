import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

// A finished navigation or router.refresh() must reach the screen (#4460).
//
// The React that Next 15.5 bundles forgets a promise that resolves while React
// is still rendering the update that waits for it (facebook/react#36134): the
// new content arrived and the old screen stayed. scripts/react-dom-ping-loader.cjs
// puts the upstream fix into the client bundle. This runs that very file in a
// browser, without the app: a transition suspends on A, and the next sibling
// resolves A in the same render, which is what reading a Flight payload does.

const requireFromHere = createRequire(path.join(process.cwd(), 'package.json'));
const { patchReactDomClient } = requireFromHere('./scripts/react-dom-ping-loader.cjs') as { patchReactDomClient: (source: string) => string };

const COMPILED = path.join(process.cwd(), 'node_modules/next/dist/compiled');
const read = (file: string) => readFileSync(path.join(COMPILED, file), 'utf8');

/** Runs the scenario on the given react-dom client source; the text on screen afterwards. */
async function finalText(page: Page, client: string): Promise<string | null> {
  await page.setContent('<div id="root"></div>');
  await page.evaluate((files: Record<string, string>) => {
    const cache: Record<string, { exports: unknown }> = {};
    const load = (name: string): unknown => {
      if (!cache[name]) {
        const mod = (cache[name] = { exports: {} });
        new Function('module', 'exports', 'require', 'process', files[name])(mod, mod.exports, load, { env: { NODE_ENV: 'production' } });
      }
      return cache[name].exports;
    };
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const React = load('next/dist/compiled/react') as any;
    const { createRoot } = load('client') as any;
    // A promise whose listeners run the moment it resolves, like a Flight chunk.
    const resources: Record<string, any> = {};
    const resource = (key: string) => (resources[key] ??= {
      status: 'pending',
      listeners: [] as (() => void)[],
      then(ok: () => void) { if (this.status === 'pending') this.listeners.push(ok); else ok(); },
      resolve() { if (this.status === 'fulfilled') return; this.status = 'fulfilled'; this.value = key; this.listeners.splice(0).forEach((ok: () => void) => ok()); },
    });
    const Reads = ({ id }: { id: string }) => React.use(resource(id));
    const Resolves = ({ id }: { id: string }) => { if (id !== 'old') resource(id).resolve(); return null; };
    let show: (id: string) => void = () => {};
    const App = () => {
      const [id, setId] = React.useState('old');
      show = setId;
      return React.createElement(React.Suspense, { fallback: 'loading' }, React.createElement(Reads, { id }), React.createElement(Resolves, { id }));
    };
    resource('old').resolve();
    createRoot(document.getElementById('root')).render(React.createElement(App));
    (window as any).showNew = () => React.startTransition(() => show('new'));
  }, {
    client,
    'next/dist/compiled/react': read('react/cjs/react.production.js'),
    'next/dist/compiled/react-dom': read('react-dom/cjs/react-dom.production.js'),
    'next/dist/compiled/scheduler': read('scheduler/cjs/scheduler.production.js'),
  });
  await expect(page.locator('#root')).toHaveText('old');
  await page.evaluate(() => (window as unknown as { showNew: () => void }).showNew());
  // Nothing else will wake React up, so a second is enough to tell "late" from "never".
  await page.waitForTimeout(1_000);
  return page.locator('#root').textContent();
}

test('a transition whose data arrives during its own render reaches the screen', async ({ page }) => {
  const shipped = read('react-dom/cjs/react-dom-client.production.js');
  // Without the patch the old screen stays. When a Next upgrade makes this line
  // fail, the bundled React is fixed: remove the loader and test `shipped`.
  expect(await finalText(page, shipped)).toBe('old');
  expect(await finalText(page, patchReactDomClient(shipped))).toBe('new');
});

test('the patch fits the development bundle as well, and refuses code it does not know', () => {
  const dev = patchReactDomClient(read('react-dom/cjs/react-dom-client.development.js'));
  expect(dev).toContain('? prepareFreshStack(root, 0) : (workInProgressRootPingedLanes |= pingedLanes)');
  expect(() => patchReactDomClient('function pingSuspendedRoot() {}')).toThrow(/react-dom-ping-loader/);
  expect(() => patchReactDomClient(dev)).toThrow(/react-dom-ping-loader/);
});
