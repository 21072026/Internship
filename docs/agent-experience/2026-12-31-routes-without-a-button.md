# 2026-12-31: routes without a button (#4814)

- To find what an admin can set up but not correct, list every `PATCH`/`DELETE` route and search
  `src/app` and `src/components` for a caller. Three had none on a screen: the interview panel edit
  and the form retirement (both finished on the server, with a flag such as `canEdit` nobody read),
  and a source deletion that did not name its cascading API keys and webhooks.
- A finished route may still lack a rule that only a screen makes reachable: the panel edit allowed
  removing every interviewer, which leaves a panel that can never complete.
- `published` and `archived` are two columns. A badge that reads only `publishedAt` calls a retired form live.
