# 2026-12-30: a sales rep's first day (#4639)

- `useHasCapability()` answers "yes" for every internship module when no `CapabilitiesProvider` is
  mounted. A new shell mounts it, or a marketing screen offers mentorship pages that only redirect.
- A link that redirects back to where the person came from passes every "does it open" test. Click it
  in an org with no rows and compare the address with the one the button promised.
- Walking a brand-new org needs its own `PipelineStage` rows; copy them from `templateStagePayload()`.
