const PREVIEW_URL_BASE = "https://sellercentral.amazon.com/gp/ssof/transfer-fn-confirm.html";
const STATE_KEY = "fba_batch_state_v1";

let batchState = {
  running: false,
  paused: false,
  stopped: false,
  total: 0,
  results: [],
};

let activeLoopRunning = false;

async function saveState() {
  await chrome.storage.local.set({ [STATE_KEY]: batchState });
}

async function loadState() {
  const data = await chrome.storage.local.get(STATE_KEY);
  if (data && data[STATE_KEY]) {
    batchState = data[STATE_KEY];
  }
  return batchState;
}

// Keep service worker alive while a batch is running
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "keepAlive") {
    const st = await loadState();
    if (!st.running) {
      chrome.alarms.clear("keepAlive");
    }
  }
});

function buildPreviewUrl(sku) {
  return `${PREVIEW_URL_BASE}?mSku.0=${encodeURIComponent(sku)}&quantity.0=0#null`;
}

function nowStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function responsiveSleep(seconds) {
  const deadline = Date.now() + Math.max(0, seconds) * 1000;
  while (Date.now() < deadline) {
    if (batchState.stopped) return;
    await sleep(250);
  }
}

function parseInitialPayload(html, finalUrl, sku, inputAsin) {
  const result = {
    sku: sku || "",
    asin: inputAsin || "",
    barcode_type: "Unknown",
    raw_value: "N/A",
    ui_state: "Preview",
    selected_option: "N/A",
    confirmed_selection: "N/A",
    reason: "N/A",
    status: "Unknown",
    error: "",
    checked_at: nowStr(),
  };

  const urlLower = (finalUrl || "").toLowerCase();
  const htmlLower = (html || "").toLowerCase();

  if (
    urlLower.includes("/ap/signin") ||
    urlLower.includes("/ap/mfa") ||
    urlLower.includes("/authorization") ||
    htmlLower.includes('id="ap_email"') ||
    htmlLower.includes('type="password"')
  ) {
    result.status = "LOGIN_REQUIRED";
    result.error = "Sign in to Seller Central in Chrome first.";
    return result;
  }

  if (
    urlLower.includes("captcha") ||
    htmlLower.includes("enter the characters you see below") ||
    htmlLower.includes("validatecaptcha")
  ) {
    result.status = "CAPTCHA_DETECTED";
    result.error = "CAPTCHA triggered by Amazon.";
    return result;
  }

  const match = html.match(/<script[^>]*id=["']initial-payload["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match || !match[1]) {
    result.status = "PAYLOAD_NOT_FOUND";
    result.error = "Could not find initial-payload JSON in response.";
    return result;
  }

  let payload;
  try {
    payload = JSON.parse(match[1].trim());
  } catch (e) {
    result.status = "JSON_PARSE_ERROR";
    result.error = `Failed to parse initial-payload: ${e.message}`;
    return result;
  }

  const conv = payload && Array.isArray(payload.conversions) ? payload.conversions[0] : null;
  if (!conv) {
    result.status = "SKU_NOT_IN_CATALOG";
    result.error = "SKU not found in active Seller Central inventory (or wrong marketplace selected).";
    return result;
  }

  const offer = conv.offer || {};
  const outcome = conv.conversionOutcome || {};

  if (offer.asin && offer.asin.value) {
    result.asin = offer.asin.value;
  }

  const blockers = Array.isArray(outcome.conversionBlockers) ? outcome.conversionBlockers : [];
  if (blockers.length > 0 && (!offer.comminglingOptions || offer.comminglingOptions.length === 0)) {
    const reasons = blockers.map((b) => b.reason || b.code || JSON.stringify(b)).join("; ");
    result.status = "BLOCKED";
    result.reason = reasons;
    result.error = reasons;
    return result;
  }

  const options = Array.isArray(offer.comminglingOptions) ? offer.comminglingOptions : [];
  const selected =
    offer.initiallySelectedComminglingOption ||
    offer.preselectedComminglingOption ||
    options[0] ||
    "";

  const unavailableBlockers = Array.isArray(outcome.sortedUnavailableComminglingOptionBlockers)
    ? outcome.sortedUnavailableComminglingOptionBlockers
    : [];
  if (unavailableBlockers.length > 0) {
    result.reason = unavailableBlockers.map((b) => b.reason).filter(Boolean).join("; ") || "N/A";
  }

  const selLower = String(selected).toLowerCase();
  if (selLower === "commingle") {
    result.barcode_type = "Manufacturer";
  } else if (selLower === "uncommingle") {
    result.barcode_type = "Amazon";
  } else {
    result.barcode_type = "Unknown";
  }

  if (options.length > 1) {
    result.ui_state = "Multi Option";
    result.selected_option = selLower === "commingle" ? "use manufacturer barcodes" : "use amazon barcodes";
    result.confirmed_selection = selLower === "commingle" ? "use Manufacturer barcodes" : "use Amazon barcodes";
    result.raw_value = result.confirmed_selection;
  } else if (options.length === 1) {
    result.ui_state = "Single Option";
    result.raw_value =
      selLower === "commingle" ? "Manufacturer Barcode Only" : "Amazon Barcode Only";
  } else {
    result.ui_state = "None";
    result.raw_value = "N/A";
  }

  result.status = result.barcode_type !== "Unknown" ? "Success" : "Unknown";
  return result;
}

async function checkSingleSku(item) {
  const sku = item.sku;
  const asin = item.asin || "";
  const url = buildPreviewUrl(sku);

  try {
    const resp = await fetch(url, { credentials: "include" });
    const html = await resp.text();
    return parseInitialPayload(html, resp.url, sku, asin);
  } catch (err) {
    return {
      sku,
      asin,
      barcode_type: "Unknown",
      raw_value: "N/A",
      ui_state: "N/A",
      selected_option: "N/A",
      confirmed_selection: "N/A",
      reason: "N/A",
      status: "FETCH_ERROR",
      error: err.message || String(err),
      checked_at: nowStr(),
    };
  }
}

async function runBatch(skus, delaySec, workersCount) {
  activeLoopRunning = true;
  batchState = {
    running: true,
    paused: false,
    stopped: false,
    total: skus.length,
    results: [],
  };
  await saveState();
  chrome.alarms.create("keepAlive", { periodInMinutes: 0.35 });

  let cursor = 0;
  const n = Math.max(1, Math.min(3, Number(workersCount) || 1));

  async function workerLoop() {
    while (!batchState.stopped) {
      while (batchState.paused && !batchState.stopped) {
        await sleep(300);
      }
      if (batchState.stopped) break;

      const idx = cursor++;
      if (idx >= skus.length) break;

      const res = await checkSingleSku(skus[idx]);
      batchState.results.push(res);
      await saveState();

      if (idx === 0 && (res.status === "LOGIN_REQUIRED" || res.status === "CAPTCHA_DETECTED")) {
        batchState.stopped = true;
        await saveState();
        break;
      }

      if (cursor < skus.length && !batchState.stopped) {
        await responsiveSleep(delaySec);
      }
    }
  }

  const workers = [];
  for (let i = 0; i < n; i++) {
    workers.push(workerLoop());
  }
  await Promise.all(workers);

  batchState.running = false;
  activeLoopRunning = false;
  await saveState();
  chrome.alarms.clear("keepAlive");
}

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.action) return;

  (async () => {
    await loadState();

    if (msg.action === "PING") {
      sendResponse({ ok: true, version: "1.0.1" });
      return;
    }

    if (msg.action === "START_BATCH") {
      if (batchState.running && activeLoopRunning) {
        sendResponse({ ok: false, error: "Batch already running." });
        return;
      }
      runBatch(msg.skus || [], msg.delaySec ?? 8, msg.workers ?? 1);
      sendResponse({ ok: true });
      return;
    }

    if (msg.action === "GET_PROGRESS") {
      // If service worker was killed mid-run by Chrome, mark as stopped so UI preserves collected rows
      if (batchState.running && !activeLoopRunning) {
        batchState.running = false;
        batchState.stopped = true;
        await saveState();
      }
      sendResponse({
        ok: true,
        running: batchState.running,
        paused: batchState.paused,
        stopped: batchState.stopped,
        total: batchState.total,
        results: batchState.results,
      });
      return;
    }

    if (msg.action === "PAUSE_TOGGLE") {
      batchState.paused = !batchState.paused;
      await saveState();
      sendResponse({ ok: true, paused: batchState.paused });
      return;
    }

    if (msg.action === "STOP") {
      batchState.stopped = true;
      batchState.paused = false;
      await saveState();
      sendResponse({ ok: true });
      return;
    }
  })();

  return true; // Keep message channel open for async sendResponse
});
