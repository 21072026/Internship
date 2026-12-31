# A select that becomes a search field

- `SearchSelect` is a native `<select>` below 25 choices and a combobox from there on. In a spec use `chooseOption()` from `e2e/helpers/searchSelect.ts`: how many rows the default organization holds decides which form a test meets.
- For a filter or a field that saves on change, typing must not clear the pick (`keepPick`). `PersonPicker` clears it on the first key, which is right in a form and would save "no company" on a row.
- Inside a table wrapper with `overflow-x-auto` an absolutely placed list is cut off: pass `inline`.
