import type { Prisma } from '@prisma/client';
import { searchWhere } from '@/lib/searchText';

const STATUSES = ['NEW', 'CONTACTED', 'CLOSED'] as const;

/** The requests a postal campaign's letter brought in, by the campaign's code. */
export function fromLetter(code: string): { utmMedium: string; utmCampaign: string } {
  return { utmMedium: 'post', utmCampaign: code };
}

/** What the enquiry list's address asks for (`status`, `search`, `letter`): the screen and its file read by the same rule. */
export function inquiryListWhere(params: URLSearchParams): Prisma.CompanyInquiryWhereInput {
  const status = STATUSES.find((s) => s === params.get('status'));
  const letter = params.get('letter')?.trim().slice(0, 100);
  return {
    ...(letter ? fromLetter(letter) : {}),
    ...(status ? { status } : {}),
    AND: [
      searchWhere<Prisma.CompanyInquiryWhereInput>(params.get('search')?.slice(0, 200) ?? '', (text) => [
        { companyName: text }, { contactName: text }, { email: text }, { phone: text }, { message: text },
      ]),
    ],
  };
}
