# 2026-12-29: walk the first day with an empty account

- Create a fresh account per role, open every page of its menu and read only the first lines. Pages that say
  "appears once you have a mentor" without a link are the gap; the code of each page alone looks fine.
- An anchor (`/portal#mentor-request`) belongs on a server-rendered wrapper. On the panel itself it does not
  exist yet when the browser looks for it, because the panel draws after its fetch.
- `mentors.spec.ts` is red on a used local database: a waiting mentor application puts a badge into the
  "Mentors" link, and the spec asks for the exact name.
