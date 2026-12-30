# 2026-12-30: a "default" depends on the vertical

- An org without `PipelineStage` rows resolves to the internship stages. For a sales org that is
  never a default: whatever deletes its rows must write the preset again (`provisionStagePreset()`).
- "Has rows" is not the same as "customised": a sales org has rows from its first day. Compare
  against `builtInStages(vertical, locale)`.
- `replaceStages()` carries entry gates over by key. A reset deletes first, so the gates go too.
