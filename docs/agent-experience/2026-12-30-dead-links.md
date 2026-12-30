# Dead mailed links and the baselines a feature forgets (2026-12-30)

- A script that opens every tokened public page with a bad token (both hosts, phone
  width) and prints status, `h1`, text and buttons finds the dead ends in two minutes.
  Six of 38 addresses gave no next step. New mailed link: render `DeadLinkHelp` in its
  invalid state.
- `apiFailure()` words a 400 as "check the form fields". A route whose only 400 is an
  unreadable link needs its own sentence at the call site.
- A change to the first screen of the portal, landing, sign-in or dashboards must renew
  the `visual-regression` baselines in the same PR; otherwise the next PR goes red.
- `visual-baselines.yml` stuck at "Install Playwright browser" for 20 minutes: that step
  takes 13 seconds. Cancel it and dispatch again.
