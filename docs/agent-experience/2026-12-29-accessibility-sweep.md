## 2026-12-29 — accessibility sweep over every screen (#4356)

- **Scan all pages, not the listed ones.** `e2e/a11y-scan.spec.ts` visits a fixed set. A throwaway
  script that signs in once per role and runs axe on every static route, light, dark and phone,
  found 84 distinct AA findings on pages the spec never opens. One production build plus the demo
  seed is enough; the whole sweep takes minutes.
- **Then open things.** Menus, dialogs and theme choices are only scanned in their closed or
  default state. Clicking every button in `main` with non-GET API calls blocked found that white
  text on the green, teal and amber accents was 3.2–3.7:1. `e2e/accent-contrast.unit.spec.ts` now
  measures the ramps, so a new accent cannot repeat it.
- **A flat rule in `globals.css` outranks a `dark:` utility** (`html.dark .x` against `.dark:x`).
  When a contrast fix on an element does nothing in dark mode, look there first.
- **axe says nothing about** a field named only by its placeholder, a control that exists only on
  hover, or a grey icon under 3:1. Those are source checks: `field-names.unit.spec.ts`,
  `a11y-markup.unit.spec.ts`.
- **Scan setup traps:** set `cookie_consent` (JSON with the current version) and
  `guidance-autostart=off` in localStorage, or the banner and the tour bubble are counted as open
  dialogs and "partially obscured" targets. After a client-side query change the `<title>` is
  briefly gone while Next streams the metadata, so re-check `document-title` before reporting it.
- **axe's `document-title` only asks that a title exists.** About 300 signed-in screens all said the
  product's home title and passed. Compare titles across pages; `src/lib/pageTitles.ts` names them.
- **Closing a drawer with `visibility:hidden` breaks helpers that wait for a control inside it** to
  be visible on a phone viewport; wait for `state: 'attached'`.
- **`sr-only` inside a scrolling table widens the page.** It is `position:absolute`, so without a
  positioned cell its containing block is the page, and a hidden column title far to the right makes
  the phone screen scroll sideways. Put `relative` on the cell (`a11y-markup.unit.spec.ts` checks).
- **CSS cannot keep focus out from under a pinned column.** `scroll-padding` makes the pinned cells
  scroll the table when clicked, and Chrome ignores `scroll-margin` for a control it already counts
  as in view. `src/lib/revealFocused.ts` measures the overlap on keyboard focus instead.
- **Local runs with `BASE_URL` skip the mock IdP, Google and Graph servers**, so those specs go red
  for no reason. Unset it and let Playwright start the app, on a database seeded only by
  `prisma/seed.mjs`; `stage-aging` also fails on the demo data because it compares org-wide averages.
- **A VPAT sentence is a public claim.** Write what a named spec checks and what it does not cover;
  a one-off local sweep is a reason to fix things, not evidence.
