import type { Prisma } from '@prisma/client';
import { searchWhere } from '@/lib/searchText';

const STATUSES = ['NEW', 'CONTACTED', 'CLOSED'] as const;

/** What the enquiry list's address asks for (`status`, `search`): the screen and its file read by the same rule. */
export function inquiryListWhere(params: URLSearchParams): Prisma.CompanyInquiryWhereInput {
  const status = STATUSES.find((s) => s === params.get('status'));
  return {
    ...(status ? { status } : {}),
    AND: [
      searchWhere<Prisma.CompanyInquiryWhereInput>(params.get('search')?.slice(0, 200) ?? '', (text) => [
        { companyName: text }, { contactName: text }, { email: text }, { phone: text }, { message: text },
      ]),
    ],
  };
}
