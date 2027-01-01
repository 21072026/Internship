# 2026-12-31: a public claim checked against the code found a dead end

- Writing `/solutions/internship-reports` meant checking each sentence against the code. "A forgotten week can
  still be written" was false: the panel and `POST /api/weekly-reports` knew the running week only, although the
  compliance matrix had a "late" state for exactly that case. A state nothing in the UI can produce is worth a search.
- The same gap hid a worse one: a report sent back on Monday for the week before had no form to correct it in,
  while the `PATCH` route allowed it. The e2e test sent the correction through the API, so it was green.
- After switching to a newer `main`, run `npx prisma generate` before `tsc`; the errors point at files you never touched.
- Check that a path is free before copying a prepared file into `src/`: `src/lib/templates.ts` existed
  (the document templates), and a plain `cp -r` replaced it. `git status` showing ` M` for a file you
  meant to add is the sign.
- `playwright`'s `page.pdf()` counts the printed pages of a sheet (`/Type /Page`), which a screenshot
  with `emulateMedia({ media: 'print' })` does not show.
- A page that says "we name every one" needs a test against the registry it means. `/ai` said seven features while
  `src/lib/ai/tasks.ts` had 22, and the marketing overlay named the one feature that product cannot reach.
  An overlay replaces an array whole, so a page can be right in one product and wrong in the other.
- `tsc` in a fresh worktree reports `scopes.generated` as missing: run `node scripts/i18n-scopes.mjs` there first.
- A public claim about a connection depends on the installation: `/integrations` reads the same
  `is…Configured()` functions as the feature, so the page cannot promise what this server lacks.
- A number bug found in one form (`20.000` read as 20) usually sits in its sibling: search for every
  `Number(` / `parseFloat(` on a typed value before closing it.
- The PR gate's runner has other fonts than this container (no `--with-deps`): a table that just fits here overflowed
  by 8 px there. A width test should widen the letters (`letterSpacing = '0.1em'`), and the layout must not depend on them.
- An address from an anonymous browser is stored only as a page of `PUBLIC_ROUTES` (`publicEntryPath()`): `/p/<id>` names a person and
  `/auth/reset/<token>` carries a key.
- "Let mentors apply through a public form" was true for the default organization and for a tenant with its own domain, not for the
  organization somebody opens on `/signup`. Read a public claim as that new customer, not as the default organization.
- A wall is part of the product too: open every locked state as an administrator of the *other* product and press its button. The
  marketing wall named a plan nobody could buy there and posted to a route that refuses that product.
- A panel that asks "may I?" with a request asks every reader. Decide from the tier (`useMay`) or from a flag in the payload the page already loads; a 403 on opening is a red console line and an `authz.capability_denied` row each time.
- A link inside a sentence is underlined, not only blue: `e2e/a11y-scan.spec.ts` (dark theme) is red otherwise. Run it before pushing a new note with a link.
- Do not chain `git rebase` and `git push` with `;`: a conflicted rebase still leaves the old branch tip, and that is what gets pushed. Use `set -e` and check that the tree is clean before the push.
- A small script over the sitemap (title, description, h1, inbound links) found that no page linked to `/roi-calculator`; `public-route-links.test.mjs` now catches such an orphan.
- An entitlement belongs to the organization, so every company in it holds it, the one that signed itself up a minute ago included. A company-side read of people asks for the verification as well as the plan.
- Follow every instruction an error text gives. "Link the enquiry to that company instead" stood on the convert dialog, and nothing in the product could link an enquiry.
- A public answer that must not say who is on file has to hold for every later question too: the same reply, a token for the dropped bot as well, and an hour that disappears from the list whether it was booked or only asked for.
- **Look at the screenshots of a walk that reported no errors.** The live demo of the marketing
  product passed every status and console check; the pictures showed an English tour on a German
  page (the middleware handed the visited language to pages, not to `/api`) and an empty "Today"
  on the first screen (the seed wrote no follow-ups).
- **A feature that writes on sign-in changes every shared test account.** Storing the reader's
  language made the seeded administrator German for all later specs; run a few unrelated specs
  after the new one, in the same database, before pushing.
- Walk a first run with the fields a person really fills in, then compare what the next screen knows:
  the approved mentor's empty profile was visible only because the application had just named the skills.
- `expect(html).toContain(…)` prints the whole page on failure (90 KB); assert `html.includes(…)` with a message.
- **Test an import with a list written the way a customer writes it**, not with the sample file: the
  sample names the stages by key, so nobody had seen that "Angebot" or "Kunde" refused every row, or
  that a German spreadsheet's `15.01.2027` was not a date. A row reports only its first refusal, so
  the second problem hid behind the first.
- **Try our own public template on our own importer.** The free intern tracker was refused by the screen the
  page points to; a unit test now feeds it through in every language.
- **A `ChunkLoadError` in a local walk is usually an old `next start`.** Killing the `npx` pid leaves the
  `next-server` child on the port, and it keeps serving the previous build. Kill the pid that listens on the port.
- **The export of the tool a customer leaves is the test file.** A contact export has one row per person,
  the name in two columns and the owner by name; our import skipped every second person of a company.
- While a build runs in the checkout, write the next change in a `git worktree` (symlink `node_modules`,
  the unit tests run there), instead of waiting or editing under the build.
- After an import, walk the screens that list what was imported, not only the import. The admin dashboard
  printed our generated `@import.local` address for every new lead, and the person card offered to write to it.
- **A mail that a schedule sends asks for the vertical first.** The rule since 2026-12-31: nothing automatic reaches a lead of a MARKETING organization without an operator. So a new sweep selects `vertical: 'INTERNSHIP'` itself, and its category is `exempt: false` in `outboundApprovalRule.ts`, which holds it a second time. An empty library or a missing setting is not a guard.
- **Look for the state that already says "sent once" before adding a column.** Every confirmation link leaves an `EmailVerificationToken` row, so "exactly one row" means "never reminded" and also leaves alone whoever asked for a second link.

## A promise on a waiting screen needs its other end

- "We will email you the moment it is opened" had no sender, and the person it was about was listed under "Archived"
  only. Read every screen that says "we will …" and look for the code that does it: `grep` for the promise, then for
  the sender. `notify()` rings the bell only; an event the catalogue lists with `email` gets no mail through it.
- `pendingApproval` is also set when an admin switches off an unconfirmed account. Use `WAITING_FOR_REVIEW`
  (`src/lib/accountOpened.ts`) for "nobody has decided yet".

- **A page that must not tell cases apart can still offer a way out**: the button is shown for every
  dead invitation, the route answers before it looks the token up (`after()`), and only the inviter
  learns which case it was.
- **An "undo" that fails must not fall back to the first screen.** After a failed "subscribe me again" the
  newsletter page showed the unsubscribe button once more, to somebody who was already unsubscribed.
- **`signIn(…, { redirect: false })` still redirects** when `/api/auth/providers` cannot be read, and resolves
  with `undefined`; it throws when the sign-in request is lost. Use `trySignIn()` (`src/lib/trySignIn.ts`).
- A confirmation that may not say whether the address is known should at least read it back (`MailSentNote`; grep for the receipt you are about to write, it existed): the reader is the only one who can see the typo.
- **Crawl once with an ear for `pageerror`.** A walk over every public page showed React #418 on about one
  load in twenty, a different page each time, so no spec could pin it. To see where: replace the function
  that throws 418 in the built chunk under `.next/static` with one that logs the fiber chain, and load the
  pages in three browsers at once. Changing the chunk through `page.route()` hides the error, because
  routing switches the browser cache off.
  A lost cursor in React itself is fixed in the loader, not page by page; the spec runs the bundled file with
  a hand-made lazy reference, so it fails every time instead of one load in twenty.
- **Hold the bundles back and use the page.** `page.route('**/_next/static/chunks/**')` with a gate shows what
  a slow phone shows: the server's form without React. The fields still looked filled after hydration; only a
  submit, or one more key press, showed that the state behind them was empty.
- **Print the public pages once.** `page.pdf()` on `/trust` showed what no screen test does: the
  global print rule hides every `header`, and that included the page's own title. A table inside
  `overflow-x-auto` is cut at the sheet's edge, because paper does not scroll.
- **Try a page the way a browser translates it.** Wrapping every text node in `<font><font>` and then
  using the page found a crash no other test could: React throws when a text node it holds has been
  replaced. `e2e/translated-page.spec.ts` has the helper.
- **Walk the app once with `localStorage` throwing.** Counting files with a `try` found one unguarded
  read; the walk found the calendar, whose file guards the write and not the read.
- **grep the built chunks for syntax old browsers cannot read.** `(?<!` in `.next/static/chunks/app/layout-*.js`
  meant a blank page on every iPhone before iOS 16.4, for a month, with every test green.
- **A `next/dynamic` part after a submit needs a `.catch`.** `main` deploys many times a day and each
  image holds only its own chunks; without it the receipt of a sent form is replaced by the error screen.
- **Paste into a field what people really copy.** Six of nine ways to copy an address ("Name <a@b>", `mailto:`, a
  zero-width space from a chat) were refused by the browser, one of them with nothing visibly wrong.
- **Sign in once with cookies dropped.** NextAuth answers a missing CSRF cookie with `ok: true` and a `csrf=true` URL;
  only the emptied form showed that nothing had happened.
- **A spam filter that answers "thank you" hides its own mistakes.** After changing how a form is sent, compare what it
  sends with every signal the filter reads: the early submit (`earlyInput.ts`) had made real requests look 100 ms old.
- **Leave a half-filled form and come back.** Back, reload and the language switcher all emptied every public form.
  A public form uses `useKeptForm(name, timer)`, and each field needs a `name`.

## Rounds 191–192

- **Walk with ugly data, not only ugly screens.** Renaming every person, company and organization in a local tenant to one 70-letter word found the one place without `break-words` in minutes: the sidebar's wordmark. A normal German word (`Berufsbildungszentrum`) was already long enough. A "does it overflow" script reported the closed drawer as off-screen, which looks like noise; opening the drawer showed the bug.
- **One heavy process at a time.** `tsc` in a worktree beside `next build` got the build killed for memory, and an orphaned `processChild.js` of it lived on. Check the build's exit code before believing `.next`.
- **A viewport in a test is what the browser leaves, not the screen.** The spec that kept the hero button above the cookie notice measured at 390 × 844 and was green while the button was covered on every real phone: Safari's own bars leave about 664. A 1366 × 768 laptop leaves about 650.
- **"The last control clears the floating button" was tested on a page that scrolls.** A chat fills the screen and never does, and there the button lay on Send. After scrolling every page to its end, compare the floating button's box with every control's box; two lines of `getBoundingClientRect()` over all routes of a role found it.

## Round 196

- **Open every dialog at 844 × 340.** That is a phone held sideways and also a laptop at 200 % zoom. A script that clicks each button of a page, scrolls the dialog's last button into view and asks `elementFromPoint` whether it is really there found the ones that cannot scroll. Block every non-GET request in that script, so that clicking around saves nothing.
- **After squeezing something into one row, look at it with `html { font-size: 24px }`.** The compact cookie row from the round before was measured at 320 and 390 px and still pushed "Accept all" off the screen at 150 % font size. Launching Chromium with a font-size preference changes nothing when headless; set the root size and check `getComputedStyle` before trusting the walk.
- **Open the live demo on a phone as a stranger would.** It runs the preview image, so what is right for us there (green tint, "preview" badge, setup list) was the first thing a prospect saw. `DEMO_MODE=true` with a local database seeded by `npm run seed:demo` reproduces it.
- **Walk the seeded demo by its menu, not by its dashboard (round 200).** A crawl of every sidebar link per role that
  prints the text length and the "nothing yet" sentences took a minute and named nine empty pages the fidelity gate
  (rows per model) could not: rows existed for announcements, but the demo accounts were younger than them, so no
  reader was shown one. A seeded account needs a `createdAt` older than its own story.
- **A demo is judged by its totals (round 201).** Every list of the sales demo was full, and the three figures a buyer
  looks for (pipeline value, forecast, time to first contact) read 0, 0 and 22 days. After seeding, read the report pages,
  not the lists.
- **People type the language they see (round 202).** Only public pages have a language URL, so `/de/login` was a 404. A
  redirect for a guessed address belongs behind every language too.
- **The first screen of a demo must not ask for what the demo switches off (round 202).** The mentee a visitor signs in as
  opened on "missing documents", and its button, an upload, is refused there.
- **Open each role's first screen full length on a phone (round 203).** The mentee read a note written for the operator
  above "I agree", and the mentor was told how to run the first week of somebody seven weeks in.
- **A label can spill out of its button without the page getting wider (round 204).** The usual overflow check
  (`scrollWidth > innerWidth`) is green then. Compare the range of a button's contents with its box, in German.
- **React #418 on every page of a local demo server is the build, not the code:** `NEXT_PUBLIC_APP_ENV` was given to
  `next start` only. Check the live page before looking for a cause.
- **1024 px is the width nobody looks at (round 206).** Phone and 1366 px were clean; with the sidebar open a card in a
  three-column grid is narrower than a phone. Buttons in a `flex-shrink-0` row end up under the next card.
- **A "fits" assertion needs a wide font (round 206).** CI's Chromium has other fonts than this container; a label that
  fits here by two pixels is cut there. Widen the letters in the test instead of trusting the local font.
- `release-notes-relative-date.spec.ts` cannot pass in the PR gate: its build clones two commits, so no pending release
  has a date. A change to `/release-notes` selects it (`affected-specs`).
- **Measure a control against its card, not its text against itself (round 207).** The earlier scan asked whether a label
  leaves its button and passed; asking whether a button, select or input leaves the nearest bordered, rounded box found
  four faults in a minute, because a card does not clip and the page itself does not scroll.
- **Look at the mails too (round 209).** A throw-away unit spec that imports the senders, a fake SMTP on a fixed port and
  a 360 px page showed two faults in nine mails: an unbroken link (scroll width 480) and a time zone printed twice.
- **A table in a mail gets two columns at most (round 210).** There is no scroll box in a mail client: an eight-column
  table widens the whole mail. Render the body function straight to a file from a throw-away unit spec; no SMTP needed.
- **Start the built app against a closed port (round 211).** `DATABASE_URL` on a port nobody listens on, then `curl` every
  path of the sitemap: 44 of 56 public pages did not need the database, and the front page of both products was not one
  of them.
- **A proxy rule can be tried here (round 213).** The Caddy release binary runs in the container; a ten-line Node upstream
  that is stopped for four seconds shows what a visitor gets. `lb_try_duration` saves page requests, not posts with a body.
- **Open the files we hand out (round 215).** The certificate had a test that it "renders" with Turkish letters; it
  did, as "Sule Yildiz". Assert the text read back from the PDF, and look at it once with forty skills.
- **next/og fetches fonts (round 216).** For every letter its built-in font lacks it asks Google Fonts, with that letter in
  the address. Pass `fonts` (`cardFonts()`), and prove it by replacing `fetch` in a unit spec.
- **Upload what people have (round 217).** Every upload test used a one-pixel PNG; a real phone photo (3 MB and up, turned
  by an EXIF note) was refused as a profile picture. Build one in the page's canvas and put the EXIF block in by hand.
- **Press "reply" on every mail (round 219).** Nothing tested where an answer goes. Everything without its own Reply-To
  went to the sending mailbox; `prepareEmail()` is the one place to set it.
- **Search for the product itself (round 221).** The site never came up, its GitHub page did. What a stranger finds first
  is part of the product: the README had no link to the demo.
- **A free template is one list entry (round 223).** `internshipFormTemplates.ts` plus one line in `publicRoutes.ts` gives the
  page, its share card, the sitemap, the llms line and the print view; the unit test checks lengths and language parity. A letter
  is `text` blocks with `[placeholders]`, not lines to write on: it is pasted into a word processor.
- **Compare the product with its own free sample (round 224).** Writing the public reference letter showed that the product's
  draft was one empty paragraph, and that a written letter was lost by changing a date or clicking beside the window. Text a
  person typed is state of its own; only the untouched draft may follow the fields.
- **`toHaveURL` is true before a reload (PR 5047).** The address changes, then the page reloads for a missing part; what a test did
  in between was lost with the old document. Wait for the `load` event and then `waitForURL()`. And never run `next dev` between
  a build and an e2e run: it overwrites `.next`.
- **Read the figures in a document before a signature goes under it (round 228).** The certificate said "2 months" for 1 March to
  31 May and "0 months" for four weeks. Try a duration with a period that ends on the last of a month and one under a month.
- **Render a letter with every optional field empty (round 229).** The offer letter went out with "by —" and named the
  programme twice. Sample values are always complete; the real offer is not.
