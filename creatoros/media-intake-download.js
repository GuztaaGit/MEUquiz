import https from 'node:https';
import { resolvePublicMediaAddresses } from './media-intake-dns.js';
import { validateMediaIntakeUrl } from './media-intake-url.js';
import { validateMediaRedirect } from './media-intake-redirect.js';
import { validateMediaSignature } from './media-intake-signature.js';

const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);
const ALLOWED_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/avif',
  'video/mp4', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav',
]);
const DEFAULT_MAX_BYTES = 25 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * Fetch bounded media without automatic redirects. Every connection is pinned
 * to a public DNS answer while TLS SNI and the Host header retain the URL host.
 * Returns a Buffer; callers must persist it using their own safe storage policy.
 */
export async function downloadMediaSafely(input, {
  lookup,
  requestImpl = https.request,
  maxBytes = DEFAULT_MAX_BYTES,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxRedirects = 5,
} = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 100 * 1024 * 1024) {
    throw new TypeError('Invalid media download size limit');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60_000) {
    throw new TypeError('Invalid media download timeout');
  }
  if (!Number.isInteger(maxRedirects) || maxRedirects < 0 || maxRedirects > 5) {
    throw new TypeError('Invalid media redirect limit');
  }

  const firstUrl = validateMediaIntakeUrl(input);
  const firstHost = new URL(firstUrl).hostname;
  const firstAddresses = await resolvePublicMediaAddresses(firstHost, lookup);
  return downloadValidated(firstUrl, firstAddresses, [], 0);

  async function downloadValidated(url, addresses, visited, redirectCount) {
    const parsed = new URL(url);
    const pinned = addresses[0];
    if (!pinned) throw new TypeError('No validated media address available');

    const response = await requestOnce(parsed, pinned);
    if (REDIRECT_CODES.has(response.statusCode)) {
      const location = response.headers.location;
      response.resume?.();
      if (typeof location !== 'string' || location.length === 0) {
        throw new TypeError('Media redirect missing Location');
      }
      const next = await validateMediaRedirect({
        currentUrl: url,
        location,
        visited,
        redirectCount,
        maxRedirects,
        lookup,
      });
      return downloadValidated(next.url, next.addresses, [...visited, url], next.redirectCount);
    }

    if (response.statusCode !== 200) {
      response.resume?.();
      throw new Error('Media source returned HTTP ' + response.statusCode);
    }

    const contentType = String(response.headers['content-type'] || '')
      .split(';', 1)[0].trim().toLowerCase();
    if (!ALLOWED_TYPES.has(contentType)) {
      response.resume?.();
      throw new TypeError('Unsupported media content type');
    }

    const declaredLength = response.headers['content-length'];
    if (declaredLength !== undefined) {
      if (!/^\\d+$/.test(String(declaredLength)) || Number(declaredLength) > maxBytes) {
        response.resume?.();
        throw new RangeError('Media exceeds download size limit');
      }
    }

    const body = await collectBounded(response, maxBytes, timeoutMs);
    validateMediaSignature(body, contentType);
    return body;
  }

  function requestOnce(parsed, pinned) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = error => {
        if (settled) return;
        settled = true;
        reject(error);
      };

      const host = parsed.hostname;
      const req = requestImpl({
        protocol: 'https:',
        hostname: host,
        servername: host,
        port: 443,
        path: parsed.pathname + parsed.search,
        method: 'GET',
        agent: false,
        rejectUnauthorized: true,
        maxHeaderSize: 16 * 1024,
        headers: {
          host,
          accept: [...ALLOWED_TYPES].join(', '),
          'user-agent': 'CreatorOS-MediaIntake/1.0',
        },
        lookup: (requestedHost, options, callback) => {
          if (requestedHost !== host) {
            callback(new Error('Unexpected hostname in pinned lookup'));
            return;
          }
          callback(null, pinned.address, pinned.family);
        },
      }, response => {
        if (settled) {
          response.resume?.();
          return;
        }
        settled = true;
        resolve(response);
      });
      req.on('error', fail);
      req.setTimeout(timeoutMs, () => req.destroy(new Error('Media request timed out')));
      req.end();
    });
  }
}

function collectBounded(response, maxBytes, timeoutMs) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const deadline = setTimeout(() => {
      fail(new Error('Media response timed out'));
    }, timeoutMs);

    const finish = () => {
      clearTimeout(deadline);
      settled = true;
    };
    const fail = error => {
      if (settled) return;
      finish();
      response.destroy?.();
      reject(error);
    };

    response.on('data', chunk => {
      if (settled) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buffer.length;
      if (total > maxBytes) {
        fail(new RangeError('Media exceeds download size limit'));
        return;
      }
      chunks.push(buffer);
    });
    response.on('error', fail);
    response.on('aborted', () => fail(new Error('Media response aborted before completion')));
    response.on('close', () => {
      if (!settled) fail(new Error('Media response closed before completion'));
    });
    response.on('end', () => {
      if (settled) return;
      finish();
      resolve(Buffer.concat(chunks, total));
    });
  });
}
