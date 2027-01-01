# A link that looks like a button

- Use `<ButtonLink href variant size>` (`src/components/ui/ButtonLink.tsx`). A `Button` inside a `Link` gives the keyboard two stops; a unit test finds it.
- In a test such a control is `getByRole('link')`, not `'button'`.
