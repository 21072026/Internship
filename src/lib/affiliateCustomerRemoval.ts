// Taking a customer off the admin's list (docs/affiliate-module.md § Customers, #4013).
//
// - A customer with no payment and no commission (an account event created it,
//   a test record, a wrong reference) is DELETED. Under the customer's row lock,
//   in one transaction with the count, so a payment recorded meanwhile wins: the
//   payment writer inserts against the customer, and either it commits first (the
//   count sees it, nothing is deleted) or the delete does (its insert then fails
//   on the foreign key, as for any customer that does not exist).
// - A customer with money on it is never deleted — its payments and commissions
//   are the programme's books — it is ARCHIVED: `archivedAt` set, off the admin's
//   customer list (a filter shows them), everything else as it was. Archiving
//   changes no commission and no window; a later payment still lands on it.
// Both audited; another organisation's customer is `not_found`, like an unknown id.

import { prisma } from '@/lib/prisma';

export type DeleteCustomerResult = 'deleted' | 'not_found' | 'has_payments';

export async function deleteCustomer(orgId: string, customerId: string, actorId: string): Promise<DeleteCustomerResult> {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string; externalRef: string }[]>`
      SELECT id, externalRef FROM \`AffiliateCustomer\` WHERE id = ${customerId} AND orgId = ${orgId} FOR UPDATE`;
    if (locked.length === 0) return 'not_found';
    const [payments, commissions] = await Promise.all([
      tx.affiliatePayment.count({ where: { orgId, customerId } }),
      tx.affiliateCommission.count({ where: { orgId, customerId } }),
    ]);
    if (payments > 0 || commissions > 0) return 'has_payments';
    await tx.affiliateCustomer.deleteMany({ where: { id: customerId, orgId } });
    await tx.auditLog.create({
      data: { orgId, actorId, action: 'affiliate.customer.delete', targetId: customerId, detail: JSON.stringify({ ref: locked[0].externalRef }) },
    });
    return 'deleted';
  });
}

/** Archives or restores a customer; false when it is not this organisation's. */
export async function setCustomerArchived(orgId: string, customerId: string, archived: boolean, actorId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.affiliateCustomer.findFirst({ where: { id: customerId, orgId }, select: { archivedAt: true } });
    if (!current) return false;
    if ((current.archivedAt !== null) === archived) return true;
    await tx.affiliateCustomer.updateMany({ where: { id: customerId, orgId }, data: { archivedAt: archived ? new Date() : null } });
    await tx.auditLog.create({
      data: { orgId, actorId, action: archived ? 'affiliate.customer.archive' : 'affiliate.customer.unarchive', targetId: customerId, detail: '{}' },
    });
    return true;
  });
}
