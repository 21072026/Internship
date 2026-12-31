# 2026-12-31: the image build's heap limit (#4798)

- Only the production and preview images run lint and tsc inside `next build`. Topic images and the
  E2E build set `NEXT_SKIP_BUILD_CHECKS=1`, so a green PR says nothing about that step's memory.
  Reproduce it with `NODE_OPTIONS=--max-old-space-size=7168 npm run build` and a dummy `DATABASE_URL`;
  the worker's resident memory peaked at 5.2 GB.
- One red step in `ci.yml` hides every step after it. While `main` is red, run the later steps
  locally before calling the known failure the only one.
