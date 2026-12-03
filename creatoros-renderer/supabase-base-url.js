'use strict';

function validateSupabaseBaseUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new TypeError('SUPABASE_URL must be configured');
  }
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new TypeError('SUPABASE_URL must be an HTTPS origin without credentials, path, query, or fragment');
  }
  return url.origin;
}

module.exports = { validateSupabaseBaseUrl };
