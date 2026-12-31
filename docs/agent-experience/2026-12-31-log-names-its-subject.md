# A log line that names nobody

- `ActivityLog` and `AuditLog` rows keep ids, never names: an erased person must not live on in a log line. The screens resolve them on read with `logNames()` (`src/lib/logNames.ts`), inside the tenant. Write the bare id into `detail`; the reader sees the current name.
- To find actions nobody records, list the write routes whose file names no log helper, then check the helpers they call. The big ones hid behind "there is an event for it": an event is not an entry an admin can read.
- An exemption with a reason can go stale. `LEAK_EXEMPT` said a MARKETING org never writes a line that says "mentor"; handing a lead to another rep did.
