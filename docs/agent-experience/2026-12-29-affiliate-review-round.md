## 2026-12-29 — a review round over the affiliate module (#4319, #4329, #4357, #4363, #4375)

- **Look at the demo accounts, not only at the code.** The demo partner opened on a contract
  wall and then on a page of zeros, so nobody clicking through a topic environment ever saw
  the portal working. Sign in as every seeded role once per review.
- **A comment about a missing feature goes stale.** "The partner portal has no bell" stood in
  three files after the shared shell had brought one. Check such a reason on the running screen
  before you build on it.
- **An `sr-only` label inside an `overflow-x-auto` box widens the page on a phone.** It is
  absolutely positioned, so it escapes a scroll box that is not its containing block. Put
  `relative` on the box.
- **Charts can be blank in a full-page Playwright screenshot although they work.** visx
  re-measures its parent while the viewport is resized for the capture. Check with an element
  screenshot (`locator.screenshot()`) before calling a chart broken.
- **`schema-push-safety.test.mjs` "the real #2249 commit" fails in a shallow clone** whose
  history happens to reach that commit but not its merge-base. It fails on a clean `main` there
  too; CI has full history.
