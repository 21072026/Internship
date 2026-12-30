// The structured data of a public role (#4565): complete and true, or none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { jobPostingJsonLd, isFullyRemote } from '../../src/lib/jobPosting.ts';
import { publicRolePath, roleCouldBePublic } from '../../src/lib/employerPage.ts';

const job = {
  id: 'r1', title: 'Backend', description: 'Build <APIs>.\nTeam of 4.', city: 'Berlin', workMode: 'Hybrid', createdAt: '2026-12-01T00:00:00.000Z', url: 'https://x.example/employers/acme/jobs/r1',
  employer: { name: 'Acme', country: 'DE', websiteUrl: null, logo: null },
};

test('a complete role is described with its place, and typed text is escaped', () => {
  const ld = jobPostingJsonLd(job);
  assert.equal(ld.description, 'Build &lt;APIs&gt;.<br>Team of 4.');
  assert.deepEqual(ld.jobLocation.address, { '@type': 'PostalAddress', addressLocality: 'Berlin', addressCountry: 'DE' });
  assert.equal(ld.jobLocationType, undefined);
  assert.equal(ld.hiringOrganization.logo, undefined);
});

test('a missing fact means no markup', () => {
  assert.equal(jobPostingJsonLd({ ...job, description: ' ' }), null);
  assert.equal(jobPostingJsonLd({ ...job, city: null }), null);
  assert.equal(jobPostingJsonLd({ ...job, employer: { ...job.employer, country: null } }), null);
});

test('only a fully remote role is marked as remote', () => {
  for (const mode of ['remote', ' Remote ', '100% remote']) assert.equal(isFullyRemote(mode), true, mode);
  for (const mode of ['Hybrid', 'remote possible', 'partly remote', '', null]) assert.equal(isFullyRemote(mode), false, String(mode));
  const ld = jobPostingJsonLd({ ...job, city: null, workMode: 'Remote' });
  assert.equal(ld.jobLocationType, 'TELECOMMUTE');
  assert.deepEqual(ld.applicantLocationRequirements, { '@type': 'Country', name: 'DE' });
});

test('a role has a public address only while it is open and its company publishes its roles', () => {
  const role = { id: 'r1', status: 'OPEN', filled: 0, openings: 1 };
  const company = { slug: 'acme', isPublicProfile: true, publicRoles: true, verificationStatus: 'VERIFIED' };
  assert.equal(publicRolePath(role, company), '/employers/acme/jobs/r1');
  for (const change of [{ status: 'DRAFT' }, { filled: 1 }]) assert.equal(publicRolePath({ ...role, ...change }, company), null);
  for (const change of [{ slug: null }, { isPublicProfile: false }, { publicRoles: false }, { verificationStatus: 'SUSPENDED' }]) assert.equal(publicRolePath(role, { ...company, ...change }), null);
});

test('the owner is told only about a role its own switches hold back', () => {
  const role = { id: 'r1', status: 'OPEN', filled: 0, openings: 1 };
  const company = { slug: null, isPublicProfile: false, publicRoles: false, verificationStatus: 'VERIFIED' };
  assert.equal(roleCouldBePublic(role, company), true);
  assert.equal(roleCouldBePublic(role, { ...company, slug: 'acme', isPublicProfile: true }), true);
  assert.equal(roleCouldBePublic(role, { ...company, slug: 'acme', isPublicProfile: true, publicRoles: true }), false);
  assert.equal(roleCouldBePublic(role, { ...company, verificationStatus: 'PENDING' }), false);
  assert.equal(roleCouldBePublic({ ...role, status: 'DRAFT' }, company), false);
});
