# 2026-12-29 — Copy pass over TR/DE/EN (#4291)

- **Edit TR/DE through `i18n:export` / `i18n:import`; add keys and edit EN in `dictionaries.ts`.** For a few
  hundred edits, a small patch file (`locale|key|old=>new`) applied to the export catches a wrong key at once.
- **A term or register sweep needs a second reading of the overlay.** `verticalOverlays.ts` overrides single
  keys, so changing the base register leaves "du" and "Sie" on one screen of the MARKETING product.
- **The leak ratchet only knows mentor / mentee / internship.** "Candidate", "programme", "cohort", "university"
  and "CV" pass it and still read wrong to a sales team. Resolve the overlaid dictionary and search that.
- **A word that is missing is easier to find in the code than on the screen.** Three greps found most of it:
  `label: x.stage`, `body.error` shown as is, and an English sentence inside a `sendEmail({ html })`.
- **An empty list has two reasons.** "No … yet" under an active filter tells the reader the data is gone. Use
  `t.common.noMatches` when a filter is set.
- **Values in mail HTML go through `mailHtml()`** (`src/lib/mailText.ts`). Several older mails interpolated a
  person's name unescaped, one of them fed by a public form.
- `check:demo-fidelity` needs a `DATABASE_URL`; without one it is the only red check locally.
