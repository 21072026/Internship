# URL columns and the deploy guard

- A URL field without `.max()` on a VARCHAR(191) column is a 500 for a long share link. Put the column into `COLUMN_GUARDS` (`src/lib/textLimitsRegistry.ts`); `SERVER_SET` is wrong for anything a person can paste.
- `infra/schema-guard.sh` stops every `MODIFY … NOT NULL`, a widening included (only enum widening is recognised). Widening a nullable column passes. Ask the maintainer before a change that needs the override.
- No `maxLength` on an address: the browser cuts a pasted one without a word and the short one is saved. Show the error instead.
