// Owns the list of audit batches: in-memory state, persistence and change notification.
import { createEmitter } from "../utils/helpers.js";
import { loadBatches, saveBatches } from "./storage.js";
import { BATCH_STATUS } from "../config/constants.js";
import { formatTimestamp } from "../utils/formatters.js";

const emitter = createEmitter();
export const subscribeHistory = emitter.subscribe;

function normalizeBatch(batch) {
  const skus = Array.isArray(batch.skus) ? batch.skus : [];
  return {
    ...batch,
    skus,
    results: Array.isArray(batch.results) ? batch.results : [],
    totalItems: batch.totalItems || skus.length,
    startedAt: batch.startedAt ?? null,
    finishedAt: batch.finishedAt ?? null,
  };
}

let batches = loadBatches().map(normalizeBatch);

export const getBatches = () => batches;
export const getBatch = (batchId) => batches.find((batch) => batch.batchId === batchId);

function commit() {
  saveBatches(batches);
  emitter.emit(batches);
}

export function createBatchRecord({ batchId, importName, skus, delaySec, workers }) {
  const now = formatTimestamp();
  return {
    batchId,
    importName,
    dateImported: now,
    dateUpdated: now,
    startedAt: Date.now(),
    finishedAt: null,
    skus,
    results: [],
    totalItems: skus.length,
    status: BATCH_STATUS.running,
    delaySec,
    workers,
  };
}

export function addBatch(batch) {
  batches = [batch, ...batches];
  commit();
}

export function removeBatch(batchId) {
  batches = batches.filter((batch) => batch.batchId !== batchId);
  commit();
}

export function removeBatches(batchIds) {
  const toRemove = new Set(batchIds);
  batches = batches.filter((batch) => !toRemove.has(batch.batchId));
  commit();
}

/** @returns {boolean} false when the batch no longer exists */
export function updateBatch(batchId, patch) {
  const batch = getBatch(batchId);
  if (!batch) return false;
  Object.assign(batch, patch);
  commit();
  return true;
}
