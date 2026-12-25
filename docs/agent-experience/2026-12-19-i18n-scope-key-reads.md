# 2026-12-19 — i18n scope scan: keys are not namespaces (#4129)

- Profiling an SSR page under load locally: `node --cpu-prof --cpu-prof-dir=… node_modules/next/dist/bin/next start`. The process renames itself `next-server`, so `pkill -f cpu-prof` misses it. Send SIGINT to its pid, then filter out startup samples by timestamp before ranking functions.
- In a production build, `/` makes **no** DB query once warm (public stats are cached; MariaDB `general_log` showed nothing). The stress cost is React render + flight serialization + gzip, which scales with HTML size.
- To see what the root shell dictionary costs, decode the largest `self.__next_f.push` chunk and measure each namespace under `"dict"`. Then `node scripts/i18n-scopes.mjs --why=<ns>` names the file that pulled it in.
- Not every `--why` hit is a false positive. `meetings`, `feedback` and `privacy` are really read by root providers (MeetingLauncher, FloatingNotes, FeedbackWidget). Moving them out of the shell needs those providers restructured, not a scanner change.
- Local A/B with `scripts/stress-test.mjs` (20 workers, 20 s, 4 cores) is noisy at ±10 %. Run each side twice.
