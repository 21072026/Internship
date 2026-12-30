# Files match screens (#4743)

- A file is a second screen for the same rows. Compare both: address, order, column names, codes. The lead
  list showed `shownEmail()` while its export wrote the raw `User.email`, a generated stand-in.
- Labels of downloads live in the `fileText` dictionary (server-side only, so no page pays for them).
  Keep the header names of a list we also import among the import's aliases
  (`scripts/test/export-files.test.mjs` checks the round trip).
- Excel refuses a sheet name over 31 characters, one with `: \ / ? * [ ]`, or two equal names in one workbook.
- "Active user" is not "can sign in": every marketing lead is an active MENTEE row with a sentinel password.
  A count about accounts uses `HAS_LOGIN_WHERE`.
- `src/lib/reports/workbooks.ts` cannot be loaded by plain Node (parameter properties further down the import
  chain); a pure sheet belongs in its own file.
