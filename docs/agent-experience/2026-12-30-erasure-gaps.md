## 2026-12-30 — what an erasure walked past (#4572)

- **"Every free-text column is decided" says nothing about the rest of the row.** The erasure
  guard looked at `@db.Text` only. The gaps were an address in `SurveyInvitation`, a name in
  `MeetingGuest`, a title in `Goal`. When a guard lists columns, ask which columns its pattern
  cannot match before trusting its green.
- **Anonymise keeps the row, so no cascade ever runs.** `onDelete: Cascade` from `User` covers the
  hard delete and hides the gap on the other path. A new table that hangs off `User` needs an op in
  `cascadeOnlyOps()` or a reason in `KEPT_ON_ANONYMISE`; the check fails until it has one.
- **An erased row needs a tombstone wherever something writes people back.** The pull connector had
  one; the roster feed matched the anonymised row by `externalId` and would have rewritten the name
  and the phone number the same night. For every importer: what does it do when it meets
  `isErasedAccount()`?
- **Build address-matched ops before the address changes.** `addressErasureOps()` and
  `letterSnapshotOps()` pre-read; they are awaited before the transaction that rewrites
  `User.email` and `Company.contactName`.
