'use strict';

function validateSupabaseBaseUrl(value, { allowInsecureLoopback = false } = {}) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new TypeError('SUPABASE_URL must be configured');
  }
  const url = new URL(value);
  const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  const isLoopbackHttp = allowInsecureLoopback && url.protocol === 'http:' && loopbackHosts.has(url.hostname);
  if ((url.protocol !== 'https:' && !isLoopbackHttp) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new TypeError('SUPABASE_URL must be an HTTPS origin; insecure HTTP is permitted only for explicitly enabled loopback tests, without credentials, path, query, or fragment');
  }
  return url.origin;
}

module.exports = { validateSupabaseBaseUrl };
