## 2026-12-30 — reading an internal figure from production through a public run log

- Run logs of a public repository are public. A one-off read on the server can still go through the
  self-hosted runner when the step encrypts its output (`openssl cms -encrypt`) to a certificate the
  caller passes as an input. The key never leaves the caller. `erasure-leftovers.yml` is the example.
- Encrypt stderr as well: an error message is where an unexpected value shows up.
