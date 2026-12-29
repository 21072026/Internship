# 2026-12-29 — solution pages

- A file marked `// i18n-scopes: no-dictionary` fails `npm install` (postinstall) and the build when
  the scan finds anything that looks like a dictionary read in it. A server-only content file needs
  no marker at all: the scan only follows the client graph.
- `src/lib/publicRoutes.ts` is loaded by the edge middleware. Long page copy must not be imported
  there; list the path by hand and let a unit test compare the two lists.
- Check marketing claims against `docs/` before writing them. Three first-draft sentences (an import
  template, free editing of stages, data never leaving a self-hosted server) were not true.
