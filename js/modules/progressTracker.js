// Polls the extension for progress while an audit is active.
import { MAX_POLL_FAILURES, POLL_INTERVAL_MS } from "../config/constants.js";
import { getProgress } from "../services/extensionService.js";

let timer = null;
let generation = 0;

/**
 * @param {object} handlers
 * @param {(state: object) => void} handlers.onProgress called with each successful response
 * @param {() => void} [handlers.onConnectionLost] called once after repeated failures
 */
export function startPolling({ onProgress, onConnectionLost }) {
  stopPolling();
  const currentGeneration = ++generation;
  let inFlight = false;
  let failures = 0;
  let lostReported = false;

  async function tick() {
    // Never overlap requests, even when the extension answers slower than the interval
    if (inFlight) return;
    inFlight = true;
    try {
      const state = await getProgress();
      if (currentGeneration !== generation) return;
      failures = 0;
      lostReported = false;
      if (state?.ok) onProgress(state);
    } catch {
      if (currentGeneration !== generation) return;
      failures += 1;
      if (failures >= MAX_POLL_FAILURES && !lostReported) {
        lostReported = true;
        onConnectionLost?.();
      }
    } finally {
      inFlight = false;
    }
  }

  timer = setInterval(tick, POLL_INTERVAL_MS);
  tick();
}

export function stopPolling() {
  generation += 1;
  clearInterval(timer);
  timer = null;
}
