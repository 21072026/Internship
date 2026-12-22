# 2026-12-22 — Long record pages

- Before writing a small UI component, grep for the behaviour, not the name: the "jump to a section"
  row already existed for account settings (now `src/components/ui/SectionNav.tsx`).
- A second right-hand block after the main column: `lg:grid-rows-[auto_1fr]` plus `lg:row-span-2` on
  the main column. Without the `1fr` row the grid spreads the extra height and leaves a hole
  between the two side blocks.
- On `/mentor/mentees/[id]` the same record shows up in several panels (interaction list, timeline).
  Scope locators to the panel's testid; an unscoped `getByText` passes or fails by which panel loads first.
- `main` in `ResponsiveShell` is `overflow-auto`, so `position: sticky` inside a page does not stick to
  the window.
