# Public forms on a tenant's own domain

- A public route has no session, so `defaultOrgId()` in one is a question to ask:
  on a tenant's verified domain the visitor means that tenant. `programmeForHost()`
  answers it; company enquiries have their own rule (`publicHostOrg.ts`).
- Filing into another organization makes its admins the ones who decide. Check what
  their decision touches: an approval looks the person up in the whole world, so it
  needed a guard against accounts of another organization.
