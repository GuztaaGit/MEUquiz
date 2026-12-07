'use strict';

const net = require('node:net');

const MAX_URL_LENGTH = 2048;
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.test', '.invalid', '.example', '.onion'];

function ipv4ToNumber(address) {
  if (net.isIP(address) !== 4) return null;
  return address.split('.').reduce((value, octet) => ((value * 256) + Number(octet)) >>> 0, 0) >>> 0;
}

function inIpv4Range(address, base, prefix) {
  const value = ipv4ToNumber(address);
  const network = ipv4ToNumber(base);
  if (value === null || network === null) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (value & mask) === (network & mask);
}

function isPublicIpv4(address) {
  if (net.isIP(address) !== 4) return false;
  const blocked = [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
    ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
    ['192.88.99.0', 24], // Deprecated 6to4 relay anycast; do not treat as ordinary public media origin.
    ['224.0.0.0', 4], ['240.0.0.0', 4]
  ];
  return !blocked.some(([base, prefix]) => inIpv4Range(address, base, prefix));
}

function ipv6ToBigInt(address) {
  if (net.isIP(address) !== 6) return null;
  let value = address.toLowerCase();
  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':');
    const ipv4 = ipv4ToNumber(value.slice(lastColon + 1));
    if (ipv4 === null) return null;
    value = value.slice(0, lastColon + 1) +
      ((ipv4 >>> 16) & 0xffff).toString(16) + ':' + (ipv4 & 0xffff).toString(16);
  }
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8 || groups.some(group => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.reduce((result, group) => (result << 16n) | BigInt('0x' + group), 0n);
}

function inIpv6Range(address, base, prefix) {
  const value = ipv6ToBigInt(address);
  const network = ipv6ToBigInt(base);
  if (value === null || network === null) return false;
  const shift = BigInt(128 - prefix);
  return (value >> shift) === (network >> shift);
}

function isPublicIpv6(address) {
  if (net.isIP(address) !== 6) return false;
  const value = address.toLowerCase();
  // Restrict to global-unicast 2000::/3.
  if (!/^[23][0-9a-f]{3}:/i.test(value)) return false;

  // Conservatively exclude 2001:0000::/21, which covers protocol/special-use
  // allocations near the start of 2001::; this is intentionally broader than /23.
  const parts = value.split(':');
  const secondHextet = parts[1] === '' ? 0 : Number.parseInt(parts[1], 16);
  if (parts[0] === '2001' && Number.isInteger(secondHextet) && secondHextet >= 0 && secondHextet <= 0x7ff) {
    return false;
  }

  // 6to4, documentation/benchmark and NAT64 translation ranges are not
  // ordinary public media destinations. NAT64 can encode private IPv4 targets.
  const blocked = [/^2002:/i, /^3fff:/i, /^2001:0?db8:/i];
  if (blocked.some(pattern => pattern.test(value))) return false;
  return ![
    ['64:ff9b::', 96], // Well-known NAT64 prefix
    ['64:ff9b:1::', 48] // Local-use NAT64 prefix
  ].some(([base, prefix]) => inIpv6Range(address, base, prefix));
}

function isPublicAddress(address) {
  return isPublicIpv4(address) || isPublicIpv6(address);
}

function normalizeUrl(input) {
  if (typeof input !== 'string' || input.length === 0 || input.length > MAX_URL_LENGTH) {
    throw new Error('media URL is missing or too long');
  }
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error('media URL is invalid');
  }
  if (url.protocol !== 'https:') throw new Error('media URL must use HTTPS');
  if (url.username || url.password) throw new Error('media URL must not contain credentials');
  if (url.port && url.port !== '443') throw new Error('media URL uses a disallowed port');
  if (url.hash) throw new Error('media URL must not contain a fragment');
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname || hostname === 'localhost' || BLOCKED_SUFFIXES.some(suffix => hostname.endsWith(suffix))) {
    throw new Error('media URL host is not allowed');
  }
  if (net.isIP(hostname.replace(/^\[|\]$/g, ''))) throw new Error('media URL must use a DNS hostname, not an IP literal');
  if (!hostname.includes('.') || hostname.length > 253 || hostname.split('.').some(label =>
    !label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
    throw new Error('media URL hostname is invalid');
  }
  url.hostname = hostname;
  return url;
}

/**
 * Validate a candidate media URL before downloading. resolveHost must return
 * every A/AAAA address for the hostname. The downloader must pin its connection
 * to one of these validated addresses (preserving TLS SNI/Host), and validate
 * every redirect again. Resolving a second time in the HTTP client would leave
 * a DNS-rebinding gap.
 */
async function validateMediaUrl(input, { resolveHost } = {}) {
  const url = normalizeUrl(input);
  if (typeof resolveHost !== 'function') throw new Error('media URL DNS resolver is required');
  let addresses;
  try {
    addresses = await resolveHost(url.hostname);
  } catch {
    throw new Error('media URL hostname could not be resolved');
  }
  if (!Array.isArray(addresses) || addresses.length === 0 || addresses.length > 32 ||
      addresses.some(address => typeof address !== 'string' || !isPublicAddress(address))) {
    throw new Error('media URL resolves to a non-public or invalid address');
  }
  return Object.freeze({ url: url.toString(), hostname: url.hostname, addresses: Object.freeze([...new Set(addresses)]) });
}

module.exports = { MAX_URL_LENGTH, isPublicIpv4, isPublicIpv6, isPublicAddress, normalizeUrl, validateMediaUrl };
