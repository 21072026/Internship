import { test, expect } from '@playwright/test';
import { assertPublicHttpsUrl, isPrivateAddress, SsrfBlockedError } from '../src/lib/ssrfGuard';

// Which addresses the server may call on somebody else's say-so. Literals
// only: nothing here needs DNS or the network.

const REFUSED = [
  '0.0.0.0', '10.1.2.3', '127.0.0.1', '100.64.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1',
  '192.0.0.8', '192.0.2.1', '198.18.0.1', '198.19.255.255', '198.51.100.7', '203.0.113.9', '224.0.0.1', '255.255.255.255',
  '::', '::1', '0:0:0:0:0:0:0:1', 'fe80::1', 'fe90::1', 'febf::1', 'fec0::1', 'fc00::1', 'fd12:3456::1', 'ff02::1',
  // IPv4 carried inside IPv6, in every spelling: mapped, compatible, NAT64, 6to4.
  '::ffff:127.0.0.1', '::ffff:7f00:1', '0:0:0:0:0:ffff:a9fe:a9fe', '::127.0.0.1', '64:ff9b::7f00:1', '64:ff9b::169.254.169.254',
  '64:ff9b:1::1', '2002:7f00:1::1', '2001:db8::1', '2001::1',
  'not-an-address',
];
const ALLOWED = ['8.8.8.8', '1.1.1.1', '172.32.0.1', '192.0.1.1', '198.20.0.1', '2606:4700:4700::1111', '2a00:1450:4001:81b::200e', '::ffff:8.8.8.8', '64:ff9b::808:808', '2002:808:808::1'];

test('private, reserved and embedded-private addresses are refused', { tag: '@smoke' }, () => {
  expect(REFUSED.filter((ip) => !isPrivateAddress(ip))).toEqual([]);
});

test('public addresses are allowed', { tag: '@smoke' }, () => {
  expect(ALLOWED.filter((ip) => isPrivateAddress(ip))).toEqual([]);
});

test('an IPv6 literal in a URL is judged as an address', { tag: '@smoke' }, async () => {
  // `URL.hostname` keeps the brackets; the guard must look inside them.
  await expect(assertPublicHttpsUrl('https://[::1]/hook')).rejects.toThrow('That address is not a permitted target');
  await expect(assertPublicHttpsUrl('https://[::ffff:127.0.0.1]/hook')).rejects.toThrow('That address is not a permitted target');
  await expect(assertPublicHttpsUrl('https://[2606:4700:4700::1111]/hook')).resolves.toBeInstanceOf(URL);
});

test('a numeric spelling of a private address is refused', { tag: '@smoke' }, async () => {
  for (const url of ['https://2130706433/', 'https://0x7f.1/', 'https://127.1/', 'https://localhost./', 'https://a.internal/']) {
    await expect(assertPublicHttpsUrl(url), url).rejects.toBeInstanceOf(SsrfBlockedError);
  }
});
