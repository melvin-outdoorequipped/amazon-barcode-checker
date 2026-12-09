// Live audit progress. Everything shown is derived from real result counts.
import { byId } from "../utils/helpers.js";
import { getProgress } from "../modules/statistics.js";
import { BATCH_STATUS } from "../config/constants.js";
import { formatNumber, statusTagClass } from "../utils/formatters.js";

const IDLE_META = "Start an audit to see live progress here.";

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
  setStatus(statusLabel(batch, batchState));
  byId("progressName").textContent = batch.importName;
  byId("progressMeta").textContent = `${batch.batchId} · started ${batch.dateImported}`;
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
