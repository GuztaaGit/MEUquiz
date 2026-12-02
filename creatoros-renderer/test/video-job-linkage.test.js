const test = require("node:test");
const assert = require("node:assert/strict");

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
