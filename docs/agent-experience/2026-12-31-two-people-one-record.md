# 2026-12-31: two people, one record

- A form that sends only what changed protects the other fields, not the field itself. For a value that others move all day (a stage), send what the screen showed and let the server refuse when it is no longer true.
- An Undo is such a write too. Its expected value is the one the first move wrote, not the one it goes back to.
- `update({ where: { id } })` after a read decides nothing between two requests. A guarded `updateMany` inside the transaction, with `count === 0` as the loser, does.
- The refusal must bring the screen up to date. An error next to the old value invites the same click again.
- A PUT that replaces a whole list needs no `updatedAt`: hand out a hash of what was read (`contentVersion()`) and compare it on save. Hash the stored rows, not a view of them that follows the reader's language.
