## 2027-01-01: load tests and deploys wait for each other (#4991)

- Self-hosted jobs show the runner label `interncrm` in the API, not `self-hosted`. Filter on it to
  see what ran on the server at a given minute.
- A shared `concurrency` group between a hosted job and a deploy looks simpler, but a job holds its
  group while it waits for a hosted runner, so a full queue would block production for that long.
- Two sides that wait for each other need one rule for a tie. Here a held deploy does not count as
  running, so the load test goes first.
