'use strict';

const crypto = require('node:crypto');

function equalSecret(expected, supplied) {
  if (typeof expected !== 'string' || !expected || typeof supplied !== 'string') return false;
  const hash = value => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(hash(expected), hash(supplied));
}

function callbackUrl(requested, configured) {
  if (!configured) throw new Error('Worker callback URL is not configured');
  const trusted = new URL(configured);
  const local = trusted.hostname === 'localhost' || trusted.hostname === '127.0.0.1' || trusted.hostname === '[::1]';
  if (trusted.username || trusted.password || trusted.hash || (trusted.protocol !== 'https:' && !(local && trusted.protocol === 'http:'))) {
    throw new Error('Worker callback URL must use HTTPS');
  }
  if (requested && new URL(requested).href !== trusted.href) throw new Error('Untrusted worker callback URL');
  return trusted.href;
}

async function sendCallback({ url, secret, gatewayToken, payload, fetchImpl = fetch, attempts = 3, timeoutMs = 5000 }) {
  if (typeof gatewayToken !== 'string' || !gatewayToken) throw new Error('Supabase gateway token is not configured');
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetchImpl(url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'Content-Type': 'application/json',
          'apikey': gatewayToken,
          'Authorization': 'Bearer ' + gatewayToken,
          'x-creatoros-worker-secret': secret
        },
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error('Worker callback failed (' + response.status + ')');
      return;
    } catch (error) {
      lastError = error;
      if (attempt + 1 < attempts) await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1)));
    }
  }
  throw new Error('Worker callback unavailable after retries: ' + lastError.message);
}

async function runVideoJob(job, { render, callback, logger = console }) {
  try {
    await render(job);
    return { status: 'completed' };
  } catch (error) {
    const message = String(error?.message || 'Unknown render error').slice(0, 1000);
    logger.error('CreatorOS render failed', job.job_id, message);
    try {
      await callback(job, 'failed', { error_message: message });
    } catch (callbackError) {
      logger.error('CreatorOS terminal callback failed', job.job_id, callbackError.message);
      return { status: 'failed', callbackDelivered: false };
    }
    return { status: 'failed', callbackDelivered: true };
  }
}

module.exports = { equalSecret, callbackUrl, sendCallback, runVideoJob };
