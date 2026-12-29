# 2026-12-29 — In-app help and tours (#4287)

- `/help` is data plus words: which guide has which sections is `src/lib/helpGuides.ts`, the words are
  dictionary blocks read on the server only. A new screen gets a section there; the unit test fails when a
  linked screen disappears.
- An internship guide needs its **own top-level namespace** (`helpMentor`, …) with a `LEAK_EXEMPT` entry. A
  MARKETING guide lives under `helpCenter.guides`, which is not exempt, so the leak check keeps it clean.
- Write a guide from the dictionary, not from memory: dump the labels per vertical first. Half of the first
  drafts quoted a button by a name it no longer has, or by the other product's name.
- Read the code before stating a rule. "Can a rule be switched on without a dry run?" and "who sets the offer
  stage?" both had a different answer than the page suggests.
- `/sales` had no `TourProvider`, so its new reps never got a tour; a shell without the provider fails silently.
- `next start` plus `E2E_MARKETING_HOST=marketing.localhost` runs help, tour and first-login specs in one minute.
  Without that variable the MARKETING specs land in the wrong world.
- `help-guides.test.mjs` compares every quoted label in a guide with the dictionary of that vertical. Renaming a
  button therefore fails the test until the guide says the new name: fix the guide text, not the test.
