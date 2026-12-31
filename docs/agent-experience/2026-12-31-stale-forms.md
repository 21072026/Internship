# 2026-12-31 · An edit form that sends every field

- A form that posts back everything it loaded is a silent overwrite: a place filled by an accepted
  offer went back to open because somebody corrected the title. Send the difference with
  `changedFields(next, opened)` (`src/lib/changedFields.ts`) and keep `opened` as it was when the form
  opened, not the record the list reloads in the background.
- A control whose default means "me" (project owner = ADMIN) must be sent only when it was touched.
- When nothing changed, close the form without a request: several PATCH routes answer 400 to `{}`.
- The test: open the form, change another field directly in the database, save, read both fields.
