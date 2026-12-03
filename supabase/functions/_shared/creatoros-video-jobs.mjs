const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CALLBACK_STATUSES = new Set([
  "planning",
  "rendering",
  "quality_check",
  "ready",
  "failed",
  "generating_audio",
  "generating_visuals"
]);

/** @param {unknown} value */
export function isUuid(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/** @param {unknown} value */
export function normalizeIdeaId(value) {
  if (value === undefined || value === null || value === "") return null;
  const id = String(value).trim();
  if (!isUuid(id)) throw new TypeError("idea_id must be a valid UUID");
  return id;
}

/** @param {unknown} value */
export function normalizeCallbackStatus(value) {
  if (typeof value !== "string" || !CALLBACK_STATUSES.has(value)) return null;
  // quality_check is a renderer-only phase; the database status constraint
  // represents it as rendering, so callbacks never violate that constraint.
  return value === "quality_check" ? "rendering" : value;
}

/** @param {string} status */
export function taskStatusForJob(status) {
  if (status === "queued") return "queued";
  if (status === "failed") return "failed";
  if (status === "ready") return "completed";
  return "running";
}

/**
 * @param {{
 *  ownerId: string,
 *  ideaId: string | null,
 *  jobId: string,
 *  prompt: string,
 *  workflow: string,
 *  durationSeconds: number,
 *  platformTargets: string[]
 * }} input
 */
export function buildVideoTaskRecord(input) {
  return {
    owner_id: input.ownerId,
    idea_id: input.ideaId,
    agent: "video-producer",
    task_type: "video_render",
    status: "queued",
    prompt: input.prompt,
    output: {
      video_job_id: input.jobId,
      workflow: input.workflow,
      duration_seconds: input.durationSeconds,
      platform_targets: [...input.platformTargets]
    }
  };
}

/** @param {unknown} existing @param {Record<string, unknown>} callbackBody */
export function mergeRendererCallbackOutput(existing, callbackBody) {
  const output = existing && typeof existing === "object" && !Array.isArray(existing)
    ? { ...existing }
    : {};
  if (typeof callbackBody.render_mode === "string" && callbackBody.render_mode.length <= 60) {
    output.render_mode = callbackBody.render_mode;
  }
  if (typeof callbackBody.video_path === "string" && callbackBody.video_path.length <= 1000) {
    output.video_path = callbackBody.video_path;
  }
  if (typeof callbackBody.preview_url === "string" && callbackBody.preview_url.length <= 3000) {
    output.preview_url = callbackBody.preview_url;
  }
  const report = callbackBody.quality_report;
  if (report && typeof report === "object" && !Array.isArray(report)) {
    const safe = {};
    for (const key of ["width", "height", "fps", "duration", "video_codec", "audio_codec", "audio", "visuals", "qa"]) {
      const value = report[key];
      if (typeof value === "string" && value.length <= 120) safe[key] = value;
      else if (typeof value === "number" && Number.isFinite(value)) safe[key] = value;
      else if (typeof value === "boolean") safe[key] = value;
    }
    output.quality_report = safe;
  }
  return output;
}

/**
 * Pick only callback metadata fields that fit the database/API contract.
 * Renderer callbacks are authenticated, but their payload is still treated
 * as untrusted and bounded before persistence.
 */
export function normalizeRendererCallbackFields(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  const limits = {
    video_path: 1000,
    audio_path: 1000,
    preview_url: 3000,
    provider_job_id: 200,
    error_message: 1000
  };
  const safe = {};
  // Reject C0 controls and DEL (including NUL, CR/LF and terminal escapes)
  // rather than persisting strings that can corrupt logs or downstream parsers.
  const controls = /[\u0000-\u001f\u007f]/;
  for (const [key, maxLength] of Object.entries(limits)) {
    const value = body[key];
    if (typeof value === "string" && value.length <= maxLength && !controls.test(value)) {
      safe[key] = value;
    }
  }
  return safe;
}
