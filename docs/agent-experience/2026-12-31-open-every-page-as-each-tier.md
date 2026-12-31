# Open every admin page as each tier

- Reading the code for a missing `<May>` misses fields, checkboxes and links. Signing in as an `OBSERVER` and as a `PROGRAM_ADMIN`, opening all pages and listing the enabled controls and the 403 answers took under two minutes for two products and found eleven leftovers.
- A panel that reads the whole organization belongs in `<May permission="…" wholeOrg>`; without it a scoped admin sees "could not be loaded".
- `next start` on a port that is still taken fails quietly and the old server answers with the new build's files missing: a white page. Look at the start time of the process on the port.
