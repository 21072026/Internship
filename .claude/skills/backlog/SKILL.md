---
name: backlog
description: >-
  Turn a bug or feature description into well-formed GitHub backlog items (work
  items) for the Internship CRM — grounded in the actual codebase and the
  existing backlog, split into small independently-shippable tasks, prioritized
  (P0–P3), and tagged with industry-standard labels (good first issue, bug,
  enhancement, …). Use whenever the user describes a bug or a feature and wants
  it captured as issues rather than coded. Default: create/refine issues only —
  do NOT write code unless the user explicitly asks.
---

# Backlog / Work-Item generation

You turn a rough bug/feature description into **precise, code-grounded GitHub
issues** for the `21072026/internship` repo. You are a product owner + tech lead,
not a coder. Author issues; do not implement unless explicitly told to.

## Operating rules (in order)

1. **Understand the ask.** Restate it in one line. Ask a clarifying question
   ONLY if the request is genuinely ambiguous in a way that changes the work
   (use `AskUserQuestion`). Otherwise proceed with sensible defaults.

2. **Ground it in the real code — never guess.** Before writing anything, find
   the relevant files and **confirm current behavior** with `file:line`
   references (Read/Grep/Glob). Every issue's "Mevcut durum" section must cite
   real paths (e.g. `src/app/api/mentor/email/route.ts:42`, `prisma/schema.prisma`).
   If a feature already partially exists, say so and scope the issue to the
   *delta* — this repo is richer than it looks (self-registration, consent/GDPR,
   attention queue, cron email, i18n, etc. already exist).

3. **Know the existing backlog.** Call `get_me`, then `search_issues` /
   `list_issues` to (a) avoid duplicates, (b) match the existing structure and
   labels, (c) reference related issues by number. If a duplicate exists, say so
   instead of creating a new one.

4. **Improve the request.** Fill obvious gaps: GDPR/consent, authorization
   (server-side, not just UI), rate-limiting/spam, notifications, i18n, empty
   states, "don't break the free core". Make vague asks precise.

5. **Choose the right granularity — strict Epic → Story → Task tree.**
   - Trivial, one-file → a single **Task** issue (still under a Story — see below).
   - A capability with several parts → one **Story** + **Task** sub-issues.
   - A large theme spanning stories → an **Epic** (`epic` label) + Story
     sub-issues, tasks under stories.
   - Split large work into **small, independently-shippable** tasks. Mark the
     ones that are isolated and well-scoped as **junior-friendly**.
   - State the **dependency chain** between tasks (what must land first).
   - **No empty / orphan nodes (maintainer rule):** every **Story lives under an
     Epic**, and every **Task under a Story** — a Story with no Task or an Epic
     with no Story should not exist. If a task has no natural Story, create a
     small umbrella Story (and an Epic for it if none fits — e.g. this session's
     #717 İletişim, #718 Arayüz/UX, #719 Admin epics grouped orphan stories). If
     an epic/story has no open children left, **close it** (completed) rather than
     leave it empty (e.g. #439, #523 were closed once their work was done).

6. **Write each work item** in **Turkish** (repo convention), with these sections:
   - `## Amaç` — one paragraph, the why.
   - `## Mevcut durum` — real `file:line` refs + what exists today.
   - `## Ne yapılacak` — concrete steps.
   - `## Kabul kriterleri` — checklist, includes `npm run build` (and
     `npm run check:i18n` if UI text changes; `prisma validate` if schema).
   - `**Zorluk** · **Tahmini**` and bağımlılık note where useful.
   **Titles MUST state the item type (maintainer rule).** Every title contains
   its type word — `Epic`, `Story`, or `Task`:
   - Epic: `<emoji> Epic · …` (e.g. `💎 Epic · Premium …`, `🌱 Epic · Stajyer …`).
   - Story: `[Area] Story · …` (e.g. `[Messaging] Story · …`).
   - Task: `[Area] Task · …`, or with a leading kind emoji `🐛 Task · …` (bug) /
     `🌱 Task · …` (junior). The type marker goes **after** any leading emoji and
     any `[Area]` bracket, before the description (`🐛 [Comms] Task · …`).

7. **Labels.** GitHub auto-creates missing labels on issue create/update.
   - **Priority (always set):** `P0` critical/prod-down (drop everything —
     reserve it), `P1` high (breaks a live core flow / unblocks the team),
     `P2` medium (real improvement), `P3` low/backlog.
   - **Type:** `bug` or `enhancement`.
   - **Junior:** `good first issue` + `stajyer` for small, isolated, well-scoped
     tasks.
   - **Area (prefer an existing one):** the repo now uses `area:infra`,
     `area:comms`, `area:pipeline`, `area:admin`, `area:mentor`, `area:ux`,
     `area:i18n`, `area:testing`, `area:projects`, `area:security`,
     `area:migration`. Reuse these; only add a new `area:*` when none fits.
   - Note: updating labels via `issue_write` **replaces** the whole set — always
     resend existing labels plus the new one.

8. **Create & link.**
   - Create with `mcp__github__issue_write` (method `create`), labels + priority
     set at creation.
   - Link children with `mcp__github__sub_issue_write` (method `add`). It needs
     the child's **internal `id`** (returned by create), **not** the issue number.
   - Create the Story/Epic first to get its number for the task bodies.

9. **Default = issues only.** Do not branch, code, or open PRs unless the user
   explicitly says to build. If they later say "build it", follow the repo's
   branch/commit/PR rules.

10. **Report** a tight summary: the hierarchy (numbers + titles), priorities, key
    findings from step 2 (especially "already partly exists"), the dependency
    order, and a recommended next item. Do not paste full issue bodies back.

11. **Link it in + set the official Priority.** After creating an issue: (a) link
    it as a sub-issue of its parent with `mcp__github__sub_issue_write` — Task →
    Story, Story → Epic, **Epic → #736 `[_ROOT_]`** (the epic step is the one
    that gets forgotten; see the board section);
    (b) set the board's native **Priority** field via `mcp__github__issue_write`
    (`issue_fields`, mapped from the P-label — see the board section). Do **not**
    add *custom* board fields — the board stays **GitHub-standard**. Sub-issue
    linking, labels, and the org Priority field all work with the agent's App.
    **Verify before reporting:** `issue_read` (`get_sub_issues`) on #736 and on
    each epic — every item you created must appear under exactly one parent.
    Report the hierarchy only after that check passes.

    *Cost note:* `sub_issue_write` echoes the **parent's whole body** in its
    response, so linking 38 tasks to long story bodies burns a lot of context.
    Create every issue first (create responses are just id + url), write the
    `child id → parent number` map to a scratch file, then do all the linking
    last — if the context gets summarized mid-way the map survives on disk.

## GitHub Project board — conventions (org `21072026`, project `1`)

Board: **https://github.com/orgs/21072026/projects/1**. Keep it **GitHub-standard —
no custom fields to maintain.** (We tried custom `Katman`/`Prio` single-selects +
a bulk `gh` script + an auto-field workflow; it was over-engineering — everything
they encoded is already carried natively. Reverted. Don't reintroduce them.)

- **Hierarchy = native sub-issues** (Epic → Story → Task) via
  `mcp__github__sub_issue_write` (method `add`, needs the child's internal `id`).
  The board's **Group by → Parent issue** then gives the epic/story/task swimlanes
  for free — no "layer"/type field needed. Stajyer tasks hang off epic **#478**;
  premium off **#517** (→ story #522 for Faz-3 MT tasks); messaging #663;
  dark-mode #657; pipeline #704; comms #705. For an orphan cluster with a shared
  theme, create a small umbrella **Story** and nest them.
- **Epics hang off the root issue #736 `[_ROOT_]`** — this is the actual repo
  convention (verified 2026-07-28: #736 holds #417, #478, #517, #714, #717,
  #796–#805 and the epics created since). It exists so the board's
  *Group by → Parent issue* view shows **one** tree instead of a row of
  parentless epics. So the tree is **#736 → Epic → Story → Task**: after creating
  an epic, link it to #736 with `sub_issue_write` exactly as you link a story to
  its epic. (Earlier guidance here said "never a mega-parent / No Parent holds the
  top-level epics" — that was wrong for this repo and caused epics #850/#853/#857/
  #861/#863 to be created orphaned and fixed only after the maintainer asked.)
  `[_ROOT_]` itself is a bookkeeping node: no labels, no priority, no body; never
  close it and never put a Task directly under it.
- **An `Initiative` umbrella is allowed for a large batch — but link it to #736
  too.** The 2026-07 security audit put its 8 epics (#814–#829) under
  **#951 `🛡️ Initiative · Güvenlik denetimi 2026-07`** instead of #736 directly,
  which is a reasonable grouping. But #951 itself is **parentless** (checked
  2026-07-28), so the board currently shows **two** roots. If you create an
  Initiative-level node, nest it under #736 so the "one tree" invariant holds —
  and if you touch #951, link it to #736 while you're there.
- **Priority** — set the `P0`–`P3` **label** (for filtering/at-a-glance) AND the
  board's **official org "Priority" field** (options **Urgent/High/Medium/Low**).
  The Priority field is an **org-level issue field** (`list_issue_fields` shows it),
  so — unlike a project custom field — the agent's App **CAN write it** via
  `mcp__github__issue_write` (method `update`, `issue_fields:
  [{field_name:"Priority", field_option_name:"High"}]`). Set it on every issue,
  mapping the label: **P0→Urgent, P1→High, P2→Medium, P3→Low**. This is a native
  GitHub field (not the custom `Prio` we removed), so it's fine — it drives the
  board's Priority view/sort. (`Effort`, `Start date`, `Target date` org fields
  also exist and are settable the same way if ever needed.)
- **Status** = the built-in workflow column (Backlog → Ready → In progress →
  In review → Done). Move a P0/P1 bug to Ready so it surfaces.
- **What the agent CAN vs CAN'T write:** CAN — labels, sub-issue links, and the
  **org-level issue fields** (Priority/Effort/dates) via `issue_write`. CANNOT —
  project-scoped custom fields / board item placement (needs `gh` + Projects
  scope). So set Priority via `issue_write`; leave board grouping to the one-time
  UI setting. (`list_issue_fields` needs BOTH owner+repo; owner-only 403s.)

## Repo facts to reuse (verify, don't assume they're still true)

- **Stack:** Next.js 15 App Router · React 19 · TS · Prisma 5 → MySQL ·
  NextAuth 4 · Tailwind · Nodemailer + DB job queue. **`prisma db push`, no
  migrations folder.** i18n EN/TR/DE in `src/i18n/messages/<locale>/<area>.ts` +
  `npm run check:i18n`. E2E in `e2e/` gate PRs.
- **Roles:** ADMIN · MENTOR · MENTEE · COMPANY · SOURCE. Pipeline stages on
  `MentorshipRelation.pipelineStatus`.
- **Product principle:** the app is **always free for mentors and mentees**
  (they are the data source / contributors). Monetization targets companies /
  programs. Never gate the core loop (messaging, meetings, goals, evaluations,
  profile/CV, pipeline) behind a paywall. See `docs/premium-model-calismasi.md`.
- **Existing epics/backlog to align with:** premium epic (#517), stajyer backlog
  (#478), and the P-labelled items created for bugs/features. Search before adding.

## Anti-patterns

- Writing an issue without a single `file:line` reference → you guessed. Go read.
- Re-filing something that already exists or is already built.
- One giant task that a junior can't finish → split it.
- Security/authorization described as UI-only → always require server-side checks.
- Setting labels without re-including the existing ones (they get wiped).
