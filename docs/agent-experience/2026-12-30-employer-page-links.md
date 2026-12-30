# 2026-12-30: links to a host-bound page (#4611)

- A public page that resolves its tenant from the **host** is not reachable for every signed-in
  tenant. Before linking to one from inside the app, ask whether this host serves the reader's
  organization (`employerPagesFor()`); the default organization hides the mistake in every test.
- An opt-in needs a pointer where the need arises. The switch for public roles sat on the profile;
  the person posting a role is on the requisition list.
