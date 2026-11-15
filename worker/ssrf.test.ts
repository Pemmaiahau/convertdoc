import { describe, expect, it } from 'vitest';
import { anyPrivateAddress, isPrivateIPv4, isPrivateIPv6, parseIPv6, validateTargetUrl } from './ssrf';

describe('isPrivateIPv4', () => {
  it.each([
    ['127.0.0.1', true],
    ['10.1.2.3', true],
    ['172.16.0.1', true],
    ['172.31.255.255', true],
    ['172.32.0.1', false],
    ['192.168.1.1', true],
    ['169.254.169.254', true],
    ['100.64.0.1', true],
    ['0.0.0.0', true],
    ['8.8.8.8', false],
    ['1.1.1.1', false],
    ['224.0.0.1', true],
    ['255.255.255.255', true],
  ])('%s → %s', (ip, expected) => {
    expect(isPrivateIPv4(ip)).toBe(expected);
  });
});

describe('IPv6', () => {
  it('parses compressed forms', () => {
    expect(parseIPv6('::1')).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6('[::ffff:127.0.0.1]')?.slice(5)).toEqual([0xffff, 0x7f00, 0x0001]);
    expect(parseIPv6('2606:4700::1111')).toHaveLength(8);
    expect(parseIPv6('1:2:3:4:5:6:7:8:9')).toBeNull();
    expect(parseIPv6('abcd::ghij')).toBeNull();
  });
  it.each([
    ['::1', true],
    ['::', true],
    ['::ffff:10.0.0.1', true],
    ['::ffff:8.8.8.8', false],
    ['fe80::1', true],
    ['fd12:3456::1', true],
    ['fc00::1', true],
    ['ff02::1', true],
    ['2001:db8::1', true],
    ['2606:4700::1111', false],
  ])('%s private=%s', (ip, expected) => {
    expect(isPrivateIPv6(ip)).toBe(expected);
  });
});

describe('validateTargetUrl', () => {
  it('accepts public https URLs', () => {
    expect(validateTargetUrl('https://example.com/photo.jpg').ok).toBe(true);
    expect(validateTargetUrl('http://example.com:8080/a.pdf').ok).toBe(true);
    expect(validateTargetUrl('https://93.184.216.34/a.png').ok).toBe(true);
  });
  it.each([
    'ftp://example.com/x',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pw@example.com/',
    'http://localhost/x',
    'http://127.0.0.1/x',
    'http://[::1]/x',
    'http://[::ffff:127.0.0.1]/x',
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/',
    'http://10.0.0.5/secret',
    'http://192.168.0.1/',
    'http://intranet/',
    'http://foo.local/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://127.1/',
    'http://example.com:22/',
    'not a url',
    '',
  ])('rejects %s', (u) => {
    const r = validateTargetUrl(u);
    expect(r.ok).toBe(false);
    expect(r.reason).toBeTruthy();
  });
  it('honours an extra blocklist', () => {
    expect(validateTargetUrl('https://evil.example.org/x', ['evil.example.org']).ok).toBe(false);
    expect(validateTargetUrl('https://sub.evil.example.org/x', ['evil.example.org']).ok).toBe(false);
    expect(validateTargetUrl('https://example.org/x', ['evil.example.org']).ok).toBe(true);
  });
});

describe('anyPrivateAddress', () => {
  it('detects private answers from DNS', () => {
    expect(anyPrivateAddress(['93.184.216.34'])).toBe(false);
    expect(anyPrivateAddress(['93.184.216.34', '10.0.0.1'])).toBe(true);
    expect(anyPrivateAddress(['2606:4700::1111'])).toBe(false);
    expect(anyPrivateAddress(['fd00::1'])).toBe(true);
  });
});
