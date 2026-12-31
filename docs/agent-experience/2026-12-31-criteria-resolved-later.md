# 2026-12-31: criteria resolved at send time can be empty by then

- An audience stored as criteria and resolved at send time reaches nobody, without an error, when what it names was deleted or merged in between. Count it in the delete dialog and move it in the merge: `src/lib/scheduledAudience.ts`.
