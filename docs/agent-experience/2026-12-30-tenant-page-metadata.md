# A page in a tenant's words needs the tenant's metadata

- `/` gets title, canonical and share card from the root layout. A branch that renders
  something else for a host must branch in `generateMetadata` too, and set its own
  `metadataBase`: the default one only accepts the hosts we serve ourselves.
