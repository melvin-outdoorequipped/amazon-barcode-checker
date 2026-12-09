// Inspection modal: per-SKU results for one audit batch. Rows are appended
// incrementally so large, live-updating batches stay smooth.
import { byId, el } from "../utils/helpers.js";
import { BARCODE_TYPE, BATCH_STATUS, RESULT_STATUS_SUCCESS } from "../config/constants.js";
import { getBatch, subscribeHistory } from "../modules/auditHistory.js";
import { summarizeResults } from "../modules/statistics.js";
import { formatNumber, statusTagClass } from "../utils/formatters.js";
import { openDialog, wireDialog } from "./dialogs.js";

const dom = {};
let currentBatchId = null;
let renderedBatchId = null;
let renderedCount = 0;

/**
 * @param {object} handlers
 * @param {(id: string) => void} handlers.onExport
 * @param {() => void} handlers.onStop
 */
export function initInspectionModal({ onExport, onStop }) {
  Object.assign(dom, {
    dialog: byId("viewModal"),
    title: byId("modalTitle"),
    subtitle: byId("modalSubtitle"),
    status: byId("modalStatus"),
    stats: byId("modalStats"),
    table: byId("modalTable"),
    body: byId("modalTableBody"),
    empty: byId("modalEmpty"),
    stop: byId("modalStopBtn"),
    export: byId("modalExportBtn"),
    close: byId("modalCloseBtn"),
  });

  wireDialog(dom.dialog);
  dom.close.addEventListener("click", () => dom.dialog.close());
  dom.dialog.addEventListener("close", () => {
    currentBatchId = null;
  });
  dom.export.addEventListener("click", () => currentBatchId && onExport(currentBatchId));
  dom.stop.addEventListener("click", onStop);

  subscribeHistory(() => {
    if (currentBatchId) render();
  });
}

export function openInspection(batchId) {
  if (!getBatch(batchId)) return;
  currentBatchId = batchId;
  render();
  openDialog(dom.dialog);
}

function render() {
  const batch = getBatch(currentBatchId);
  if (!batch) {
    dom.dialog.close();
    return;
  }

  dom.title.textContent = batch.importName;
  dom.subtitle.textContent = batch.batchId;
  dom.status.className = `tag ${statusTagClass(batch.status)}`;
  dom.status.textContent = batch.status;
  dom.stop.hidden = batch.status !== BATCH_STATUS.running;

  renderStats(batch);
  renderRows(batch.results);
}

function statItem(label, value, tone) {
  return el("div", { className: tone ? `stat-${tone}` : "" }, [`${label}: `, el("strong", { text: value })]);
}

function renderStats(batch) {
  const { manufacturer, amazon, unknown, errors } = summarizeResults(batch.results);
  dom.stats.replaceChildren(
    statItem("Progress", `${formatNumber(batch.results.length)} / ${formatNumber(batch.totalItems)}`),
    statItem("Manufacturer", formatNumber(manufacturer), "success"),
    statItem("Amazon", formatNumber(amazon), "primary"),
    statItem("Unknown", formatNumber(unknown)),
    statItem("Errors", formatNumber(errors), "danger"),
  );
}

function barcodeBadge(type) {
  const variant = { [BARCODE_TYPE.manufacturer]: "manufacturer", [BARCODE_TYPE.amazon]: "amazon" }[type] || "unknown";
  return el("span", { className: `badge badge-${variant}`, text: type || BARCODE_TYPE.unknown });
}

function buildResultRow(result) {
  const text = (value) => String(value ?? "");
  const succeeded = result.status === RESULT_STATUS_SUCCESS;
  return el("tr", {}, [
    el("td", { className: "mono" }, el("strong", { text: text(result.sku) })),
    el("td", { className: "mono", text: text(result.asin) }),
    el("td", {}, barcodeBadge(result.barcode_type)),
    el("td", { text: text(result.ui_state) }),
    el("td", { className: "mono", text: text(result.raw_value) }),
    el("td", { text: text(result.reason) }),
    el("td", {}, el("span", {
      className: succeeded ? "result-status-ok" : "result-status-bad",
      text: text(result.status),
    })),
    el("td", { className: "result-error", text: text(result.error) }),
  ]);
}

function renderRows(results) {
  // Start over for a different batch, or if the list somehow shrank
  if (renderedBatchId !== currentBatchId || results.length < renderedCount) {
    dom.body.replaceChildren();
    renderedCount = 0;
    renderedBatchId = currentBatchId;
  }
  if (results.length > renderedCount) {
    const fragment = document.createDocumentFragment();
    for (let index = renderedCount; index < results.length; index += 1) {
      fragment.append(buildResultRow(results[index]));
    }
    dom.body.append(fragment);
    renderedCount = results.length;
  }

  const isEmpty = results.length === 0;
  dom.table.hidden = isEmpty;
  dom.empty.hidden = !isEmpty;
}
