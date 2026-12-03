import { isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';

function ipv4Number(address) {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) {
    return null;
  }
  return parts.reduce((value, part) => (value * 256) + part, 0) >>> 0;
}

function inV4Range(address, network, prefix) {
  const value = ipv4Number(address);
  const base = ipv4Number(network);
  if (value === null || base === null) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (value & mask) === (base & mask);
}

function isPublicV4(address) {
  const blocked = [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10],
    ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
    ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
    ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
    ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
  ];
  return !blocked.some(([network, prefix]) => inV4Range(address, network, prefix));
}

function ipv6Words(address) {
  let value = address.toLowerCase();
  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':');
    const v4 = ipv4Number(value.slice(lastColon + 1));
    if (v4 === null) return null;
    value = value.slice(0, lastColon + 1) +
      ((v4 >>> 16).toString(16)) + ':' + ((v4 & 0xffff).toString(16));
  }
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const words = [...left, ...Array(missing).fill('0'), ...right].map(word => parseInt(word || '0', 16));
  return words.length === 8 && words.every(word => Number.isInteger(word) && word >= 0 && word <= 0xffff)
    ? words : null;
}

function isPublicV6(address) {
  const words = ipv6Words(address);
  if (!words) return false;

  // IPv4-mapped IPv6 must be evaluated using the embedded IPv4 policy.
  if (words.slice(0, 5).every(word => word === 0) && words[5] === 0xffff) {
    const v4 = ((words[6] << 16) | words[7]) >>> 0;
    return isPublicV4([v4 >>> 24, (v4 >>> 16) & 255, (v4 >>> 8) & 255, v4 & 255].join('.'));
  }

  // Accept only global-unicast space; deny documentation, transition and special ranges.
  if ((words[0] & 0xe000) !== 0x2000) return false;
  if (words[0] === 0x2001 && (words[1] & 0xfe00) === 0) return false; // 2001::/23 special-use
  if (words[0] === 0x2001 && words[1] === 0x0db8) return false; // documentation
  if (words[0] === 0x2002) return false; // 6to4 transition
  return true;
}

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return isPublicV4(address);
  if (family === 6) return isPublicV6(address);
  return false;
}

/**
 * Resolve all DNS answers and reject the hostname if ANY answer is non-public.
 * The caller must connect to one of these returned addresses directly (pinning),
 * preserve the original hostname for TLS SNI/Host, disable redirects, and repeat
 * this policy for every redirect. This function does not perform HTTP requests.
 */
export async function resolvePublicMediaAddresses(hostname, lookup = dnsLookup) {
  if (typeof hostname !== 'string' || hostname.length === 0 || isIP(hostname)) {
    throw new TypeError('Expected a DNS hostname, not an IP literal');
  }

  const records = await lookup(hostname, { all: true, verbatim: true });
  if (!Array.isArray(records) || records.length === 0) {
    throw new TypeError('Media hostname has no DNS addresses');
  }

  const unique = new Map();
  for (const record of records) {
    if (!record || typeof record.address !== 'string' ||
        (record.family !== 4 && record.family !== 6) ||
        isIP(record.address) !== record.family ||
        !isPublicAddress(record.address)) {
      throw new TypeError('Media hostname resolves to a non-public address');
    }
    unique.set(record.family + ':' + record.address, {
      address: record.address,
      family: record.family,
    });
  }
  return [...unique.values()];
}
