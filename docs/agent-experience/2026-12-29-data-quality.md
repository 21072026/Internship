# 2026-12-29 — merging, duplicates, imports, exports

- **A merge that names the rows it moves loses the ones nobody named.** `merge-coverage.test.mjs`
  reads the Prisma schema and fails when a model points at `User` or `Company` without an entry
  in `mergeUserPlan.ts` / `mergeCompanyPlan.ts`. Add the entry with the model, not later.
- **`xlsx` writes, it does not read.** Its parse path has unpatched advisories
  (`docs/security-exceptions.md`). `src/lib/importFile.ts` reads a workbook with what the browser
  has (`DecompressionStream`, `DOMParser`). Dates are number formats, not types: check the format.
- **A Turkish and a German Windows CSV need one decoder.** windows-1254 and 1252 differ in six
  letters, Turkish in the one and Icelandic in the other. Try UTF-8 with `fatal: true` first.
- **Tests can read the sentences out of the source.** The import's English notes are translated by
  pattern (`marketingImportReasons.ts`); the test collects every `warnings.push` / `refuse` literal
  from `marketingImport.ts`, and found one that a read-through had missed.
- **Test an export by importing it.** The round trip showed that `parseMinorUnits('49 CHF')` was
  49 euros to the import.
- `scripts/test/*.test.mjs` run TypeScript in strip-only mode: a module that (transitively) uses
  constructor parameter properties fails with "a resource generated asynchronous activity". Keep
  what a test loads in a module without the database.
- `next dev` plus `tsc` ran out of memory in a 15 GB container. Use a production build for browser tests.
