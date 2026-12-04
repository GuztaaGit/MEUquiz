const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["planning", "rendering", "quality_check", "ready", "failed", "generating_audio", "generating_visuals"]);
const ACTIVE_PROVIDERS = new Set(["local-pc", "external-renderer"]);
const TERMINAL = new Set(["ready", "failed"]);

function plainDataObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) ||
      Object.getOwnPropertySymbols(value).length) throw new TypeError("Invalid " + label);
  const copy = Object.create(null);
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, "value")) throw new TypeError("Accessor fields are not accepted");
    copy[key] = descriptor.value;
  }
  return copy;
}

function safePath(value, ownerId, jobId) {
  if (typeof value !== "string" || value.length > 512 || value.includes("\\\\") ||
      value.startsWith("/") || value.includes("://") || /[?#%]/.test(value)) return false;
  const parts = value.split("/");
  return parts.length >= 3 && parts.length <= 8 && parts[0] === ownerId && parts[1] === jobId &&
    parts.every(part => part && part !== "." && part !== ".." && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(part));
}

function canTransition(current, next) {
  if (current === next) return true;
  if (TERMINAL.has(current)) return false;
  if (next === "failed") return true;
  if (next === "planning") return current === "queued";
  if (next === "ready") return current !== "queued";
  if (next === "rendering") return ["planning", "rendering", "generating_audio", "generating_visuals", "quality_check"].includes(current);
  if (next === "generating_audio" || next === "generating_visuals") return ["planning", "rendering", "generating_audio", "generating_visuals"].includes(current);
  return false;
}

export function guardRendererCallback(jobInput, bodyInput) {
  const job = plainDataObject(jobInput, "job");
  const body = plainDataObject(bodyInput, "callback");
  if (typeof job.id !== "string" || !UUID.test(job.id) ||
      typeof job.user_id !== "string" || !UUID.test(job.user_id) ||
      !ACTIVE_PROVIDERS.has(job.provider) ||
      !["queued", ...STATUSES].includes(job.status)) throw new TypeError("Invalid or inactive job");
  if (body.job_id !== job.id || typeof body.status !== "string" || !STATUSES.has(body.status)) {
    throw new TypeError("Callback job or status is invalid");
  }
  const status = body.status === "quality_check" ? "rendering" : body.status;
  if (!canTransition(job.status, status)) throw new TypeError("Invalid callback status transition");

  const update = Object.create(null);
  update.status = status;
  for (const key of ["video_path", "audio_path"]) {
    if (body[key] !== undefined) {
      if (!safePath(body[key], job.user_id, job.id)) throw new TypeError("Invalid callback object path");
      if (key === "video_path" && body[key] !== `${job.user_id}/${job.id}/storyboard-preview.mp4`) {
        throw new TypeError("Invalid callback video path");
      }
      update[key] = body[key];
    }
  }
  if (status === "ready" && update.video_path === undefined) throw new TypeError("Ready callback requires video_path");
  if (body.provider_job_id !== undefined) {
    if (typeof body.provider_job_id !== "string" || !body.provider_job_id.trim() || body.provider_job_id.length > 200) {
      throw new TypeError("Invalid provider job ID");
    }
    update.provider_job_id = body.provider_job_id;
  }
  if (body.error_message !== undefined) {
    if (typeof body.error_message !== "string" || body.error_message.length > 1000) throw new TypeError("Invalid callback error");
    update.error_message = body.error_message;
  }
  if (body.render_mode !== undefined) {
    if (typeof body.render_mode !== "string" || body.render_mode.length > 60) throw new TypeError("Invalid render mode");
    update.render_mode = body.render_mode;
  }
  if (body.quality_report !== undefined) {
    const report = plainDataObject(body.quality_report, "quality report");
    const safe = Object.create(null);
    for (const key of ["width", "height", "fps", "duration", "video_codec", "audio_codec", "audio", "visuals", "qa"]) {
      const value = report[key];
      if (typeof value === "string" && value.length <= 120) safe[key] = value;
      else if (typeof value === "number" && Number.isFinite(value)) safe[key] = value;
      else if (typeof value === "boolean") safe[key] = value;
    }
    update.quality_report = Object.freeze(safe);
  }
  // Worker-supplied preview_url is deliberately omitted; the server signs it.
  return Object.freeze(update);
}
