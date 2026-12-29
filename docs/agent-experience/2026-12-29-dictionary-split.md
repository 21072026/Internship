# 2026-12-29: splitting the 45k-line dictionary

- Three tools read the dictionary as **text** (`scripts/i18n-scopes.mjs`, `scripts/i18n-dict-lib.mjs`,
  `scripts/affected-specs.mjs`). Moving the texts does not break them loudly: the affected-spec picker would
  have treated every moved string as removed copy, and a text change as touching nothing.
- The proof that a page ships the same dictionary is a byte-identical `src/i18n/scopes.generated.ts` before and
  after, plus deep equality of the three dictionaries. Key order between namespaces changed; nothing reads it.
- `src/i18n/messages/` imports name `.ts` (`allowImportingTsExtensions`): unit tests and `check:i18n` load the
  dictionary in plain Node, and most of them do not register the extensionless resolve hook.
- A spread merge hides a duplicate namespace from TypeScript, so a unit test has to look for it.
