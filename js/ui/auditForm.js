// The "New SKU audit" form: SKU entry, file import and audit controls.
import { byId, toggleLoading } from "../utils/helpers.js";
import { DEFAULT_DELAY_SEC, DEFAULT_WORKERS, FILE_HINT, FILE_PROMPT } from "../config/constants.js";
import { parseSkuText, resolveSkus } from "../modules/skuParser.js";
import { parseSkuFile } from "../modules/fileProcessor.js";
import { getBatchState, startAudit, subscribeBatchState, togglePause } from "../modules/batchManager.js";
import { formatNumber, pluralize } from "../utils/formatters.js";
import { notifyError, notifyInfo, notifySuccess } from "./notifications.js";

const dom = {};
let attachedSkus = [];
let detectedCount = 0;
let pauseRequestPending = false;

/**
 * @param {object} handlers
 * @param {() => void} handlers.onStopRequested invoked when the user clicks Stop
 */
export function initAuditForm({ onStopRequested }) {
  Object.assign(dom, {
    form: byId("auditForm"),
    name: byId("importNameInput"),
    delay: byId("delaySelect"),
    workers: byId("workersSelect"),
    skuInput: byId("skuInput"),
    count: byId("skuCount"),
    hint: byId("skuHint"),
    dropzone: byId("dropzone"),
    fileInput: byId("fileInput"),
    fileStatus: byId("fileStatus"),
    fileHint: byId("fileHint"),
    fileError: byId("fileError"),
    clearFile: byId("btnClearFile"),
    submit: byId("btnSubmit"),
    submitLabel: byId("btnSubmitLabel"),
    pause: byId("btnPause"),
    pauseLabel: byId("btnPauseLabel"),
    stop: byId("btnStop"),
  });

  dom.skuInput.addEventListener("input", updateSkuSummary);
  dom.fileInput.addEventListener("change", () => {
    const [file] = dom.fileInput.files;
    if (file) attachFile(file);
    else clearAttachment();
  });
  dom.clearFile.addEventListener("click", clearAttachment);
  dom.form.addEventListener("submit", onSubmit);
  dom.pause.addEventListener("click", onPauseClick);
  dom.stop.addEventListener("click", onStopRequested);
  wireDropzone();

  subscribeBatchState(renderControls);
  updateSkuSummary();
}

/** Loads a previous batch's SKUs into the form so it can be run again. */
export function fillFromBatch(batch) {
  dom.name.value = `${batch.importName} (Re-run)`;
  dom.skuInput.value = batch.skus.map((row) => row.sku).join("\n");
  updateSkuSummary();
  window.scrollTo({ top: 0, behavior: "smooth" });
  dom.skuInput.focus({ preventScroll: true });
  notifyInfo(
    `${formatNumber(batch.skus.length)} ${pluralize(batch.skus.length, "SKU")} loaded. Review them and run when ready.`,
  );
}

// ---------------------------------------------------------------------------
// SKU summary
// ---------------------------------------------------------------------------
function updateSkuSummary() {
  const pasted = parseSkuText(dom.skuInput.value);
  detectedCount = resolveSkus(pasted, attachedSkus).length;

  dom.count.textContent = `${formatNumber(detectedCount)} ${pluralize(detectedCount, "SKU")} detected`;
  dom.count.dataset.empty = String(detectedCount === 0);

  let hint = "";
  if (pasted.length && attachedSkus.length) hint = "Pasted SKUs are used. The attached file is ignored.";
  else if (pasted.length) hint = "Duplicates are removed automatically.";
  else if (attachedSkus.length) hint = "Using SKUs from the attached file.";
  dom.hint.textContent = hint;
  dom.hint.hidden = !hint;

  renderControls(getBatchState());
}

// ---------------------------------------------------------------------------
// File import
// ---------------------------------------------------------------------------
function wireDropzone() {
  const { dropzone } = dom;
  const setDragging = (active) => dropzone.classList.toggle("is-dragover", active);

  for (const type of ["dragenter", "dragover"]) {
    dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      setDragging(true);
    });
  }
  dropzone.addEventListener("dragleave", (event) => {
    if (!dropzone.contains(event.relatedTarget)) setDragging(false);
  });
  dropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    setDragging(false);
    const files = [...event.dataTransfer.files];
    if (!files.length) return;
    if (files.length > 1) notifyInfo("Only the first file was imported.");
    attachFile(files[0]);
  });
}

function showAttachedState(fileName, skuCount) {
  dom.fileStatus.textContent = `Attached: ${fileName} (${formatNumber(skuCount)} ${pluralize(skuCount, "SKU")})`;
  dom.fileHint.textContent = "Click or drop to replace";
  dom.dropzone.classList.add("has-file");
  dom.clearFile.hidden = false;
}

function showEmptyState() {
  dom.fileStatus.textContent = FILE_PROMPT;
  dom.fileHint.textContent = FILE_HINT;
  dom.dropzone.classList.remove("has-file");
  dom.clearFile.hidden = true;
}

async function attachFile(file) {
  dom.fileError.hidden = true;
  dom.fileStatus.textContent = "Reading file…";
  dom.dropzone.classList.add("is-busy");
  try {
    attachedSkus = await parseSkuFile(file);
    showAttachedState(file.name, attachedSkus.length);
    if (!dom.name.value.trim()) dom.name.value = file.name.replace(/\.[^/.]+$/, "");
  } catch (error) {
    clearAttachment();
    dom.fileError.textContent = error.message;
    dom.fileError.hidden = false;
    notifyError(error.message, "File not imported");
  } finally {
    dom.dropzone.classList.remove("is-busy");
    updateSkuSummary();
  }
}

function clearAttachment() {
  attachedSkus = [];
  dom.fileInput.value = "";
  dom.fileError.hidden = true;
  showEmptyState();
  updateSkuSummary();
}

// ---------------------------------------------------------------------------
// Audit controls
// ---------------------------------------------------------------------------
function renderControls(batchState) {
  const running = Boolean(batchState.activeBatchId);
  const busy = running || batchState.starting;

  dom.submit.disabled = busy || detectedCount === 0;
  toggleLoading(dom.submit, batchState.starting);
  dom.submitLabel.textContent = batchState.starting
    ? "Starting…"
    : running
      ? "Audit in progress"
      : "Run barcode check";

  dom.pause.disabled = !running || batchState.stopping || pauseRequestPending;
  dom.pauseLabel.textContent = batchState.paused ? "Resume" : "Pause";
  dom.stop.disabled = !running || batchState.stopping;
}

async function onSubmit(event) {
  event.preventDefault();
  const skus = resolveSkus(parseSkuText(dom.skuInput.value), attachedSkus);
  if (!skus.length) {
    notifyError("Paste SKUs or attach an Excel/CSV file first.");
    return;
  }

  try {
    const batch = await startAudit({
      importName: dom.name.value.trim(),
      skus,
      delaySec: parseFloat(dom.delay.value) || DEFAULT_DELAY_SEC,
      workers: parseInt(dom.workers.value, 10) || DEFAULT_WORKERS,
    });
    dom.skuInput.value = "";
    clearAttachment();
    notifySuccess(
      `${formatNumber(skus.length)} ${pluralize(skus.length, "SKU")} queued as ${batch.batchId}.`,
      "Audit started",
    );
  } catch (error) {
    notifyError(error.message, "Could not start audit");
  }
}

async function onPauseClick() {
  pauseRequestPending = true;
  renderControls(getBatchState());
  try {
    const paused = await togglePause();
    notifyInfo(paused ? "Audit paused." : "Audit resumed.");
  } catch (error) {
    notifyError(error.message, "Could not change pause state");
  } finally {
    pauseRequestPending = false;
    renderControls(getBatchState());
  }
}
