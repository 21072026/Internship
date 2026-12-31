# 2026-12-31: a public claim checked against the code found a dead end

- Writing `/solutions/internship-reports` meant checking each sentence against the code. "A forgotten week can
  still be written" was false: the panel and `POST /api/weekly-reports` knew the running week only, although the
  compliance matrix had a "late" state for exactly that case. A state nothing in the UI can produce is worth a search.
- The same gap hid a worse one: a report sent back on Monday for the week before had no form to correct it in,
  while the `PATCH` route allowed it. The e2e test sent the correction through the API, so it was green.
- After switching to a newer `main`, run `npx prisma generate` before `tsc`; the errors point at files you never touched.
