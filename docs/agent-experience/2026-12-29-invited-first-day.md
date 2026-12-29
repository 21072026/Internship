# 2026-12-29 — The invited person's first day

- Walk an invitation link as each role on a phone. The register page had every piece of the invitation
  and still told an invited mentor "sign up as a mentee, no invitation needed".
- After registering, call `signIn('credentials')` and let the provider decide; never re-implement its
  refusals. Guard on `useSession().status === 'unauthenticated'`, or testing your own link swaps your session.
- An address for the next page goes through `sessionStorage` (`src/lib/signInEmailHint.ts`), not the URL.
- `brandForOrg()` + `clientBrandOf()` is null for an organization without its own brand: fall back to its name.
- `invite-lifecycle.spec.ts` is red locally against an already running server when the container reaches HIBP:
  its `Passw0rd!23` is a breached password. Let Playwright start the server, or start the HIBP stub.
