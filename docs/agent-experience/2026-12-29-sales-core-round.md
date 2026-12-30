# 2026-12-29 — Sales core round (#4273)

- **A second worktree needs its own Prisma client when the schema differs.** Symlinking
  `node_modules` and running `prisma generate` rewrites the client the other checkout is building or
  testing with. Make a real `node_modules` of per-package symlinks and copy only `.prisma` and
  `@prisma/client`; then `prisma generate` + `tsc` there touch nothing else.
- **A keyboard shortcut right after `page.goto` is a hydration race.** `gotoSettled` waits for the
  streamed content, not for effects, so the first key press can arrive before the listener. Retry the
  press while the form is not open (`openForm()` in `e2e/lead-notes.spec.ts`).
- **A new attention reason changes old queue assertions.** "The record left the queue" is true for
  one reason only; assert the reason's sentence, then the record.
- **Search filters can leak what redaction hides.** Matching on a column the page strips confirms its
  value. Search only what the viewer may read on the row they get.
- **CI is shared (20 concurrent jobs).** Stack finished rounds as local branches, run build, e2e and
  every `check:*` locally, and push one PR for several small changes.
