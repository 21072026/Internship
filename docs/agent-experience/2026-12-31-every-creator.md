# 2026-12-31: every path that creates the same row

- List every `<model>.create(` and compare the columns, side rows and events each one writes.
- A successor row built from an allowlist loses every column added later. When a column joins
  `MentorshipRelation`, decide about `CARRIED_OVER_FIELDS` in the same change.
- Giving a trigger its missing event is not a plain bug fix: rules that never ran start mailing
  real people at the deploy. Ship it apart from the rest, after the owner agreed.
