# 2026-12-31: ids inside JSON have no foreign key

- A rule, segment or saved view that stores ids in a JSON column survives the delete of the row it names. A negative condition ("does not have tag X") then matches everybody. Fail closed when the row is gone.
- For every delete and merge, search the JSON columns for the id: `src/lib/ruleReferences.ts` is the list for rules.
- A write gate that validates the whole stored row also blocks switching a broken row OFF. Let that one change through.
