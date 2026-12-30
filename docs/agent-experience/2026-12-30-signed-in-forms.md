# Open the public forms with a session, too

- Every public form was tested signed out. Signed in, `/apply-as-mentor` answered "received" for the
  person's own address and stored nothing (the no-enumeration rule), and `/auth/register` showed an
  empty form. A silent accept is right for a stranger, wrong for the owner of the session.
- `/demo` leaves for the public demo site when the build is not a demo: a local walk over the public
  pages must skip it.
