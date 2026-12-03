'use strict';

function createJobDrainController() {
  let draining = false;
  const active = new Set();

  function track(promise) {
    if (draining) return false;
    const task = Promise.resolve(promise);
    active.add(task);
    const release = () => active.delete(task);
    task.then(release, release);
    return true;
  }

  async function drain({ timeoutMs = 25000 } = {}) {
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1) {
      throw new TypeError('timeoutMs must be a positive finite number');
    }
    draining = true;
    if (active.size === 0) return { drained: true, activeCount: 0 };

    let timer;
    const pending = Promise.allSettled([...active]).then(() => ({
      drained: true,
      activeCount: 0
    }));
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => resolve({
        drained: false,
        activeCount: active.size
      }), timeoutMs);
    });

    const result = await Promise.race([pending, timeout]);
    clearTimeout(timer);
    return result;
  }

  return {
    track,
    drain,
    get isDraining() { return draining; },
    get activeCount() { return active.size; }
  };
}

module.exports = { createJobDrainController };
