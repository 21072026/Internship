# 2026-12-29 — Webhook secret overlap (#4440)

- A single `X-Signature` cannot satisfy a receiver on the old secret and one on the new secret at
  once. The compatible way is an extra header for the replaced secret, never a list inside the
  existing one: published receivers compare that header as a whole.
- The extra signature opens nothing: a receiver checks both headers against the one secret it holds,
  so a leaked old secret stops working the moment the receiver has the new one.
- A new credential column needs its line in `src/lib/orgExportPolicy.ts`, next to the schema change.
