# A route that no screen calls (#4885)

- Saved views had a `PATCH` and session agendas a `DELETE` since they were written; no
  screen used either. Search the callers of every `PATCH`/`DELETE` route now and then:
  what is missing is usually one button.
- A log that stores ids is searched through the accounts (`accountIdsMatching()` in
  `src/lib/auditQuery.ts`), so a name works as well as an address. Keep the address
  written on the row in the filter too: a refused sign-in has no account.
