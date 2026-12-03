import { validateMediaIntakeUrl } from './media-intake-url.js';
import { resolvePublicMediaAddresses } from './media-intake-dns.js';

const DEFAULT_MAX_REDIRECTS = 5;

/**
 * Validate one redirect before a downloader follows it.
 * The caller must disable automatic redirects and connect to one of the returned
 * DNS addresses directly, with TLS SNI and Host set to the validated hostname.
 * The policy intentionally performs no HTTP request.
 */
export async function validateMediaRedirect({
  currentUrl,
  location,
  visited = [],
  redirectCount = 0,
  maxRedirects = DEFAULT_MAX_REDIRECTS,
  lookup,
}) {
  if (typeof currentUrl !== 'string' || typeof location !== 'string' ||
      location.length === 0 || location.length > 4096) {
    throw new TypeError('Invalid media redirect input');
  }
  if (!Number.isInteger(maxRedirects) || maxRedirects < 0 || maxRedirects > 5 ||
      !Number.isInteger(redirectCount) || redirectCount < 0) {
    throw new TypeError('Invalid media redirect limit');
  }
  if (redirectCount >= maxRedirects) {
    throw new TypeError('Media redirect limit exceeded');
  }

  const current = validateMediaIntakeUrl(currentUrl);
  let target;
  try {
    target = validateMediaIntakeUrl(new URL(location, current).toString());
  } catch (error) {
    throw new TypeError('Rejected media redirect target: ' + error.message);
  }

  const normalizedVisited = new Set();
  for (const entry of visited) normalizedVisited.add(validateMediaIntakeUrl(entry));
  normalizedVisited.add(current);
  if (normalizedVisited.has(target)) throw new TypeError('Media redirect loop detected');

  const hostname = new URL(target).hostname;
  const addresses = lookup
    ? await resolvePublicMediaAddresses(hostname, lookup)
    : await resolvePublicMediaAddresses(hostname);
  return { url: target, addresses, redirectCount: redirectCount + 1 };
}
