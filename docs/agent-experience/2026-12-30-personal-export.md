# The personal data export

- Erasure and export are twins: both list "what we hold about a person". Erasure had a check that
  makes every free-text column name a decision and kept up; the export had none and stayed at four
  kinds of record while the promise on the page said "all". When one list has a guard, tie its twin
  to the same list.
- An `include` on `MentorshipRelation` returns every scalar, so the mentee's file carried the
  mentor's follow-up line (`nextActionNote`). An export uses `select`.
- The more complete a personal export is, the less an impersonating admin may run it.
- Copy that tells a buyer to convert a spreadsheet to CSV outlived the converter by weeks. After a
  feature ships, grep the public pages for the workaround it removed.
