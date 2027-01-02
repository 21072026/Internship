## 2027-01-02 — a cookie-banner test that failed on slow runs (#5112)

- **A spec that empties `storageState` also turns the first-run tour back on.** `e2e/global-setup.ts`
  seeds two things: the cookie choice and `guidance-autostart=off`. A spec that needs the banner and
  signs in as a new ADMIN or MENTOR must keep the second one, or the tour's `aria-modal` bubble opens
  about half a second after the page and takes focus, clicks and the banner with it.
- **To show such a race locally, wait before the failing assertion, and wait long enough.** With
  `next dev` a 4 s wait passed, because `/api/guidance` and the tour's words were still compiling; 25 s
  failed with the same error as CI.
