# Last contact on the companies list (2027-01-01)

- `scopeForRole()` is never `{}`: since the tenant conjunct was added, an admin's scope has a key too, so
  "empty scope = reads everything" is always false. Apply the scope to the query instead of testing it.
- The company portal does not exist on the marketing host: a COMPANY sign-in there ends on `/account`. Test a
  company account's view in an internship organisation.
