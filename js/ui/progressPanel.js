// Live audit progress. Everything shown is derived from real result counts.
import { byId } from "../utils/helpers.js";
import { getProgress } from "../modules/statistics.js";
import { BATCH_STATUS } from "../config/constants.js";
import { formatDuration, formatNumber, statusTagClass } from "../utils/formatters.js";

const IDLE_META = "Start an audit to see live progress here.";
let liveTimer = null;
let latestBatch = null;
let latestBatchState = null;

function elapsedText(batch) {
  if (!batch?.startedAt) return "";
  const end = batch.status === BATCH_STATUS.running ? Date.now() : (batch.finishedAt ?? Date.now());
  return formatDuration(end - batch.startedAt);
}

function updateLiveTimer(batch) {
  const shouldTick = batch && batch.status === BATCH_STATUS.running && batch.startedAt;
  if (shouldTick && !liveTimer) {
    liveTimer = setInterval(() => {
      if (latestBatch && latestBatchState) renderProgressPanel(latestBatch, latestBatchState);
    }, 1000);
  } else if (!shouldTick && liveTimer) {
    clearInterval(liveTimer);
    liveTimer = null;
  }
}

function statusLabel(batch, batchState) {
  const isActive = batchState.activeBatchId === batch.batchId;
  if (isActive && batchState.stopping) return "Stopping";
  if (isActive && batchState.paused) return "Paused";
  return batch.status;
}

function setStatus(label) {
  const tag = byId("progressStatus");
  tag.textContent = label;
  tag.className = `tag ${statusTagClass(label)}`;
}

function setProgress(percent, isComplete) {
  const fill = byId("progressFill");
  fill.style.width = `${percent}%`;
  fill.classList.toggle("is-complete", isComplete);
  byId("progressBar").setAttribute("aria-valuenow", String(percent));
  byId("progressPct").textContent = `${percent}%`;
}

function setNote(message) {
  const note = byId("progressNote");
  note.hidden = !message;
  note.textContent = message || "";
}

/** @param {object|null} batch the batch to show, or null for the idle state */
export function renderProgressPanel(batch, batchState) {
  latestBatch = batch;
  latestBatchState = batchState;
  updateLiveTimer(batch);

  if (!batch) {
    setStatus("Idle");
    byId("progressName").textContent = "No audit running";
    byId("progressMeta").textContent = IDLE_META;
    setProgress(0, false);
    for (const id of ["progressDone", "progressRemaining", "progressTotal"]) byId(id).textContent = "—";
    setNote("");
    return;
  }

  const { done, total, remaining, percent } = getProgress(batch);
  const elapsed = elapsedText(batch);
  setStatus(statusLabel(batch, batchState));
  byId("progressName").textContent = batch.importName;
  byId("progressMeta").textContent = elapsed
    ? `${batch.batchId} · started ${batch.dateImported} · ${elapsed}`
    : `${batch.batchId} · started ${batch.dateImported}`;
  setProgress(percent, batch.status === BATCH_STATUS.completed);
  byId("progressDone").textContent = formatNumber(done);
  byId("progressRemaining").textContent = formatNumber(remaining);
  byId("progressTotal").textContent = formatNumber(total);

  const isActive = batchState.activeBatchId === batch.batchId;
  setNote(
    isActive && batchState.lostContact
      ? "Lost contact with the extension. Progress will continue here if it reconnects."
      : "",
  );
}
