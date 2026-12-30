# 2026-12-30: open roles found from the footer

- A page in the sitemap can still be linked from nowhere on the site. Before adding to a public
  page, check how a visitor gets there: `git grep "'/the-path'" -- src/components src/app`.
- `<PublicFooter>` renders on every public page, so a condition in it must fail closed: no
  database answer means no link, never a page that fails (`hasPublicEmployers()`).
- The VPAT holds commands the unit tests run. A new `type="search"` without
  `useFilterAnnouncement` turns them red; a GET form that loads a new page is the exception, and
  the command knows it. Run `npm run vpat:evidence` after editing `src/lib/vpat.ts`.
- `schema-push-safety.test.mjs` "#2249" is red in a shallow clone whose fetched part holds the
  commit but not its merge base with HEAD. It is the clone, not the change.
- `npm run vpat:evidence` reads the baseline's commit from git: in a shallow clone it names the clone's edge.
  Put the old commit and date back when the baseline did not change.
