// Keeps `prisma.user.findUnique` from rebuilding itself on every use.
//
// Prisma 5 makes the eight operations below through its "fluent API" wrapper
// (`prisma.user.findUnique(…).org()`), and that wrapper is built on every PROPERTY
// READ, not once: reading `prisma.user.findUnique` copies the model's whole field
// map into a new object once per field. That is quadratic in the number of
// fields, synchronous, and paid before a query is sent. On this schema `User` has
// about 200 fields and `Organization` about 165, so one read costs roughly
// 0.8 ms and 0.5 ms of the event loop; a signed-in page does some forty of them,
// and it was a third of that page's server CPU.
//
// The function a read returns holds nothing about the call (the arguments, the
// call site and the transaction are taken when it is CALLED), so one per
// (model, operation) serves every call. Prisma's model object accepts an
// assignment and then answers from it, which is all this does.
//
// Not covered: the `tx` client of an interactive transaction. Prisma builds a new
// one per transaction, bound to it, so its operations must never be shared.
//
// Dependency-free, so the unit test drives it with a real client and no database.

export const FLUENT_OPERATIONS = [
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'create',
  'update',
  'upsert',
  'delete',
] as const;

/** `MentorshipRelation` → `mentorshipRelation`, the way Prisma names a model on the client. */
export function delegateName(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

/**
 * Pins the operations of every model on `client`. Call it once per client, right
 * after the client is made (about 30 ms for 250 models).
 */
export function pinDelegates(client: object, modelNames: readonly string[]): void {
  const models = client as Record<string, Record<string, unknown> | undefined>;
  for (const name of modelNames) {
    const delegate = models[delegateName(name)];
    if (!delegate) continue;
    // Reflect.set, not `=`: if a later Prisma refuses the assignment, the client
    // keeps working as it did, only slower, instead of throwing at boot.
    for (const op of FLUENT_OPERATIONS) Reflect.set(delegate, op, delegate[op]);
  }
}
