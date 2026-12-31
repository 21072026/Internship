import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

// A page keeps the server's HTML when one server part of it arrives late.
//
// A server component that awaits is a lazy reference in the browser. As the
// direct child of a plain element it made the React that Next 15.5 bundles
// report a mismatch (#418) and draw the whole page again; see LATE_CHILD in
// scripts/react-dom-ping-loader.cjs. This hydrates such a page with that very
// file, without the app.

const requireFromHere = createRequire(path.join(process.cwd(), 'package.json'));
const { patchReactDomClient } = requireFromHere('./scripts/react-dom-ping-loader.cjs') as { patchReactDomClient: (source: string) => string };

const COMPILED = path.join(process.cwd(), 'node_modules/next/dist/compiled');
const read = (file: string) => readFileSync(path.join(COMPILED, file), 'utf8');

const HTML = '<div class="shell"><header>Head</header><main>Body</main><footer>Foot</footer></div>';

/** Hydrates HTML with a footer that arrives late: what React reported, and whether the server's nodes are still there. */
async function hydrate(page: Page, client: string, mismatch = false) {
  await page.setContent(`<div id="root">${HTML}</div>`);
  await page.evaluate(({ files, mismatch }) => {
    const cache: Record<string, { exports: unknown }> = {};
    const load = (name: string): unknown => {
      if (!cache[name]) {
        const mod = (cache[name] = { exports: {} });
        new Function('module', 'exports', 'require', 'process', (files as Record<string, string>)[name])(mod, mod.exports, load, { env: { NODE_ENV: 'production' } });
      }
      return cache[name].exports;
    };
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const React = load('next/dist/compiled/react') as any;
    const { hydrateRoot } = load('client') as any;
    const h = React.createElement;
    // What a Flight payload holds for it: a reference to an element, whose chunk
    // carries its own `status` and arrives just after React first asked for it.
    const chunk: any = { status: 'pending', listeners: [], then(ok: () => void) { if (chunk.status === 'pending') chunk.listeners.push(ok); else ok(); } };
    const arrive = () => { chunk.status = 'fulfilled'; chunk.listeners.forEach((ok: () => void) => ok()); };
    const late = {
      $$typeof: Symbol.for('react.lazy'),
      _payload: chunk,
      _init: () => {
        if (chunk.status === 'fulfilled') return h('footer', null, 'Foot');
        queueMicrotask(arrive);
        throw chunk;
      },
    };
    const root = document.getElementById('root')!;
    const w = window as any;
    w.footer = root.querySelector('footer');
    w.errors = [];
    const app = h('div', { className: 'shell' }, h('header', null, 'Head'), h(mismatch ? 'section' : 'main', null, 'Body'), late);
    React.startTransition(() => hydrateRoot(root, app, { onRecoverableError: (e: Error) => w.errors.push(e.message), onUncaughtError: (e: Error) => w.errors.push(e.message) }));
  }, {
    mismatch,
    files: {
      client,
      'next/dist/compiled/react': read('react/cjs/react.production.js'),
      'next/dist/compiled/react-dom': read('react-dom/cjs/react-dom.production.js'),
      'next/dist/compiled/scheduler': read('scheduler/cjs/scheduler.production.js'),
    },
  });
  await page.waitForTimeout(500);
  return page.evaluate(() => {
    const w = window as unknown as { errors: string[]; footer: Element };
    return { errors: w.errors.map((e) => /#(\d+)/.exec(e)?.[1] ?? e), kept: w.footer.isConnected, text: document.getElementById('root')!.textContent };
  });
}

const shipped = read('react-dom/cjs/react-dom-client.production.js');

test('a late part directly in an element does not throw the page away', async ({ page }) => {
  // When a Next upgrade makes this line fail, the bundled React is fixed: remove LATE_CHILD.
  expect(await hydrate(page, shipped)).toEqual({ errors: ['418'], kept: false, text: 'HeadBodyFoot' });
  expect(await hydrate(page, patchReactDomClient(shipped))).toEqual({ errors: [], kept: true, text: 'HeadBodyFoot' });
});

test('a real mismatch is still reported and repaired', async ({ page }) => {
  const got = await hydrate(page, patchReactDomClient(shipped), true);
  expect(got).toEqual({ errors: ['418'], kept: false, text: 'HeadBodyFoot' });
});
