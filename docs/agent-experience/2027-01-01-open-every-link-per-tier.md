# Open every link with a narrower account

- A scan that looks at buttons and at refused page-load requests misses plain links: an `<a href="/api/…">` is refused only when somebody clicks it. Collect every `a[href]` of every page, menus included, open one of each shape, and report a 4xx or a closed page.
- `audit.export` is not a `.read` permission, so OBSERVER and PROGRAM_ADMIN do not hold it. Put an export control inside `<May permission="audit.export">`.
- `<Link><May><Button/></May></Link>` leaves an empty link in the tab order. `<May>` goes outside.
