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

  console.log("CreatorOS rate-limit reservation tests: OK");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
