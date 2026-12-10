// Audit history table: search, status filter and row actions.
// Rows are cached and patched in place so a progress update never rebuilds the whole table
// (which would drop keyboard focus from buttons in the running row).
import { byId, el } from "../utils/helpers.js";
import { BATCH_STATUS } from "../config/constants.js";
import { getBatches, subscribeHistory } from "../modules/auditHistory.js";
import { getProgress } from "../modules/statistics.js";
import { formatDuration, formatNumber, statusTagClass } from "../utils/formatters.js";

const dom = {};
const rowCache = new Map(); // batchId -> { tr, refs, status }
let liveTimer = null;

/**
- @param {object} handlers each receives a batchId
- @param {(id: string) => void} handlers.onInspect
- @param {(id: string) => void} handlers.onExport
- @param {(id: string) => void} handlers.onRerun
- @param {(id: string) => void} handlers.onDelete
- @param {() => void} handlers.onStop
 */
export function initAuditTable(handlers) {
  Object.assign(dom, {
    body: byId("batchesBody"),
    table: byId("batchesTable"),
    search: byId("searchInput"),
    filter: byId("statusFilter"),
    empty: byId("emptyState"),
    emptyTitle: byId("emptyTitle"),
    emptyText: byId("emptyText"),
    clearFilters: byId("btnClearFilters"),
  });

  const actionHandlers = {
    inspect: handlers.onInspect,
    export: handlers.onExport,
    rerun: handlers.onRerun,
    delete: handlers.onDelete,
    stop: handlers.onStop,
  };

  // One delegated listener replaces per-button inline handlers
  dom.body.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const batchId = button.closest("tr")?.dataset.batchId;
    actionHandlers[button.dataset.action]?.(batchId);
  });

  dom.search.addEventListener("input", renderTable);
  dom.filter.addEventListener("change", renderTable);
  dom.clearFilters.addEventListener("click", () => {
    dom.search.value = "";
    dom.filter.value = "ALL";
    renderTable();
  });

  subscribeHistory(renderTable);
  renderTable();
}

function matchesFilters(batch, query, status) {
  if (status !== "ALL" && batch.status !== status) return false;
  if (!query) return true;
  return batch.importName.toLowerCase().includes(query) || batch.batchId.toLowerCase().includes(query);
}

function updateLiveTimer(all) {
  const hasRunning = all.some((b) => b.status === BATCH_STATUS.running && b.startedAt);
  if (hasRunning && !liveTimer) {
    liveTimer = setInterval(renderTable, 1000);
  } else if (!hasRunning && liveTimer) {
    clearInterval(liveTimer);
    liveTimer = null;
  }
}

function renderTable() {
  const all = getBatches();
  updateLiveTimer(all);

  const query = dom.search.value.toLowerCase().trim();
  const status = dom.filter.value;
  const visible = all.filter((batch) => matchesFilters(batch, query, status));

  updateEmptyState(all.length, visible.length);

  const rows = visible.map(syncRow);
  const current = [...dom.body.children];
  const unchanged = rows.length === current.length && rows.every((row, index) => row === current[index]);
  if (!unchanged) dom.body.replaceChildren(...rows);

  const liveIds = new Set(all.map((batch) => batch.batchId));
  for (const id of rowCache.keys()) if (!liveIds.has(id)) rowCache.delete(id);
}

function updateEmptyState(total, visible) {
  const showEmpty = visible === 0;
  dom.empty.hidden = !showEmpty;
  dom.table.hidden = showEmpty;
  if (!showEmpty) return;

  const filtered = total > 0;
  dom.emptyTitle.textContent = filtered ? "No audits match your filters" : "No audits yet";
  dom.emptyText.textContent = filtered
    ? "Try a different search term or status."
    : "Paste SKUs or upload a spreadsheet on the left to start.";
  dom.clearFilters.hidden = !filtered;
}

// ---------------------------------------------------------------------------
// Row construction and patching
// ---------------------------------------------------------------------------
function syncRow(batch) {
  let entry = rowCache.get(batch.batchId);
  if (!entry) {
    entry = buildRow(batch);
    rowCache.set(batch.batchId, entry);
  }
  patchRow(entry, batch);
  return entry.tr;
}

function actionButton(label, action, { danger = false, disabled = false, title } = {}) {
  return el("button", {
    className: `row-btn${danger ? " row-btn-danger" : ""}`,
    text: label,
    attrs: { type: "button", disabled, title },
    dataset: { action },
  });
}

function buildActions(status) {
  const running = status === BATCH_STATUS.running;
  return [
    running && actionButton("Stop", "stop", { danger: true }),
    actionButton("Inspect", "inspect"),
    actionButton("Export", "export"),
    actionButton("Re-run", "rerun"),
    actionButton("Delete", "delete", {
      danger: true,
      disabled: running,
      title: running ? "Stop the audit before deleting it" : undefined,
    }),
  ].filter(Boolean);
}

function buildRow(batch) {
  const refs = {
    name: el("div", { className: "batch-name" }),
    sub: el("div", { className: "batch-sub" }),
    date: el("td", { className: "cell-date" }),
    fill: el("div", { className: "progress-fill" }),
    done: el("span"),
    pct: el("span", { className: "pct" }),
    tag: el("span"),
    actions: el("div", { className: "row-actions" }),
  };
  refs.bar = el("div", { className: "progress", attrs: { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100" } }, refs.fill);

  const tr = el("tr", { dataset: { batchId: batch.batchId } }, [
    el("td", {}, [refs.name, refs.sub]),
    refs.date,
    el("td", {}, el("div", { className: "mini-progress" }, [
      refs.bar,
      el("div", { className: "mini-progress-meta" }, [refs.done, refs.pct]),
    ])),
    el("td", {}, refs.tag),
    el("td", {}, refs.actions),
  ]);
  return { tr, refs, status: null };
}

function elapsedText(batch) {
  if (!batch.startedAt) return "";
  const end = batch.status === BATCH_STATUS.running ? Date.now() : (batch.finishedAt ?? Date.now());
  return formatDuration(end - batch.startedAt);
}

function patchRow(entry, batch) {
  const { refs } = entry;
  const { done, total, percent } = getProgress(batch);
  const elapsed = elapsedText(batch);

  refs.name.textContent = batch.importName;
  refs.sub.textContent = elapsed
    ? `${batch.batchId} · ${formatNumber(batch.totalItems)} SKUs · ${elapsed}`
    : `${batch.batchId} · ${formatNumber(batch.totalItems)} SKUs`;
  refs.date.textContent = batch.dateImported;
  refs.fill.style.width = `${percent}%`;
  refs.fill.classList.toggle("is-complete", batch.status === BATCH_STATUS.completed);
  refs.bar.setAttribute("aria-valuenow", String(percent));
  refs.bar.setAttribute("aria-label", `Progress for ${batch.importName}`);
  refs.done.textContent = `${formatNumber(done)} / ${formatNumber(total)}`;
  refs.pct.textContent = `${percent}%`;

  if (entry.status !== batch.status) {
    refs.tag.className = `tag ${statusTagClass(batch.status)}`;
    refs.tag.textContent = batch.status;
    refs.actions.replaceChildren(...buildActions(batch.status));
    entry.status = batch.status;
  }
}
