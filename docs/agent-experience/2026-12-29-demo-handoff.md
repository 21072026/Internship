# 2026-12-29: the demo is a second copy of the public site

- The demo host serves every public page of the main site. Anything a visitor types into a public
  form there goes to a database that is wiped twice a day. A new public form needs an entry in
  `src/lib/demoHandoff.ts`.
- To try the demo locally: a normal build, then `DEMO_MODE=true npm run start` with the demo seed
  loaded. The flag is read at runtime, in the middleware too; no separate build is needed.
- A middleware redirect to another origin also works for a client-side `<Link>`: the router gives up
  its own fetch and loads the target as a page.
