// Audit lifecycle: start, pause/resume, stop, and applying progress from the extension.
import * as extension from "../services/extensionService.js";
import { addBatch, createBatchRecord, getBatch, getBatches, updateBatch } from "./auditHistory.js";
import { startPolling, stopPolling } from "./progressTracker.js";
import { BATCH_STATUS } from "../config/constants.js";
import { createEmitter } from "../utils/helpers.js";
import { formatTimestamp, generateBatchId } from "../utils/formatters.js";

const emitter = createEmitter();
export const subscribeBatchState = emitter.subscribe;

const state = {
  activeBatchId: null, // batch currently being tracked
  focusBatchId: null, // most recent batch of this session (stays set after it finishes)
  paused: false,
  starting: false,
  stopping: false,
  lostContact: false,
};

export const getBatchState = () => ({ ...state });
const publish = () => emitter.emit(getBatchState());

function beginTracking(batchId) {
  Object.assign(state, {
    activeBatchId: batchId,
    focusBatchId: batchId,
    paused: false,
    stopping: false,
    lostContact: false,
  });
  publish();
  startPolling({
    onProgress: handleProgress,
    onConnectionLost: () => {
      state.lostContact = true;
      publish();
    },
  });
}

function finishTracking() {
  stopPolling();
  Object.assign(state, { activeBatchId: null, paused: false, stopping: false, lostContact: false });
  publish();
}

function handleProgress(progress) {
  const batch = getBatch(state.activeBatchId);
  if (!batch) {
    finishTracking();
    return;
  }

  const patch = {};
  const incoming = Array.isArray(progress.results) ? progress.results : null;
  // Results are append-only; ignore shorter lists (e.g. an extension that restarted)
  if (incoming && incoming.length > batch.results.length) patch.results = incoming;
  if (!progress.running) {
    const resultCount = (patch.results || batch.results).length;
    patch.status = resultCount < batch.totalItems ? BATCH_STATUS.stopped : BATCH_STATUS.completed;
    patch.finishedAt = Date.now();
  }
  if (Object.keys(patch).length) {
    updateBatch(batch.batchId, { ...patch, dateUpdated: formatTimestamp() });
  }

  const stateChanged =
    state.lostContact || (typeof progress.paused === "boolean" && progress.paused !== state.paused);
  if (typeof progress.paused === "boolean") state.paused = progress.paused;
  state.lostContact = false;

  if (!progress.running) finishTracking();
  else if (stateChanged) publish();
}

/**
- Starts an audit. The batch is only recorded once the extension accepts it.
- @returns {Promise<object>} the created batch
 */
export async function startAudit({ importName, skus, delaySec, workers }) {
  if (state.activeBatchId || state.starting) {
    throw new Error("An audit is already running. Wait for it to finish or stop it first.");
  }
  state.starting = true;
  publish();
  try {
    const batchId = generateBatchId();
    await extension.startBatch({ skus, delaySec, workers });
    const batch = createBatchRecord({
      batchId,
      importName: importName || `SKU Audit ${batchId}`,
      skus,
      delaySec,
      workers,
    });
    addBatch(batch);
    beginTracking(batch.batchId);
    return batch;
  } finally {
    state.starting = false;
    publish();
  }
}

/** @returns {Promise<boolean>} the new paused state */
export async function togglePause() {
  const response = await extension.togglePause();
  state.paused = Boolean(response.paused);
  publish();
  return state.paused;
}

/** Asks the extension to stop; the final status is applied by the next progress poll. */
export async function stopAudit() {
  state.stopping = true;
  publish();
  try {
    await extension.stopBatch();
  } catch (error) {
    state.stopping = false;
    publish();
    throw error;
  }
}

/**
- After a page reload a batch can still be marked "Running" in storage while
- the extension keeps working. Re-attach to it so progress and status stay accurate.
- @returns {boolean} whether tracking was resumed
 */
export function resumeInterruptedAudit() {
  if (state.activeBatchId) return false;
  const [newest, ...older] = getBatches().filter((batch) => batch.status === BATCH_STATUS.running);
  if (!newest) return false;
  // Only one audit can run at a time, so any older "Running" batch is a leftover
  for (const leftover of older) {
    updateBatch(leftover.batchId, {
      status: BATCH_STATUS.stopped,
      finishedAt: leftover.finishedAt ?? Date.now(),
    });
  }
  beginTracking(newest.batchId);
  return true;
}
