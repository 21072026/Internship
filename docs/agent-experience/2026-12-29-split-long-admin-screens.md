# 2026-12-29 — splitting long admin screens

- **Tabs: hide panels, never unmount them.** `UrlTabs` + `hidden` keeps a half-typed form and every
  loaded list. Specs then fail as "hidden", not "not found": open the page with the right `?tab=`.
- **Headings instead of tabs when the page is printed.** `/admin/analytics` has a print button and
  some 25 specs that expect every card on the page; sections with a jump strip shorten the search
  without hiding anything.
- **A dialog must not live inside a `MoreMenu` panel.** The panel is its own stacking context
  (`z-20`), so a `z-50` dialog in it still sits under the page header, and it unmounts when the menu
  closes. `RelationLifecycleControls menu={…}` puts only the buttons in the menu.
- **One save for a column of inputs needs drafts that survive the other controls.** The AI switches
  answer with the whole policy; replacing the drafts with it dropped allowances not saved yet.
- **`FileField` next to other controls has to wrap** — the German "Keine Datei ausgewählt" was cut to
  96px at 360px. `mobile-layout-coverage` catches it; add the tab URLs there too.
