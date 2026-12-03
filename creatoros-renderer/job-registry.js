'use strict';

function createJobRegistry({ maxEntries = 5000, terminalTtlMs = 6 * 60 * 60 * 1000, now = Date.now } = {}) {
  if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new TypeError('maxEntries must be a positive integer');
  if (!Number.isFinite(terminalTtlMs) || terminalTtlMs < 1) throw new TypeError('terminalTtlMs must be positive');
  const entries = new Map();

  function isTerminal(entry) {
    return entry.status === 'completed' || entry.status === 'failed';
  }

  function pruneExpired() {
    const time = now();
    for (const [id, entry] of entries) {
      if (isTerminal(entry) && time - entry.updatedAt >= terminalTtlMs) entries.delete(id);
    }
  }

  function pruneOldestTerminal() {
    let oldestId = null;
    let oldestTime = Infinity;
    for (const [id, entry] of entries) {
      if (isTerminal(entry) && entry.updatedAt < oldestTime) {
        oldestId = id;
        oldestTime = entry.updatedAt;
      }
    }
    if (oldestId === null) return false;
    entries.delete(oldestId);
    return true;
  }

  return {
    reserve(jobId, userId) {
      pruneExpired();
      const existing = entries.get(jobId);
      if (existing) {
        const reason = existing.userId !== userId
          ? 'identity_conflict'
          : existing.status === 'running' ? 'already_running' : 'already_processed';
        return { accepted: false, reason, entry: { ...existing } };
      }
      while (entries.size >= maxEntries && pruneOldestTerminal()) {}
      if (entries.size >= maxEntries) return { accepted: false, reason: 'capacity' };
      const entry = { jobId, userId, status: 'running', createdAt: now(), updatedAt: now() };
      entries.set(jobId, entry);
      return { accepted: true, entry: { ...entry } };
    },
    finish(jobId, status) {
      if (status !== 'completed' && status !== 'failed') throw new TypeError('status must be completed or failed');
      const entry = entries.get(jobId);
      if (!entry) return false;
      if (isTerminal(entry)) return false;
      entry.status = status;
      entry.updatedAt = now();
      return true;
    },
    get(jobId) {
      pruneExpired();
      const entry = entries.get(jobId);
      return entry ? { ...entry } : null;
    },
    get size() {
      pruneExpired();
      return entries.size;
    },
    get runningCount() {
      let count = 0;
      for (const entry of entries.values()) if (entry.status === 'running') count++;
      return count;
    }
  };
}

module.exports = { createJobRegistry };
