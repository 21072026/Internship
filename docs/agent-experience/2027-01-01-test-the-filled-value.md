# A test that sees only the empty value proves nothing (#4982)

`GET /api/mentorship` adds `lastContactAt` in its unpaged answer; the paged one never did. The new column therefore read
"Not yet" on every row, and the spec passed, because it only checked a pair without contact. The screenshot showed it:
"2 interactions, last contact: not yet". For a new column, assert one row with a value and one without, and look at the
screen with seeded data before publishing.
