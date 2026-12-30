# 2026-12-29 — Follow a deep link to its last step

- **After changing a link, walk to the form it promises, on a phone and with an empty account.** The
  parameter worked and every test was green, yet the form was four screens further down and the next
  required step dropped the choice.
- A hand-started server needs `HIBP_RANGE_URL=http://127.0.0.1:4602/range HIBP_ALLOW_INSECURE_STUB=1`: with
  the real breach list, specs that register with `Passw0rd!23` get a 400. `CSP_ENFORCE=1` for `security-headers`.
