// Application entry point: wires modules together. Business logic lives in js/modules,
// rendering in js/ui, and extension messaging in js/services.
import { getBatch, getBatches, removeBatch, removeBatches, subscribeHistory } from "./modules/auditHistory.js";
import { getBatchState, resumeInterruptedAudit, stopAudit, subscribeBatchState } from "./modules/batchManager.js";
import { exportBatchToXlsx } from "./modules/exportService.js";
import { computeDashboardStats } from "./modules/statistics.js";
import { fillFromBatch, initAuditForm } from "./ui/auditForm.js";
import { initAuditTable } from "./ui/auditTable.js";
import { initConnectionStatus } from "./ui/connectionStatus.js";
import { renderDashboard } from "./ui/dashboard.js";
import { confirmDialog } from "./ui/dialogs.js";
import { initInspectionModal, openInspection } from "./ui/inspectionModal.js";
import { notifyError, notifyInfo, notifySuccess } from "./ui/notifications.js";
import { renderProgressPanel } from "./ui/progressPanel.js";
import { formatNumber, pluralize } from "./utils/formatters.js";

function refreshDashboard() {
  renderDashboard(computeDashboardStats(getBatches()));
}

function refreshProgress() {
  const state = getBatchState();
  renderProgressPanel(state.focusBatchId ? getBatch(state.focusBatchId) ?? null : null, state);
}

async function requestStop() {
  const confirmed = await confirmDialog({
    title: "Stop this audit?",
    message: "Results collected so far are kept. You can re-run the batch later.",
    confirmLabel: "Stop audit",
    tone: "danger",
  });
  if (!confirmed) return;
  try {
    await stopAudit();
    notifyInfo("Stopping the audit. Results collected so far are kept.");
  } catch (error) {
    notifyError(error.message, "Could not stop the audit");
  }
}

function exportBatch(batchId) {
  const result = exportBatchToXlsx(getBatch(batchId));
  if (result.ok) notifySuccess(result.filename, "Export downloaded");
  else notifyError(result.error);
}

async function deleteBatch(batchId) {
  const batch = getBatch(batchId);
  if (!batch) return;
  const resultCount = batch.results.length;
  const confirmed = await confirmDialog({
    title: "Delete this audit?",
    message: `"${batch.importName}" and its ${formatNumber(resultCount)} ${pluralize(resultCount, "result")} will be removed from this browser's history.`,
    confirmLabel: "Delete",
    tone: "danger",
  });
  if (!confirmed) return;
  removeBatch(batchId);
  notifySuccess("Audit removed from history.");
}

async function bulkDeleteBatches(batchIds) {
  const deletable = batchIds
    .map((id) => getBatch(id))
    .filter((batch) => batch && batch.status !== "Running");
  if (!deletable.length) return;

  const totalResults = deletable.reduce((sum, b) => sum + b.results.length, 0);
  const confirmed = await confirmDialog({
    title: `Delete ${formatNumber(deletable.length)} ${pluralize(deletable.length, "audit")}?`,
    message: `${formatNumber(deletable.length)} ${pluralize(deletable.length, "audit")} and ${formatNumber(totalResults)} ${pluralize(totalResults, "result")} will be removed from this browser's history.`,
    confirmLabel: `Delete ${formatNumber(deletable.length)}`,
    tone: "danger",
  });
  if (!confirmed) return;

  removeBatches(deletable.map((b) => b.batchId));
  notifySuccess(`${formatNumber(deletable.length)} ${pluralize(deletable.length, "audit")} removed from history.`);
}

function rerunBatch(batchId) {
  const batch = getBatch(batchId);
  if (batch) fillFromBatch(batch);
}

function init() {
  initAuditForm({ onStopRequested: requestStop });
  initAuditTable({
    onInspect: openInspection,
    onExport: exportBatch,
    onRerun: rerunBatch,
    onDelete: deleteBatch,
    onBulkDelete: bulkDeleteBatches,
    onStop: requestStop,
  });
  initInspectionModal({ onExport: exportBatch, onStop: requestStop });

  subscribeHistory(refreshDashboard);
  subscribeHistory(refreshProgress);
  subscribeBatchState(refreshProgress);
  refreshDashboard();
  refreshProgress();

  // Once the extension is reachable, re-attach to an audit that was running before a reload
  initConnectionStatus({ onConnected: resumeInterruptedAudit });
}

init();
