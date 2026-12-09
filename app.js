const STORAGE_KEY_BATCHES = "fba_checker_batches_v1";
const STORAGE_KEY_EXT = "fba_ext_id";

let batches = JSON.parse(localStorage.getItem(STORAGE_KEY_BATCHES) || "[]");
let fileSkus = [];
let activeBatchId = null;
let viewingBatchId = null;
let pollTimer = null;

const extIdInput = document.getElementById("extIdInput");
const connStatus = document.getElementById("connStatus");
const batchesBody = document.getElementById("batchesBody");

extIdInput.value = localStorage.getItem(STORAGE_KEY_EXT) || "";
if (extIdInput.value.trim()) {
  pingExtension();
}

function saveBatches() {
  localStorage.setItem(STORAGE_KEY_BATCHES, JSON.stringify(batches));
}

function formatNow() {
  return new Date().toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function generateBatchId() {
  return `AUD-${Math.floor(10000 + Math.random() * 90000)}`;
}

function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

// ---------------------------------------------------------------------------
// Chrome Extension Bridge
// ---------------------------------------------------------------------------
function sendToExtension(payload) {
  return new Promise((resolve, reject) => {
    const id = extIdInput.value.trim();
    if (!id) return reject(new Error("Enter Extension ID first."));
    if (!window.chrome || !chrome.runtime || !chrome.runtime.sendMessage) {
      return reject(new Error("Open this page in Chrome."));
    }
    chrome.runtime.sendMessage(id, payload, (response) => {
      if (chrome.runtime.lastError) {
        return reject(new Error(chrome.runtime.lastError.message));
      }
      resolve(response);
    });
  });
}

async function pingExtension() {
  const id = extIdInput.value.trim();
  localStorage.setItem(STORAGE_KEY_EXT, id);
  try {
    const res = await sendToExtension({ action: "PING" });
    if (res && res.ok) {
      connStatus.textContent = "Connected";
      connStatus.className = "pill-status pill-ok";
    }
  } catch (err) {
    connStatus.textContent = "Disconnected";
    connStatus.className = "pill-status pill-err";
    alert(`Connection failed: ${err.message}\n\nMake sure your GitHub Pages domain (https://<username>.github.io/*) is in extension/manifest.json under externally_connectable and the extension was reloaded in chrome://extensions.`);
  }
}

document.getElementById("btnConnect").addEventListener("click", pingExtension);

document.getElementById("btnHelpInstall").addEventListener("click", () => {
  document.getElementById("installModal").classList.add("open");
});

document.getElementById("installCloseBtn").addEventListener("click", () => {
  document.getElementById("installModal").classList.remove("open");
});

// ---------------------------------------------------------------------------
// File Upload & SKU Parsing
// ---------------------------------------------------------------------------
document.getElementById("fileInput").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) {
    fileSkus = [];
    document.getElementById("fileStatus").textContent = "Click to attach Excel (.xlsx) or CSV file";
    return;
  }

  const reader = new FileReader();
  reader.onload = (evt) => {
    const wb = XLSX.read(evt.target.result, { type: "array" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const json = XLSX.utils.sheet_to_json(sheet, { defval: "" });
    if (!json.length) return alert("Uploaded file is empty.");

    const skuKeys = ["sku", "seller sku", "seller-sku", "merchant sku", "msku"];
    const asinKeys = ["asin", "asin1", "asin 1"];
    const headers = Object.keys(json[0]);
    const skuCol = headers.find((h) => skuKeys.includes(h.toLowerCase().trim()));
    if (!skuCol) {
      return alert(`File must contain a SKU column. Found: ${headers.join(", ")}`);
    }
    const asinCol = headers.find((h) => asinKeys.includes(h.toLowerCase().trim()));

    const parsed = [];
    for (const r of json) {
      const sku = String(r[skuCol] || "").trim();
      if (!sku) continue;
      parsed.push({ sku, asin: asinCol ? String(r[asinCol] || "").trim() : "" });
    }

    fileSkus = parsed;
    document.getElementById("fileStatus").textContent = `Attached: ${file.name} (${parsed.length} SKUs)`;
    if (!document.getElementById("importNameInput").value.trim()) {
      document.getElementById("importNameInput").value = file.name.replace(/\.[^/.]+$/, "");
    }
  };
  reader.readAsArrayBuffer(file);
});

function parseTextareaSkus() {
  const raw = document.getElementById("skuInput").value;
  const seen = new Set();
  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    for (const token of line.replace(/\t/g, ",").replace(/;/g, ",").split(",")) {
      const sku = token.trim();
      if (!sku || seen.has(sku.toLowerCase())) continue;
      seen.add(sku.toLowerCase());
      rows.push({ sku, asin: "" });
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Submit, Pause & Stop Controls
// ---------------------------------------------------------------------------
document.getElementById("btnSubmit").addEventListener("click", async () => {
  if (activeBatchId) {
    return alert("An audit is currently running. Wait for it to finish or stop it first.");
  }

  const pasted = parseTextareaSkus();
  const skus = pasted.length ? pasted : fileSkus;
  if (!skus.length) {
    return alert("Paste SKUs or attach an Excel/CSV file first.");
  }

  const batchId = generateBatchId();
  const importName =
    document.getElementById("importNameInput").value.trim() ||
    `SKU Audit ${batchId}`;
  const delaySec = parseFloat(document.getElementById("delaySelect").value) || 8;
  const workers = parseInt(document.getElementById("workersSelect").value, 10) || 1;
  const now = formatNow();

  const newBatch = {
    batchId,
    importName,
    dateImported: now,
    dateUpdated: now,
    skus,
    results: [],
    totalItems: skus.length,
    status: "Running",
    delaySec,
    workers,
  };

  try {
    const res = await sendToExtension({
      action: "START_BATCH",
      skus,
      delaySec,
      workers,
    });
    if (!res || !res.ok) {
      return alert((res && res.error) || "Could not start batch in extension.");
    }
  } catch (err) {
    return alert(err.message);
  }

  batches.unshift(newBatch);
  activeBatchId = batchId;
  saveBatches();
  renderAll();

  document.getElementById("skuInput").value = "";
  document.getElementById("fileInput").value = "";
  document.getElementById("fileStatus").textContent = "Click to attach Excel (.xlsx) or CSV file";
  fileSkus = [];

  startPolling(batchId);
});

document.getElementById("btnPause").addEventListener("click", async () => {
  try {
    const res = await sendToExtension({ action: "PAUSE_TOGGLE" });
    if (res && res.ok) {
      document.getElementById("btnPause").textContent = res.paused ? "Resume" : "Pause";
    }
  } catch (err) {
    alert(err.message);
  }
});

window.stopActiveBatch = async function () {
  try {
    await sendToExtension({ action: "STOP" });
  } catch (err) {
    alert(err.message);
  }
};

document.getElementById("btnStop").addEventListener("click", window.stopActiveBatch);

function startPolling(batchId) {
  document.getElementById("activeControls").style.display = "flex";
  document.getElementById("btnPause").textContent = "Pause";

  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    try {
      const state = await sendToExtension({ action: "GET_PROGRESS" });
      if (!state || !state.ok) return;

      const batch = batches.find((b) => b.batchId === batchId);
      if (!batch) return;

      if (Array.isArray(state.results) && state.results.length >= batch.results.length) {
        batch.results = state.results;
      }
      batch.dateUpdated = formatNow();

      if (!state.running) {
        batch.status =
          batch.results.length < batch.totalItems ? "Stopped" : "Completed";
        activeBatchId = null;
        document.getElementById("activeControls").style.display = "none";
        clearInterval(pollTimer);
        pollTimer = null;
      }

      saveBatches();
      renderAll();
      if (viewingBatchId === batchId) {
        renderModalContent(batch);
      }
    } catch (_) {}
  }, 600);
}
// ---------------------------------------------------------------------------
// Render KPIs & Audit Table
// ---------------------------------------------------------------------------
function renderAll() {
  updateKpis();
  renderTable();
}

function updateKpis() {
  let checked = 0;
  let mfg = 0;
  let amz = 0;
  for (const b of batches) {
    checked += b.results.length;
    mfg += b.results.filter((r) => r.barcode_type === "Manufacturer").length;
    amz += b.results.filter((r) => r.barcode_type === "Amazon").length;
  }
  const fmt = (n) => n.toLocaleString("en-US");
  document.getElementById("kpiBatches").textContent = fmt(batches.length);
  document.getElementById("kpiChecked").textContent = fmt(checked);
  document.getElementById("kpiMfg").textContent = fmt(mfg);
  document.getElementById("kpiAmz").textContent = fmt(amz);
}

function renderTable() {
  const query = document.getElementById("searchInput").value.toLowerCase().trim();
  const statusFilter = document.getElementById("statusFilter").value;

  const filtered = batches.filter((b) => {
    if (query && !b.importName.toLowerCase().includes(query) && !b.batchId.toLowerCase().includes(query)) {
      return false;
    }
    if (statusFilter !== "ALL" && b.status !== statusFilter) {
      return false;
    }
    return true;
  });

  document.getElementById("emptyState").style.display = filtered.length ? "none" : "block";
  batchesBody.innerHTML = "";

  for (const b of filtered) {
    const done = b.results.length;
    const total = b.totalItems || 1;
    const pct = Math.min(100, Math.round((done / total) * 100));
    const tagClass =
      b.status === "Completed" ? "tag-done" :
      b.status === "Running" ? "tag-run" : "tag-stop";

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>
        <div class="b-name">${escapeHtml(b.importName)}</div>
        <div class="sub-id">${escapeHtml(b.batchId)} · ${b.totalItems.toLocaleString("en-US")} SKUs</div>
      </td>
      <td class="cell-date">${escapeHtml(b.dateImported)}</td>
      <td>
        <div class="bar-wrap">
          <div class="bar-bg"><div class="bar-fill" style="width:${pct}%"></div></div>
          <div class="bar-meta"><span>${done} / ${b.totalItems}</span><span class="pct">${pct}%</span></div>
        </div>
      </td>
      <td><span class="tag ${tagClass}">${escapeHtml(b.status)}</span></td>
      <td>
        <div class="btn-group">
          ${b.status === "Running" ? `<button class="icon-btn del" onclick="stopActiveBatch()">Stop</button>` : ""}
          <button class="icon-btn" onclick="openBatchModal('${b.batchId}')">Inspect</button>
          <button class="icon-btn" onclick="exportBatch('${b.batchId}')">Export</button>
          <button class="icon-btn" onclick="rerunBatch('${b.batchId}')">Re-run</button>
          <button class="icon-btn del" onclick="deleteBatch('${b.batchId}')">Delete</button>
        </div>
      </td>
    `;
    batchesBody.appendChild(tr);
  }
}

document.getElementById("searchInput").addEventListener("input", renderTable);
document.getElementById("statusFilter").addEventListener("change", renderTable);

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
window.exportBatch = function (batchId) {
  const b = batches.find((x) => x.batchId === batchId);
  if (!b || !b.results.length) return alert("No results to export yet.");

  const rows = b.results.map((r) => ({
    SKU: r.sku,
    ASIN: r.asin,
    "Barcode Type": r.barcode_type,
    "Raw Seller Central Barcode Value": r.raw_value,
    "Seller Central UI State": r.ui_state,
    "Selected Option": r.selected_option,
    "Confirmed Selection": r.confirmed_selection,
    Reason: r.reason,
    Status: r.status,
    Error: r.error,
    "Checked At": r.checked_at,
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Results");
  XLSX.writeFile(wb, `${b.importName}_${b.batchId}.xlsx`);
};

window.openBatchModal = function (batchId) {
  const b = batches.find((x) => x.batchId === batchId);
  if (!b) return;
  viewingBatchId = batchId;
  renderModalContent(b);
  document.getElementById("viewModal").classList.add("open");
};

function barcodeBadge(type) {
  const t = String(type || "");
  const cls = t === "Manufacturer" ? "bc-mfg" : t === "Amazon" ? "bc-amz" : "bc-unk";
  return `<span class="bc ${cls}">${escapeHtml(t || "Unknown")}</span>`;
}

function renderModalContent(b) {
  document.getElementById("modalTitle").textContent = `${b.importName} — ${b.batchId}`;
  const stopBtn = document.getElementById("modalStopBtn");
  stopBtn.style.display = b.status === "Running" ? "inline-block" : "none";
  stopBtn.onclick = window.stopActiveBatch;
  document.getElementById("modalExportBtn").onclick = () => window.exportBatch(b.batchId);

  const mfg = b.results.filter((r) => r.barcode_type === "Manufacturer").length;
  const amz = b.results.filter((r) => r.barcode_type === "Amazon").length;
  const unk = b.results.filter((r) => r.barcode_type === "Unknown").length;
  const err = b.results.filter((r) => r.status !== "Success").length;

  document.getElementById("modalStats").innerHTML = `
    <div>Progress: <strong>${b.results.length} / ${b.totalItems}</strong></div>
    <div>Manufacturer: <strong style="color:var(--green)">${mfg}</strong></div>
    <div>Amazon: <strong style="color:var(--accent)">${amz}</strong></div>
    <div>Unknown: <strong>${unk}</strong></div>
    <div>Errors: <strong style="color:var(--red)">${err}</strong></div>
  `;

  const tbody = document.getElementById("modalTableBody");
  tbody.innerHTML = "";
  for (const r of b.results) {
    const ok = r.status === "Success";
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="mono"><strong>${escapeHtml(r.sku)}</strong></td>
      <td class="mono">${escapeHtml(r.asin)}</td>
      <td>${barcodeBadge(r.barcode_type)}</td>
      <td>${escapeHtml(r.ui_state)}</td>
      <td class="mono">${escapeHtml(r.raw_value)}</td>
      <td>${escapeHtml(r.reason)}</td>
      <td><span class="${ok ? "st-ok" : "st-bad"}">${escapeHtml(r.status)}</span></td>
      <td style="color:var(--red)">${escapeHtml(r.error)}</td>
    `;
    tbody.appendChild(tr);
  }
}

document.getElementById("modalCloseBtn").addEventListener("click", () => {
  viewingBatchId = null;
  document.getElementById("viewModal").classList.remove("open");
});

window.rerunBatch = function (batchId) {
  const b = batches.find((x) => x.batchId === batchId);
  if (!b) return;
  document.getElementById("importNameInput").value = `${b.importName} (Re-run)`;
  document.getElementById("skuInput").value = b.skus.map((s) => s.sku).join("\n");
  window.scrollTo({ top: 0, behavior: "smooth" });
};

window.deleteBatch = function (batchId) {
  if (!confirm("Remove this audit from history?")) return;
  batches = batches.filter((x) => x.batchId !== batchId);
  saveBatches();
  renderAll();
};

renderAll();
