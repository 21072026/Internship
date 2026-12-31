# 2026-12-31 · A bulk action beside a single one

- When a list action and a record page do "the same", compare every column they write. The bulk
  deactivation wrote `isActive` alone, so the people it closed kept their session and their remembered
  devices. Both now use `activationColumns()` (`src/lib/accountActivation.ts`).
- `ActivityLog.targetId` holds 191 characters, and `logActivity()` swallows a failed insert. A joined id
  list therefore lost the whole entry from eight people on. Write one entry per person.
- A loop of writes reports `partial` when it stops early, and the screen has to read it.
