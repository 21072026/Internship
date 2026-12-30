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
- **A second list of "every personal column" drifts unless a test ties it to the first** (#4577).
  The preview sanitiser printed "verification passed" on a copy that still held contact names,
  survey invitees and a live connector key. It is now compared with the erasure decisions.
- **Withdrawing a consent is also an erasure** (#4575). A gate on the next call does not remove
  what the last call stored. The AI task registry names each task's consent, so the withdrawal
  reads what to delete from there.
- **A counter run on production prints numbers, also when it fails** (#4580). A Prisma error can
  quote the values of the query, so the script prints the error code and not the message.
