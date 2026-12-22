## 2026-12-22 — admin menu, settings tabs, user and organization screens (#4138, #4157, #4158)

- **A new admin page joins a family, not the sidebar.** `NAV_FAMILIES` (`src/lib/navLinks.ts`) gives
  each work area one row; its pages are tabs. A spec that wants a page's link goes through
  `nav-family-<key>` or reads `/api/app/navigation`, because the sidebar no longer lists every page.
- **A form split into tabs loses browser validation silently.** The browser cannot focus an invalid
  field inside a `hidden` panel, so it drops the submit without a word. Listen for `invalid` in the
  capture phase and open that tab synchronously (`flushSync`), as `/admin/settings` does.
- **`history.replaceState(null, '', '?tab=x')` drops the hash.** Carry it over when a later effect
  reads `location.hash`.
- **An action moved into a menu is not in the DOM until it opens.** `toHaveCount(0)` then passes for
  the wrong reason: open the menu and assert a neighbour first (`e2e/admin-reset-2fa.spec.ts`).
- **Run marketing-host specs on the config's own server.** With `BASE_URL` pointing at a server you
  started, sign-ins on the marketing host time out.
- **An async server component directly inside a plain element of a client tree can break hydration.** It
  arrives as a lazy reference. When it is late, React retries the element around it without moving its
  hydration cursor back and logs #418 (about 1 page load in 20). Wrap it in `HydrationSlot`. To find such
  a place on a production build, log the fiber chain in `throwOnHydrationMismatch` of
  `node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.production.js` (put the file back after);
  `next dev` never showed it.
