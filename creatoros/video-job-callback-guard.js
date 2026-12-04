const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CALLBACK_STATUSES = new Set([
  'planning', 'rendering', 'quality_check', 'ready', 'failed',
  'generating_audio', 'generating_visuals',
]);
const ACTIVE_PROVIDERS = new Set(['local-pc', 'external-renderer']);
const TERMINAL = new Set(['ready', 'failed']);

function plainDataObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) ||
      Object.getOwnPropertySymbols(value).length) {
    throw new TypeError('Invalid ' + label);
  }
  const result = Object.create(null);
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      throw new TypeError('Accessor fields are not accepted in ' + label);
    }
    result[key] = descriptor.value;
  }
  return result;
}

function safeObjectPath(value, ownerId, jobId) {
  if (typeof value !== 'string' || value.length > 512 || value.includes('\\\\') ||
      value.startsWith('/') || value.includes('://')) return false;
  const parts = value.split('/');
  return parts.length >= 3 && parts.length <= 8 &&
    parts[0] === ownerId && parts[1] === jobId &&
    parts.every(part => part && part !== '.' && part !== '..' &&
      /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(part));
}

function canTransition(current, incoming) {
  if (current === incoming) return true;
  if (TERMINAL.has(current)) return false;
  if (incoming === 'planning') return current === 'queued';
  if (incoming === 'failed') return true;
  if (incoming === 'ready') return current !== 'queued';
  if (incoming === 'rendering' || incoming === 'quality_check') {
    return ['planning', 'rendering', 'generating_audio', 'generating_visuals', 'quality_check'].includes(current);
  }
  if (incoming === 'generating_audio' || incoming === 'generating_visuals') {
    return ['planning', 'rendering', 'generating_audio', 'generating_visuals'].includes(current);
  }
  return false;
}

/**
 * Validate and minimize an authenticated renderer callback before any database
 * update. The caller must load the job by ID and pass its trusted row here.
 * Signed preview URLs are intentionally omitted; the server must mint them.
 */
export function guardRendererCallback(jobInput, bodyInput) {
  const job = plainDataObject(jobInput, 'job');
  const body = plainDataObject(bodyInput, 'callback');
  if (typeof job.id !== 'string' || !UUID.test(job.id) ||
      typeof job.user_id !== 'string' || !UUID.test(job.user_id) ||
      !ACTIVE_PROVIDERS.has(job.provider) ||
      !['planning', 'rendering', 'generating_audio', 'generating_visuals', 'quality_check', 'ready', 'failed'].includes(job.status)) {
    throw new TypeError('Invalid or inactive renderer job');
  }
  if (body.job_id !== job.id || typeof body.status !== 'string' || !CALLBACK_STATUSES.has(body.status)) {
    throw new TypeError('Callback job or status is invalid');
  }
  const status = body.status === 'quality_check' ? 'rendering' : body.status;
  if (!canTransition(job.status, status)) throw new TypeError('Invalid renderer status transition');

  const update = Object.create(null);
  update.status = status;
  for (const key of ['video_path', 'audio_path']) {
    if (body[key] !== undefined) {
      if (!safeObjectPath(body[key], job.user_id, job.id)) throw new TypeError('Invalid renderer object path');
      if (key === 'video_path' && body[key] !== `${job.user_id}/${job.id}/storyboard-preview.mp4`) {
        throw new TypeError('Invalid renderer video path');
      }
      update[key] = body[key];
    }
  }
  if (body.provider_job_id !== undefined) {
    if (typeof body.provider_job_id !== 'string' || body.provider_job_id.length > 200 ||
        !body.provider_job_id.trim()) throw new TypeError('Invalid provider job ID');
    update.provider_job_id = body.provider_job_id;
  }
  if (body.error_message !== undefined) {
    if (typeof body.error_message !== 'string' || body.error_message.length > 1000) {
      throw new TypeError('Invalid renderer error message');
    }
    update.error_message = body.error_message;
  }
  // preview_url and unknown fields are never trusted from the renderer.
  return Object.freeze(update);
}
