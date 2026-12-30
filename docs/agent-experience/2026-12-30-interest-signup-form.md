# 2026-12-30: the product-update signup (#4629)

- A public form reads its campaign from `landingAttribution()`, never from `window.location` alone: the
  visitor has usually left the address with the parameters.
- A component shared by both products needs its **options** checked, not only its words: an overlay
  renamed "Mentor" but could not remove "Student".
