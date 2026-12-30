# 2026-12-30: silent failures on the daily screens

The admin rounds' faults, looked for outside `/admin`.

- **A form that replaces a list must know the list first.** The follow-up form sent "the images I hold" and held
  none when their read had failed, so saving a note deleted them. Send such a field only once it was seeded.
- **Filter in the query, not after `take`.** Offers and document reviews read 50 or 100 rows and then removed the
  ones that do not count, so the rest behind the cut never appeared. If the rule is not a column, read slim,
  judge, then cut.
- **Check the unique keys before calling something a bug.** "The older request wins" read plausibly in the code, but
  `CandidateOutreach` holds one row per company and candidate; only the test for it showed that.
- **An autosave needs a queue.** Two saves before the first answer means two POSTs, because the id is not known yet.
- **A box that returns `null` for "nothing" also returns it for "failed".** `usePanelData()` separates `data`,
  `failed` and `closed` (401/403/404: the box is not for this person and stays hidden).
- **A confirm button must not carry the dialog's own Cancel label.** "Cancel this invitation?" with two buttons
  called Cancel cannot be answered; name the action ("Cancel invitation").
- **Adding a question breaks specs that click once.** Grep `e2e/` for the button's test id and its label, and use
  `acceptConfirmDialog()`.
