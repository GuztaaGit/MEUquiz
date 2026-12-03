const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("normalizes an optional idea id and rejects malformed or non-UUID values", async () => {
  const contract = await import("../../supabase/functions/_shared/creatoros-video-jobs.mjs");
  assert.equal(contract.normalizeIdeaId(undefined), null);
  assert.equal(contract.normalizeIdeaId(""), null);
  assert.equal(contract.normalizeIdeaId("550e8400-e29b-41d4-a716-446655440000"), "550e8400-e29b-41d4-a716-446655440000");
  assert.throws(() => contract.normalizeIdeaId("not-a-uuid"), /valid UUID/);
});

test("maps the renderer quality-check phase to a database-supported job status", async () => {
  const contract = await import("../../supabase/functions/_shared/creatoros-video-jobs.mjs");
  assert.equal(contract.normalizeCallbackStatus("quality_check"), "rendering");
  assert.equal(contract.normalizeCallbackStatus("ready"), "ready");
  assert.equal(contract.normalizeCallbackStatus("failed"), "failed");
  assert.equal(contract.normalizeCallbackStatus("unknown"), null);
});

test("maps video lifecycle callbacks to the allowed creatoros_tasks statuses", async () => {
  const contract = await import("../../supabase/functions/_shared/creatoros-video-jobs.mjs");
  assert.equal(contract.taskStatusForJob("queued"), "queued");
  assert.equal(contract.taskStatusForJob("planning"), "running");
  assert.equal(contract.taskStatusForJob("quality_check"), "running");
  assert.equal(contract.taskStatusForJob("ready"), "completed");
  assert.equal(contract.taskStatusForJob("failed"), "failed");
});

test("persists the video job to the owning idea through creatoros_tasks without a schema migration", async () => {
  const contract = await import("../../supabase/functions/_shared/creatoros-video-jobs.mjs");
  const record = contract.buildVideoTaskRecord({
    ownerId: "owner-uuid",
    ideaId: "idea-uuid",
    jobId: "job-uuid",
    prompt: "Make a vertical storyboard",
    workflow: "standard",
    durationSeconds: 45,
    platformTargets: ["instagram", "tiktok"]
  });
  assert.equal(record.owner_id, "owner-uuid");
  assert.equal(record.idea_id, "idea-uuid");
  assert.equal(record.agent, "video-producer");
  assert.equal(record.task_type, "video_render");
  assert.equal(record.status, "queued");
  assert.equal(record.output.video_job_id, "job-uuid");
  assert.deepEqual(record.output.platform_targets, ["instagram", "tiktok"]);
});

test("renderer callback merges bounded QA metadata into task history without losing prior output", async () => {
  const contract = await import("../../supabase/functions/_shared/creatoros-video-jobs.mjs");
  const output = contract.mergeRendererCallbackOutput(
    { video_job_id: "job-uuid", workflow: "standard", duration_seconds: 45 },
    {
      render_mode: "storyboard_only",
      video_path: "user/job/storyboard-preview.mp4",
      preview_url: "https://storage.example/signed-preview",
      quality_report: {
        width: 1080, height: 1920, fps: "30/1", duration: 45,
        video_codec: "h264", audio_codec: "aac", qa: "passed",
        ignored_field: "must not persist"
      }
    }
  );
  assert.equal(output.video_job_id, "job-uuid");
  assert.equal(output.workflow, "standard");
  assert.equal(output.render_mode, "storyboard_only");
  assert.equal(output.quality_report.width, 1080);
  assert.equal(output.quality_report.qa, "passed");
  assert.equal(Object.hasOwn(output.quality_report, "ignored_field"), false);
});

test("renderer callback does not copy oversized metadata into task history", async () => {
  const contract = await import("../../supabase/functions/_shared/creatoros-video-jobs.mjs");
  const output = contract.mergeRendererCallbackOutput({}, {
    render_mode: "x".repeat(100),
    video_path: "x".repeat(2000),
    quality_report: { visuals: "x".repeat(200) }
  });
  assert.equal(Object.hasOwn(output, "render_mode"), false);
  assert.equal(Object.hasOwn(output, "video_path"), false);
  assert.deepEqual(output.quality_report, {});
});

test("renderer dispatch status is persisted before network dispatch to prevent fast callback race", () => {
  const source = fs.readFileSync(path.join(__dirname, "../../supabase/functions/creatoros-video-jobs/index.ts"), "utf8");
  const stateStart = source.indexOf("const dispatchStartedAt");
  const planningStatus = source.indexOf('status: "planning"', stateStart);
  const dispatch = source.indexOf("const dispatch = await fetch(worker.replace", stateStart);
  assert.ok(stateStart >= 0 && planningStatus > stateStart && dispatch > planningStatus, "planning state must be written before renderer dispatch");
  assert.equal(source.slice(dispatch).includes('status: "planning",\n          provider: "external-renderer"'), false, "post-dispatch updates must not overwrite a callback's final state");
});

test("renderer callback fields are bounded and reject C0 controls and DEL", async () => {
  const { normalizeRendererCallbackFields } = await import("../../supabase/functions/_shared/creatoros-video-jobs.mjs");
  const safe = normalizeRendererCallbackFields({
    video_path: "owner/job/final.mp4",
    preview_url: "https://storage.example/signed",
    provider_job_id: "worker-123",
    error_message: "render failed",
    audio_path: "x".repeat(1001),
    preview_url_overflow: "ignored"
  });
  assert.equal(safe.video_path, "owner/job/final.mp4");
  assert.equal(safe.preview_url, "https://storage.example/signed");
  assert.equal(safe.provider_job_id, "worker-123");
  assert.equal(safe.error_message, "render failed");
  assert.equal(Object.hasOwn(safe, "audio_path"), false);
  assert.equal(Object.hasOwn(safe, "preview_url_overflow"), false);

  for (const key of ["video_path", "audio_path", "preview_url", "provider_job_id", "error_message"]) {
    for (const control of ["\u0000", "\u000a", "\u000d", "\u001b", "\u007f"]) {
      const invalid = normalizeRendererCallbackFields({ [key]: "prefix" + control + "suffix" });
      assert.equal(Object.hasOwn(invalid, key), false, key + " accepted control U+" + control.charCodeAt(0).toString(16));
    }
  }
  assert.deepEqual(normalizeRendererCallbackFields(null), {});
  assert.deepEqual(normalizeRendererCallbackFields([]), {});
});
