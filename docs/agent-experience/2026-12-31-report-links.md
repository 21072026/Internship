# Reports as links (#4888)

- Read `docs/lists.md` to its end before moving a list's state into the address: the safeguarding
  search stays out on purpose, because it is for words people wrote.
- A default that moves with the day ("until today") must not be written to the address, or a link
  saved today is a frozen report tomorrow. `useListState()` leaves out what equals the default.
- An id from an old link (a deleted cohort) answers 404: fall back to "all", not to an error.
