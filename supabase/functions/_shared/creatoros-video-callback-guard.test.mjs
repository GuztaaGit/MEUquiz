import test from "node:test";
import assert from "node:assert/strict";
import { guardRendererCallback } from "./creatoros-video-callback-guard.mjs";

const owner = "11111111-1111-4111-8111-111111111111";
const jobId = "22222222-2222-4222-8222-222222222222";
const job = { id: jobId, user_id: owner, provider: "local-pc", status: "rendering" };
const videoPath = `${owner}/${jobId}/storyboard-preview.mp4`;

test("callback guard accepts a safe ready callback and excludes worker preview URL", () => {
  const result = guardRendererCallback(job, { job_id: jobId, status: "ready", video_path: videoPath, preview_url: "https://evil.invalid/x" });
  assert.equal(result.status, "ready");
  assert.equal(result.video_path, videoPath);
  assert.equal("preview_url" in result, false);
});

test("ready requires the canonical video and audio stays within owner/job prefix", () => {
  assert.throws(() => guardRendererCallback(job, { job_id: jobId, status: "ready" }), /requires video_path/);
  assert.throws(() => guardRendererCallback(job, { job_id: jobId, status: "rendering", audio_path: `${owner}/other/audio.wav` }), /object path/);
});

test("rejects cross-job, path traversal, terminal regression and accessors", () => {
  assert.throws(() => guardRendererCallback(job, { job_id: owner, status: "ready", video_path: videoPath }), /job or status/);
  assert.throws(() => guardRendererCallback(job, { job_id: jobId, status: "ready", video_path: `${owner}/${jobId}/..\\escape.mp4` }), /object path/);
  assert.throws(() => guardRendererCallback({ ...job, status: "ready" }, { job_id: jobId, status: "rendering" }), /transition/);
  let reads = 0;
  const payload = { job_id: jobId, status: "rendering" };
  Object.defineProperty(payload, "audio_path", { enumerable: true, get() { reads++; return `${owner}/${jobId}/audio.wav`; } });
  assert.throws(() => guardRendererCallback(job, payload), /Accessor/);
  assert.equal(reads, 0);
});

test("normalizes quality check and keeps only bounded QA values", () => {
  const result = guardRendererCallback(job, { job_id: jobId, status: "quality_check", render_mode: "ffmpeg", quality_report: { width: 1080, qa: "passed", attacker: "ignored" } });
  assert.equal(result.status, "rendering");
  assert.deepEqual(Object.keys(result.quality_report), ["width", "qa"]);
});
