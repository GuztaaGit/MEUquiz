const assert = require("node:assert/strict");

(async () => {
  const { reserveRateLimitSlot } = await import("../supabase/functions/_shared/creatoros-rate-limit.mjs");
  const rows = [];
  const rejected = [];
  const events = [];
  const reserve = () => reserveRateLimitSlot({
    insertTask: async () => {
      const row = { id: String(rows.length + 1), status: "running", task_type: "research_and_script" };
      rows.push(row);
      events.push("insert:" + row.id);
      return row;
    },
    countRecent: async () => {
      events.push("count");
      return rows.filter((row) => row.task_type === "research_and_script").length;
    },
    rejectTask: async (id, reason) => {
      const row = rows.find((item) => item.id === id);
      row.status = "failed";
      row.task_type = reason === "rate_limited" ? "rate_limit_rejected" : "rate_limit_check_failed";
      row.reason = reason;
      rejected.push(id);
    },
    limit: 3
  });

  const outcomes = [];
  for (let i = 0; i < 5; i++) outcomes.push(await reserve());
  assert.equal(outcomes.filter((item) => item.allowed).length, 3);
  assert.equal(outcomes.filter((item) => !item.allowed).length, 2);
  assert.deepEqual(rejected, ["4", "5"]);
  assert.equal(rows[3].reason, "rate_limited");
  assert.ok(events.indexOf("insert:1") < events.indexOf("count"), "reservation must be inserted before counting");

  let rejectedOnError = false;
  await assert.rejects(() => reserveRateLimitSlot({
    insertTask: async () => ({ id: "error-task" }),
    countRecent: async () => { throw new Error("database unavailable"); },
    rejectTask: async (id, reason) => {
      rejectedOnError = id === "error-task" && reason === "rate_limit_check_failed";
    }
  }), /database unavailable/);
  assert.equal(rejectedOnError, true, "failed limit checks must fail closed and mark the reservation");

  await assert.rejects(() => reserveRateLimitSlot({
    insertTask: async () => ({ id: "null-count" }),
    countRecent: async () => null,
    rejectTask: async () => {}
  }), /count unavailable/);

  // Concurrent requests must fail closed when every reservation is visible in the
  // same count snapshot. This protects against allowing more than the configured
  // limit even when requests race; global atomic fairness requires a DB transaction.
  const concurrentRows = [];
  const concurrent = () => reserveRateLimitSlot({
    insertTask: async () => {
      const row = { id: "parallel-" + (concurrentRows.length + 1), task_type: "research_and_script" };
      concurrentRows.push(row);
      return row;
    },
    countRecent: async () => {
      await Promise.resolve();
      return concurrentRows.filter((row) => row.task_type === "research_and_script").length;
    },
    rejectTask: async (id, reason) => {
      const row = concurrentRows.find((item) => item.id === id);
      row.task_type = reason === "rate_limited" ? "rate_limit_rejected" : "rate_limit_check_failed";
    },
    limit: 3
  });
  const parallelOutcomes = await Promise.all(Array.from({ length: 8 }, concurrent));
  assert.ok(parallelOutcomes.filter((item) => item.allowed).length <= 3,
    "parallel reservations must never admit more than the configured limit");
  assert.ok(parallelOutcomes.every((item) => item.allowed || typeof item.taskId === "string"),
    "every rejected parallel request must retain a tracked reservation");

  // Reject impossible counts and invalid reservation IDs before admitting work.
  let zeroCountRejected = false;
  await assert.rejects(() => reserveRateLimitSlot({
    insertTask: async () => ({ id: "zero-count" }),
    countRecent: async () => 0,
    rejectTask: async (id, reason) => {
      zeroCountRejected = id === "zero-count" && reason === "rate_limit_check_failed";
    }
  }), /count unavailable/);
  assert.equal(zeroCountRejected, true, "a count below the current reservation must fail closed");

  let insertedForInvalidLimit = false;
  await assert.rejects(() => reserveRateLimitSlot({
    insertTask: async () => { insertedForInvalidLimit = true; return { id: "invalid-limit" }; },
    countRecent: async () => 1,
    rejectTask: async () => {},
    limit: 0
  }), /Invalid rate limit/);
  assert.equal(insertedForInvalidLimit, false, "invalid configuration must be rejected before creating a task");

  await assert.rejects(() => reserveRateLimitSlot({
    insertTask: async () => ({ id: "" }),
    countRecent: async () => 1,
    rejectTask: async () => {}
  }), /reservation failed/);
  console.log("CreatorOS rate-limit reservation tests: OK");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
