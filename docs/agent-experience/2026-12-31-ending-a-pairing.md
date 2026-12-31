# 2026-12-31 · Five ways to end a pairing

- A state that several operations write needs one writer. The plain end, the mentor change, the
  re-match, the win-back and the promotion each set the columns themselves; three of them forgot the
  `RelationLifecycleEvent` row, so the pairing's history stopped before its end. Use `endRelation()`
  (`src/lib/relationEnd.ts`).
- To find these: grep every write of the state's column, then compare what each one writes beside it.
- The outgoing mentor reads that history. A change of mentor is recorded there without its reason (#1801).
