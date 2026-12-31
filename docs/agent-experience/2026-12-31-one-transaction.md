# 2026-12-31: two writes that belong together (#4763)

- Find them by listing every handler with two or more `prisma.<model>.<write>(` calls and no `$transaction`,
  then ask of each: what does a retry see if only the first one landed? If the retry finishes the job, leave it.
- The worst case is not the missing half but the blocked retry: an agenda created without its lines
  answered "that meeting already has an agenda" the second time.
- "Read text, change one line, write it back" loses the other writer's line. Put the text that was read into
  the `where` of an `updateMany` and do that write first; zero rows means somebody was faster.
- Keep background syncs, notifications and conversation set-up outside the transaction.
