# 2026-12-31: every path that creates the same row

- List every `<model>.create(` and compare the columns, side rows and events each one writes.
  The relation had nine creators; three raised `mentorship.created`.
- A successor row built from an allowlist loses every column added later. When a column joins
  `MentorshipRelation`, decide about `CARRIED_OVER_FIELDS` in the same change.
- A picker can offer an event nobody raises: `relation.created` and `meeting.completed` were in
  the nudge editor and had no producer. `scripts/test/new-relation-announced.test.mjs` compares both.
