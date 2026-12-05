/** Reserve a task row before counting it, so concurrent requests cannot all
 * pass a check that excludes their own reservation.
 */
export async function reserveRateLimitSlot({ insertTask, countRecent, rejectTask, limit = 3 }) {
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError("Invalid rate limit");
  const task = await insertTask();
  if (!task || typeof task.id !== "string" || !task.id) throw new Error("Task reservation failed");

  let count;
  try {
    count = await countRecent();
  } catch (error) {
    await rejectTask(task.id, "rate_limit_check_failed");
    throw error;
  }

  if (!Number.isInteger(count) || count < 1) {
    await rejectTask(task.id, "rate_limit_check_failed");
    throw new Error("Rate limit count unavailable");
  }

  if (count > limit) {
    await rejectTask(task.id, "rate_limited");
    return { allowed: false, taskId: task.id };
  }

  return { allowed: true, taskId: task.id };
}
