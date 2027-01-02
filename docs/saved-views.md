# Saved views (#1900)

A saved view is a named filter preset on a list. Since #1900 it lives on
the server (`SavedView`), so it follows its author to another device and can be
shared with the team.

- **Surfaces** — a view belongs to one list, named by a key from
  `SAVED_VIEW_SURFACES` (`src/lib/savedViews.ts`): `candidates`, `mentorship`,
  `board`, `mentors`, `companies`, `requisitions`, `users`, `analytics`, `mentees`,
  `leads`. A free
  string would let a typo orphan a view; a new list adds its key there and
  passes `surface` to `<SavedViews>`. Wired today: candidates, mentorships,
  board, mentors, companies, users, a mentor's own mentees, the lead list.
- **Visibility** — `PRIVATE` (the author only) or `ORG` (every admin of the
  org whose tier reads the whole org). No per-person sharing lists. Every admin tier
  saves private views; sharing one, or changing a shared one, needs `content.write`
  (`mayShareViews()`). A PROGRAM_ADMIN is given its own views only.
- **Who may change one** — only its author (or a super admin), whatever its
  visibility: `PATCH`/`DELETE /api/admin/saved-views/[id]` answer **403** to a
  colleague and **404** to another tenant. Checked in the handler — the chip
  offering no ✕ is presentation, not authorization.
- **The open view** — the chip whose filters the list stands on now is filled
  (`isViewOpen()`); a key one side lacks reads as empty. Its author's pencil opens the
  same dialog to rename or share it, and offers to take over the filters set now when
  they differ. A name the author already uses answers `409 name_taken`.
- **The start view** — the house on an open chip makes the list open with that view
  whenever its address carries no filter (`saved-view-start:<surface>`, in this browser). A
  link with a filter, Back and "clear filters" win over it.
- **API** — `GET /api/admin/saved-views?surface=…` (own views + the org's shared
  ones), `POST` (same author + surface + name replaces, as the old presets did),
  `PATCH`/`DELETE …/[id]`. `SavedView` is in `TENANT_MODELS`.
- **Filters** — the list page's own state, stored as string → string
  (`sanitizeViewFilters`: at most 30 keys, values capped). A view is only ever
  applied back to the page it came from, which validates each value as it sets
  it.
- **The old presets** — on the first load of a surface with no server views of
  the admin's own, the browser's `localStorage` presets for that list are posted
  as `PRIVATE` once and the key is removed. Nobody loses what they had.
- **Lists of the viewer's own records** (`OWN_LIST_SURFACES`: `/mentor/mentees`, `/sales/leads`) —
  the only surfaces a MENTOR may use, and their views are always private: sharing
  answers `400 private_surface`, and a mentor asking for any other surface gets 403,
  for any view that is not theirs 404. A colleague's list holds other people, so a
  shared preset would mean nothing there.
