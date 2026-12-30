# Two more solution pages (2026-12-30)

- A new solution page is an entry in `src/lib/solutions.ts` plus a line in `PUBLIC_ROUTES`; everything else (footer, sitemap, `llms.txt`, languages) follows.
- A screen of its own: `SOLUTION_SHOTS` with `still: true`, and `stillOnly` in the capture script. Capture against a separate, freshly seeded local database: `seed:demo` stops on a database that tests have left rows in.
- Check a privacy sentence against the code, not the feature list: click counting keeps a hashed visitor key until midnight.
