# Give every record a long name and measure

- Copy the demo database, prefix every `name`/`title`/`fullName`/`subject` column with one 62-letter word and add a second half, then open all pages at 1280 and 390 px and compare each text's right edge with its card and the window.
- `<main>` scrolls (`overflow-auto`), so `document.scrollWidth` never grows and an "is there a scroller above it" check hides every finding. Treat `<main>` as the window.
- `<select>` is as wide as its longest option; `max-width: 100%` in the base layer covers all of them.
- Do not solve it with `overflow-wrap: anywhere` on names: in a table or a shrinking flex row it breaks ordinary names letter by letter. `min-w-0` on the flex item is enough, because `body` already has `break-word`.
