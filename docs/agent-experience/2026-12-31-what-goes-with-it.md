# 2026-12-31: what goes with a deleted record

- A sentence about a cascade is wrong as soon as somebody adds a relation. Derive the list from the schema in a unit test (`scripts/test/delete-impact.test.mjs`): a new relation then has to be named, or left out with a reason.
- Read the "nothing else is linked" text as a claim: it is only as true as the list of what was counted.
- `onDelete: SetNull` is not harmless for a row that *does* something. A recurring meeting outlived its project as an active series without an audience, and its event stayed in the members' calendars.
