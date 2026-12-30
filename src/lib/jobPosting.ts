// The schema.org JobPosting of a public role (#4565). Pure, unit-tested in
// scripts/test/job-posting.test.mjs.
//
// A posting a search engine lists must be true and complete: without a
// description, a place and its country there is no markup at all, rather than a
// guessed one. The page itself exists either way.

export interface JobPostingFacts {
  id: string;
  title: string;
  description: string | null;
  city: string | null;
  workMode: string | null;
  createdAt: string;
  url: string;
  employer: { name: string; country: string | null; websiteUrl: string | null; logo: string | null };
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Free text a person typed: only a role that says plainly it is remote counts as one. */
export const isFullyRemote = (workMode: string | null) => /^(fully |100 ?% )?remote$/i.test(workMode?.trim() ?? '');

export function jobPostingJsonLd(job: JobPostingFacts): object | null {
  const { employer } = job;
  const description = job.description?.trim();
  const city = job.city?.trim();
  const remote = isFullyRemote(job.workMode);
  if (!description || !employer.country || (!city && !remote)) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    // The property is HTML; what the company typed is plain text.
    description: escapeHtml(description).replace(/\r?\n/g, '<br>'),
    datePosted: job.createdAt,
    url: job.url,
    identifier: { '@type': 'PropertyValue', name: employer.name, value: job.id },
    hiringOrganization: {
      '@type': 'Organization',
      name: employer.name,
      ...(employer.websiteUrl ? { sameAs: employer.websiteUrl } : {}),
      ...(employer.logo ? { logo: employer.logo } : {}),
    },
    ...(remote
      ? { jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: { '@type': 'Country', name: employer.country } }
      : { jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: city, addressCountry: employer.country } } }),
  };
}
