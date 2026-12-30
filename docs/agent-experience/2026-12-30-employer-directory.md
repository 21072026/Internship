# 2026-12-30: a public list next to public records

- Records listed in the sitemap had no page that lists them for people: `/employers/<slug>` existed,
  `/employers` was a 404. When a public record page ships, check the address one level up as well.
- A segment `not-found.tsx` is the place for "this one is gone, here are the others". It must pass
  short props to `NotFoundLazy`, for the reason in `src/app/not-found.tsx`.
- A list may name only what its owner opened. Employers have two switches (page, roles); the list
  reads both, through the same `publicRolesWhere()` as the role page and the sitemap.
