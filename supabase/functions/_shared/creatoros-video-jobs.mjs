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
