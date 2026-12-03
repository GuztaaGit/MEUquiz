'use strict';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeEndpoint(value, suffix) {
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    throw new TypeError('worker endpoint must use HTTPS');
  }
  if (!url.pathname.endsWith(suffix) || url.username || url.password || url.hash) {
    throw new TypeError('worker endpoint must be the configured worker-next URL');
  }
  return url;
}

function validateDurableJob(job, { supabaseUrl, bucket = 'creatoros-video' }) {
  if (!job || typeof job !== 'object' || !UUID.test(job.job_id || '') || !UUID.test(job.user_id || '')) {
    throw new TypeError('queue returned an invalid job identity');
  }
  if (typeof job.prompt !== 'string' || job.prompt.trim().length < 3 || job.prompt.length > 5000) {
    throw new TypeError('queue returned an invalid prompt');
  }
  if (!Array.isArray(job.script) || job.script.length < 2 || job.script.length > 12) {
    throw new TypeError('queue returned an invalid approved script');
  }
  const expectedPath = job.user_id + '/' + job.job_id + '/storyboard-preview.mp4';
  if (job.video_path !== expectedPath) throw new TypeError('queue returned an unexpected storage path');
  const base = new URL(supabaseUrl);
  const upload = new URL(job.upload_url);
  if (upload.protocol !== 'https:' || upload.origin !== base.origin ||
      !upload.pathname.startsWith('/storage/v1/object/upload/sign/') ||
      !upload.searchParams.has('token') || upload.username || upload.password || upload.hash) {
    throw new TypeError('queue returned an unsafe signed upload URL');
  }
  const signedObjectPath = decodeURIComponent(upload.pathname.slice('/storage/v1/object/upload/sign/'.length));
  if (signedObjectPath !== bucket + '/' + expectedPath) throw new TypeError('signed upload URL does not match the job storage path');
  const callback = new URL(job.callback_url);
  if (callback.origin !== base.origin ||
      callback.pathname !== '/functions/v1/creatoros-video-jobs/worker-callback' ||
      callback.search || callback.hash || callback.username || callback.password) {
    throw new TypeError('queue returned an unexpected callback URL');
  }
  const duration = Number(job.duration_seconds);
  if (!Number.isInteger(duration) || duration < 5 || duration > 180) {
    throw new TypeError('queue returned an invalid duration');
  }
  return job;
}

function createDurableQueuePoller({
  endpoint,
  secret,
  serviceRoleKey,
  supabaseUrl,
  bucket = 'creatoros-video',
  processJob,
  fetchImpl = fetch,
  intervalMs = 2000,
  maxBackoffMs = 30000,
  onError = () => {},
  canPoll = () => true
}) {
  if (typeof secret !== 'string' || secret.length < 32) throw new TypeError('worker secret must be at least 32 characters');
  if (typeof serviceRoleKey !== 'string' || serviceRoleKey.length < 32) throw new TypeError('Supabase service role JWT is required for the protected Edge Function gateway');
  if (typeof processJob !== 'function') throw new TypeError('processJob is required');
  if (!Number.isInteger(intervalMs) || intervalMs < 1) throw new TypeError('intervalMs must be positive');
  if (!Number.isInteger(maxBackoffMs) || maxBackoffMs < intervalMs) throw new TypeError('maxBackoffMs must be at least intervalMs');
  const endpointUrl = safeEndpoint(endpoint, '/worker-next');
  const baseUrl = new URL(supabaseUrl);
  if (endpointUrl.origin !== baseUrl.origin) throw new TypeError('worker endpoint must use the configured Supabase origin');

  let stopped = false;
  let started = false;
  let loopPromise = null;
  let sleepTimer = null;
  let wakeSleep = null;

  async function pollOnce() {
    const response = await fetchImpl(endpointUrl.toString(), {
      method: 'POST',
      // Never follow redirects: this request carries both the worker secret and a privileged API key.
      redirect: 'error',
      headers: { 'x-creatoros-worker-secret': secret, 'apikey': serviceRoleKey, 'authorization': 'Bearer ' + serviceRoleKey, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error('durable queue poll failed with HTTP ' + response.status);
    const data = await response.json();
    if (!data || !Object.prototype.hasOwnProperty.call(data, 'job')) {
      throw new Error('durable queue response is malformed');
    }
    if (data.job === null) return null;
    return validateDurableJob(data.job, { supabaseUrl: baseUrl.toString(), bucket });
  }

  function sleep(ms) {
    return new Promise(resolve => {
      wakeSleep = () => { if (sleepTimer) clearTimeout(sleepTimer); sleepTimer = null; wakeSleep = null; resolve(); };
      sleepTimer = setTimeout(wakeSleep, ms);
    });
  }

  async function loop() {
    let backoff = intervalMs;
    while (!stopped) {
      if (!canPoll()) { await sleep(intervalMs); continue; }
      try {
        const job = await pollOnce();
        if (stopped) break;
        if (job) {
          await processJob(job);
          backoff = intervalMs;
        } else {
          await sleep(intervalMs);
        }
      } catch (error) {
        try { onError(error); } catch {}
        await sleep(backoff);
        backoff = Math.min(maxBackoffMs, Math.max(intervalMs, backoff * 2));
      }
    }
  }

  return {
    pollOnce,
    start() {
      if (started) return loopPromise;
      started = true;
      loopPromise = loop();
      return loopPromise;
    },
    async stop() {
      stopped = true;
      if (wakeSleep) wakeSleep();
      if (loopPromise) await loopPromise;
    },
    get isStopped() { return stopped; }
  };
}

module.exports = { createDurableQueuePoller, validateDurableJob };
