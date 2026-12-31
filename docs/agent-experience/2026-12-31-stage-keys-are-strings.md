# 2026-12-31: a stage key is a plain string everywhere

- Nothing ties a stored stage key to `PipelineStage`: a removed stage leaves documents, surveys, rules, limits and settings behind that stop without an error. `src/lib/stageReferences.ts` is the list; a new column that holds a stage key belongs there.
- A `<select>` whose stored value has no option shows its first option. For a stage picker that reads "all stages" while the value means nobody: use `withStoredStage()`.
