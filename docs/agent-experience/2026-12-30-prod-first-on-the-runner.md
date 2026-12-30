# Production first on the one self-hosted runner

- GitHub does not start queued self-hosted jobs in order. A prod swap queued at 01:12 started at
  01:34, after jobs queued at 01:17 and later. There is no priority setting. What works: put
  everything else in one concurrency group, so that at most one of those jobs is in the queue.
- `concurrency.queue: max` keeps up to 100 waiting jobs. Without it, a group holds one waiting
  job and cancels it when the next one arrives. It cannot be combined with `cancel-in-progress: true`.
- To see what the runner did, list the jobs of the runs (`created_at`, `started_at`,
  `completed_at`, `runner_name`) and sort by start. For a job that never got a runner,
  `started_at` equals `created_at` and `runner_name` is empty: leave those out of a wait statistic.
