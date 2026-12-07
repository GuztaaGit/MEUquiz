'use strict';

const https = require('node:https');
const net = require('node:net');
const { validateMediaUrl } = require('./media-url-policy');
const { inspectMediaBytes } = require('./media-content-inspection');

const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_MAX_REDIRECTS = 3;
const MEDIA_TYPES = /^(?:audio|image|video)\//;

function singleHeaderValue(headers, headersDistinct, name) {
  const key = name.toLowerCase();
  const distinctValues = headersDistinct && headersDistinct[key];
  if (Array.isArray(distinctValues) && distinctValues.length > 1) {
    throw new Error(`media fetch ${key} header is ambiguous`);
  }
  const value = headers && headers[key];
  if (Array.isArray(value) && value.length > 1) {
    throw new Error(`media fetch ${key} header is ambiguous`);
  }
  if (Array.isArray(value)) return value[0];
  if (value === undefined && Array.isArray(distinctValues)) return distinctValues[0];
  return value;
}

function validateOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error('media fetch options are required');
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > DEFAULT_MAX_BYTES) throw new Error('media fetch maxBytes is invalid');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000) throw new Error('media fetch timeout is invalid');
  if (!Number.isSafeInteger(maxRedirects) || maxRedirects < 0 || maxRedirects > 5) throw new Error('media fetch redirect limit is invalid');
  if (typeof options.resolveHost !== 'function') throw new Error('media fetch DNS resolver is required');
  return { maxBytes, timeoutMs, maxRedirects };
}

function requestPinned(url, address, { requestImpl, timeoutMs, maxBytes }) {
  const requester = requestImpl || https.request;
  const family = net.isIP(address);
  if (!family) return Promise.reject(new Error('validated media address is invalid'));

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      error ? reject(error) : resolve(value);
    };

    const requestOptions = {
      protocol: 'https:',
      hostname: url.hostname,
      port: 443,
      servername: url.hostname,
      method: 'GET',
      path: url.pathname + url.search,
      agent: false,
      headers: { accept: 'audio/*, image/*, video/*, application/octet-stream;q=0.5', 'user-agent': 'CreatorOS-MediaIntake/1.0' },
      lookup(hostname, lookupOptions, callback) {
        if (hostname.toLowerCase() !== url.hostname.toLowerCase()) {
          callback(new Error('media fetch attempted an unexpected DNS lookup'));
          return;
        }
        callback(null, address, family);
      }
    };

    let request;
    try {
      request = requester(requestOptions, response => {
        const status = response.statusCode || 0;
        const headers = response.headers || {};
        const headersDistinct = response.headersDistinct || null;
        if ([301, 302, 303, 307, 308].includes(status)) {
          let location;
          try {
            location = singleHeaderValue(headers, headersDistinct, 'location');
          } catch (error) {
            response.destroy?.();
            finish(error);
            return;
          }
          response.resume?.();
          finish(null, { status, location, headers, body: Buffer.alloc(0) });
          return;
        }
        if (status !== 200) {
          response.resume?.();
          finish(new Error('media fetch returned an unexpected HTTP status'));
          return;
        }

        // Node's normalized `headers` can hide duplicate wire headers. Prefer
        // `headersDistinct`, which preserves every received Content-Length value.
        let rawLength;
        try {
          rawLength = singleHeaderValue(headers, headersDistinct, 'content-length');
        } catch (error) {
          response.destroy?.();
          finish(error);
          return;
        }
        if (rawLength !== undefined && (!(typeof rawLength === 'string' && rawLength.length > 0 && rawLength.length <= 15 && [...rawLength].every(character => character >= '0' && character <= '9')) || !Number.isSafeInteger(Number(rawLength)))) {
          response.destroy?.();
          finish(new Error('media fetch content length is invalid'));
          return;
        }
        const contentLength = rawLength === undefined ? null : Number(rawLength);
        if (contentLength !== null && contentLength > maxBytes) {
          response.destroy?.();
          finish(new Error('media fetch exceeded the byte limit'));
          return;
        }
        let rawType;
        try {
          rawType = singleHeaderValue(headers, headersDistinct, 'content-type');
        } catch (error) {
          response.destroy?.();
          finish(error);
          return;
        }
        const contentType = typeof rawType === 'string' ? rawType.split(';', 1)[0].trim().toLowerCase() : '';
        if (!MEDIA_TYPES.test(contentType) && contentType !== 'application/octet-stream') {
          response.destroy?.();
          finish(new Error('media fetch content type is not allowed'));
          return;
        }

        const chunks = [];
        let total = 0;
        response.on('data', chunk => {
          if (settled) return;
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += bytes.length;
          if (total > maxBytes) {
            response.destroy?.();
            request.destroy?.(new Error('media fetch exceeded the byte limit'));
            finish(new Error('media fetch exceeded the byte limit'));
            return;
          }
          chunks.push(bytes);
        });
        response.on('end', () => {
          try {
            if (contentLength !== null && total !== contentLength) {
              throw new Error('media fetch content length mismatch');
            }
            const body = Buffer.concat(chunks, total);
            const inspection = inspectMediaBytes(body, contentType);
            finish(null, { status, headers, contentType, mediaKind: inspection.kind, body });
          } catch (error) {
            finish(error);
          }
        });
        response.on('error', error => finish(error));
        response.on('aborted', () => finish(new Error('media fetch response was aborted')));
      });
    } catch (error) {
      finish(error);
      return;
    }

    request.on?.('error', error => finish(error));
    request.setTimeout?.(timeoutMs, () => request.destroy?.(new Error('media fetch timed out')));
    request.end?.();
  });
}

/**
 * Fetch bounded media bytes with DNS pinning and manual redirect validation.
 * No cookies, authorization headers, or caller-controlled headers are forwarded.
 * The returned bytes are untrusted; callers must perform format/content/rights QA
 * before storing or using them. This function never writes files or uploads.
 */
async function fetchMediaBytes(input, options = {}) {
  const { maxBytes, timeoutMs, maxRedirects } = validateOptions(options);
  const requestImpl = options.requestImpl;
  let current = input;

  for (let redirectCount = 0; ; redirectCount++) {
    const validated = await validateMediaUrl(current, { resolveHost: options.resolveHost });
    let result;
    let lastError;
    for (const address of validated.addresses) {
      try {
        result = await requestPinned(new URL(validated.url), address, { requestImpl, timeoutMs, maxBytes });
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (!result) throw lastError || new Error('media fetch failed');

    if ([301, 302, 303, 307, 308].includes(result.status)) {
      if (redirectCount >= maxRedirects) throw new Error('media fetch redirect limit exceeded');
      if (typeof result.location !== 'string' || result.location.length === 0 || result.location.length > 2048) {
        throw new Error('media fetch redirect location is invalid');
      }
      let next;
      try {
        next = new URL(result.location, validated.url);
      } catch {
        throw new Error('media fetch redirect location is invalid');
      }
      current = next.toString();
      continue;
    }

    return Object.freeze({
      url: validated.url,
      contentType: result.contentType,
      mediaKind: result.mediaKind,
      byteLength: result.body.length,
      body: result.body
    });
  }
}

module.exports = { DEFAULT_MAX_BYTES, DEFAULT_TIMEOUT_MS, DEFAULT_MAX_REDIRECTS, fetchMediaBytes };
