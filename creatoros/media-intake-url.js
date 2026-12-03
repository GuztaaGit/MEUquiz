import { isIP } from 'node:net';

const BLOCKED_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.test',
  '.invalid',
  '.example',
];

function reject(message) {
  throw new TypeError(\`Unsafe media URL: \${message}\`);
}

/**
 * Validate a media URL before a separate fetcher resolves and downloads it.
 * This is only the URL-shape gate; the downloader must also pin/check DNS
 * results, block private/reserved IP ranges, and revalidate every redirect.
 */
export function validateMediaIntakeUrl(input) {
  if (typeof input !== 'string' || input.length === 0 || input.length > 4096) {
    reject('URL must be a non-empty string of at most 4096 characters');
  }

  let url;
  try {
    url = new URL(input);
  } catch {
    reject('malformed URL');
  }

  if (url.protocol !== 'https:') reject('HTTPS is required');
  if (url.username || url.password) reject('embedded credentials are forbidden');
  if (url.hash) reject('fragments are not accepted');
  if (url.port && url.port !== '443') reject('only port 443 is allowed');

  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  url.hostname = hostname;
  if (!hostname || hostname === 'localhost') reject('local hostnames are forbidden');
  if (isIP(hostname)) reject('IP-literal hosts are forbidden');

  if (BLOCKED_SUFFIXES.some(suffix => hostname.endsWith(suffix))) {
    reject('local or reserved DNS suffix is forbidden');
  }

  const labels = hostname.split('.');
  if (labels.length < 2 || labels.some(label =>
    !label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
  )) {
    reject('hostname must be a valid public DNS name');
  }

  return url.toString();
}
