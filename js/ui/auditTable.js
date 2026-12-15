// Audit history table: search, status filter, bulk selection and row actions.
// Rows are cached and patched in place so a progress update never rebuilds the whole table
// (which would drop keyboard focus from buttons in the running row).
import { byId, el } from "../utils/helpers.js";
import { BATCH_STATUS } from "../config/constants.js";
import { getBatches, subscribeHistory } from "../modules/auditHistory.js";
import { getProgress } from "../modules/statistics.js";
import { formatDuration, formatNumber, statusTagClass } from "../utils/formatters.js";

const dom = {};
const rowCache = new Map(); // batchId -> { tr, refs, status }
const selectedIds = new Set();
let liveTimer = null;

const ACTION_ICONS = {
  stop: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`,
  inspect: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
  export: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>`,
  rerun: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
  delete: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z"/><path d="M10 11v6M14 11v6"/></svg>`,
};

/**
 * @param {object} handlers
 * @param {(id: string) => void} handlers.onInspect
 * @param {(id: string) => void} handlers.onExport
 * @param {(id: string) => void} handlers.onRerun
 * @param {(id: string) => void} handlers.onDelete
 * @param {(ids: string[]) => void} handlers.onBulkDelete
 * @param {() => void} handlers.onStop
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
    selectAll: byId("selectAllBatches"),
    bulkDeleteBtn: byId("btnBulkDelete"),
    bulkDeleteCount: byId("bulkDeleteCount"),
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

  dom.body.addEventListener("change", (event) => {
    const checkbox = event.target.closest("input[data-select-row]");
    if (!checkbox) return;
    const batchId = checkbox.closest("tr")?.dataset.batchId;
    if (!batchId) return;
    if (checkbox.checked) selectedIds.add(batchId);
    else selectedIds.delete(batchId);
    renderTable();
  });

  dom.selectAll.addEventListener("change", () => {
    const visibleDeletable = getVisibleBatches().filter((b) => b.status !== BATCH_STATUS.running);
    if (dom.selectAll.checked) {
      for (const batch of visibleDeletable) selectedIds.add(batch.batchId);
    } else {
      for (const batch of visibleDeletable) selectedIds.delete(batch.batchId);
    }
    renderTable();
  });

  dom.bulkDeleteBtn.addEventListener("click", () => {
    if (selectedIds.size === 0) return;
    handlers.onBulkDelete?.([...selectedIds]);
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

function getVisibleBatches() {
  const all = getBatches();
  const query = dom.search.value.toLowerCase().trim();
  const status = dom.filter.value;
  return all.filter((batch) => matchesFilters(batch, query, status));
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

function syncSelectionState(all, visible) {
  const deletableIds = new Set(
    all.filter((b) => b.status !== BATCH_STATUS.running).map((b) => b.batchId),
  );
  for (const id of [...selectedIds]) {
    if (!deletableIds.has(id)) selectedIds.delete(id);
  }

  const visibleDeletable = visible.filter((b) => b.status !== BATCH_STATUS.running);
  const selectedVisibleCount = visibleDeletable.filter((b) => selectedIds.has(b.batchId)).length;

  dom.selectAll.disabled = visibleDeletable.length === 0;
  dom.selectAll.checked =
    visibleDeletable.length > 0 && selectedVisibleCount === visibleDeletable.length;
  dom.selectAll.indeterminate =
    selectedVisibleCount > 0 && selectedVisibleCount < visibleDeletable.length;

  dom.bulkDeleteBtn.hidden = selectedIds.size === 0;
  dom.bulkDeleteCount.textContent = formatNumber(selectedIds.size);
}

function renderTable() {
  const all = getBatches();
  updateLiveTimer(all);

  const visible = getVisibleBatches();
  syncSelectionState(all, visible);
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
  const button = el("button", {
    className: `row-btn row-btn-icon${danger ? " row-btn-danger" : ""}`,
    attrs: {
      type: "button",
      disabled,
      title: title || label,
      "aria-label": label,
    },
    dataset: { action },
  });
  button.innerHTML = ACTION_ICONS[action] || "";
  return button;
}

function buildActions(status) {
  const running = status === BATCH_STATUS.running;
  return [
    running && actionButton("Stop", "stop", { danger: true }),
    actionButton("Inspect", "inspect"),
    actionButton("Download", "export"),
    actionButton("Re-run", "rerun"),
    actionButton("Delete", "delete", {
      danger: true,
      disabled: running,
      title: running ? "Stop the audit before deleting it" : "Delete",
    }),
  ].filter(Boolean);
}

function buildRow(batch) {
  const refs = {
    checkbox: el("input", {
      attrs: { type: "checkbox" },
      dataset: { selectRow: "true" },
    }),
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
    el("td", { className: "col-check" }, refs.checkbox),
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
  const running = batch.status === BATCH_STATUS.running;

  refs.checkbox.disabled = running;
  refs.checkbox.checked = !running && selectedIds.has(batch.batchId);
  refs.checkbox.setAttribute("aria-label", `Select ${batch.importName}`);
  entry.tr.classList.toggle("is-selected", refs.checkbox.checked);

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
