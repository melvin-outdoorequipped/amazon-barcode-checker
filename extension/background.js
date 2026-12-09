const PREVIEW_URL_BASE = "https://sellercentral.amazon.com/gp/ssof/transfer-fn-confirm.html";
const STATE_KEY = "fba_batch_state_v2";
const CHUNK_SIZE = 10; // Checks up to 10 SKUs per request (mSku.0 ... mSku.9)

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

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "keepAlive") {
    const st = await loadState();
    if (!st.running) {
      chrome.alarms.clear("keepAlive");
    }
  }
});

function buildChunkUrl(items) {
  const params = new URLSearchParams();
  items.forEach((item, idx) => {
    params.set(`mSku.${idx}`, item.sku);
    params.set(`quantity.${idx}`, "0");
  });
  return `${PREVIEW_URL_BASE}?${params.toString()}#null`;
}

function nowStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function jitterSleep(baseSeconds) {
  const base = Math.max(2, Number(baseSeconds) || 5);
  const jitterFactor = 0.65 + Math.random() * 0.7;
  const deadline = Date.now() + base * jitterFactor * 1000;
  while (Date.now() < deadline) {
    if (batchState.stopped) return;
    await sleep(250);
  }
}

function makeErrorRow(item, status, errorMsg) {
  return {
    sku: item.sku || "",
    asin: item.asin || "",
    barcode_type: "Unknown",
    raw_value: "N/A",
    ui_state: "Preview",
    selected_option: "N/A",
    confirmed_selection: "N/A",
    reason: "N/A",
    status,
    error: errorMsg,
    checked_at: nowStr(),
  };
}

function parseChunkPayload(html, finalUrl, httpStatus, items) {
  const urlLower = (finalUrl || "").toLowerCase();
  const htmlLower = (html || "").toLowerCase();

  if (httpStatus === 429 || httpStatus === 503) {
    return {
      fatal: "RATE_LIMITED",
      rows: items.map((it) => makeErrorRow(it, "RATE_LIMITED", `Amazon HTTP ${httpStatus} — slowing down.`)),
    };
  }

  if (
    urlLower.includes("/ap/signin") ||
    urlLower.includes("/ap/mfa") ||
    urlLower.includes("/authorization") ||
    htmlLower.includes('id="ap_email"') ||
    htmlLower.includes('type="password"')
  ) {
    return {
      fatal: "LOGIN_REQUIRED",
      rows: items.map((it) => makeErrorRow(it, "LOGIN_REQUIRED", "Sign in to Seller Central in Chrome first.")),
    };
  }

  if (
    urlLower.includes("captcha") ||
    htmlLower.includes("enter the characters you see below") ||
    htmlLower.includes("validatecaptcha")
  ) {
    return {
      fatal: "CAPTCHA_DETECTED",
      rows: items.map((it) => makeErrorRow(it, "CAPTCHA_DETECTED", "CAPTCHA triggered by Amazon.")),
    };
  }

  const match = html.match(/<script[^>]*id=["']initial-payload["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match || !match[1]) {
    return {
      fatal: null,
      rows: items.map((it) => makeErrorRow(it, "PAYLOAD_NOT_FOUND", "Could not find initial-payload JSON.")),
    };
  }

  let payload;
  try {
    payload = JSON.parse(match[1].trim());
  } catch (e) {
    return {
      fatal: null,
      rows: items.map((it) => makeErrorRow(it, "JSON_PARSE_ERROR", `JSON parse error: ${e.message}`)),
    };
  }

  const conversions = payload && Array.isArray(payload.conversions) ? payload.conversions : [];
  const byMsku = new Map();
  for (const conv of conversions) {
    const mskuVal = conv?.offer?.msku?.value;
    if (mskuVal) {
      byMsku.set(mskuVal.trim().toLowerCase(), conv);
    }
  }

  const rows = items.map((item) => {
    const conv = byMsku.get(item.sku.trim().toLowerCase());
    if (!conv) {
      return makeErrorRow(item, "SKU_NOT_IN_CATALOG", "SKU not found in active Seller Central inventory.");
    }

    const offer = conv.offer || {};
    const outcome = conv.conversionOutcome || {};
    const result = {
      sku: item.sku,
      asin: (offer.asin && offer.asin.value) || item.asin || "",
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

    const blockers = Array.isArray(outcome.conversionBlockers) ? outcome.conversionBlockers : [];
    if (blockers.length > 0 && (!offer.comminglingOptions || offer.comminglingOptions.length === 0)) {
      const reasons = blockers.map((b) => b.reason || b.code || JSON.stringify(b)).join("; ");
      result.status = "BLOCKED";
      result.reason = reasons;
      result.error = reasons;
      return result;
    }

    const options = Array.isArray(offer.comminglingOptions) ? offer.comminglingOptions : [];
    const optionsUpper = options.map((o) => String(o).toUpperCase());
    const hasCommingle = optionsUpper.includes("COMMINGLE");
    const hasUncommingle = optionsUpper.includes("UNCOMMINGLE");

    const selected =
      offer.initiallySelectedComminglingOption ||
      offer.preselectedComminglingOption ||
      options[0] ||
      "";
    const selLower = String(selected).toLowerCase();

    const unavailableBlockers = Array.isArray(outcome.sortedUnavailableComminglingOptionBlockers)
      ? outcome.sortedUnavailableComminglingOptionBlockers
      : [];
    if (unavailableBlockers.length > 0) {
      result.reason = unavailableBlockers.map((b) => b.reason).filter(Boolean).join("; ") || "N/A";
    }

    if (options.length > 1 && hasCommingle && hasUncommingle) {
      result.ui_state = "Multi Option";
      result.barcode_type = "Manufacturer";
      result.selected_option = selLower === "commingle" ? "use manufacturer barcodes" : "use amazon barcodes";
      result.confirmed_selection = selLower === "commingle" ? "use Manufacturer barcodes" : "use Amazon barcodes";
      result.raw_value = result.confirmed_selection;
    } else if (hasCommingle) {
      result.ui_state = "Single Option";
      result.barcode_type = "Manufacturer";
      result.raw_value = "Manufacturer Barcode Only";
    } else if (hasUncommingle) {
      result.ui_state = "Single Option";
      result.barcode_type = "Amazon";
      result.raw_value = "Amazon Barcode Only";
    } else {
      result.ui_state = "None";
      result.barcode_type = "Unknown";
      result.raw_value = "N/A";
    }

    result.status = result.barcode_type !== "Unknown" ? "Success" : "Unknown";
    return result;
  });

  return { fatal: null, rows };
}

async function checkChunk(items) {
  const url = buildChunkUrl(items);
  try {
    const resp = await fetch(url, { credentials: "include" });
    const html = await resp.text();
    return parseChunkPayload(html, resp.url, resp.status, items);
  } catch (err) {
    return {
      fatal: null,
      rows: items.map((it) => makeErrorRow(it, "FETCH_ERROR", err.message || String(err))),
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

  // Split SKUs into chunks of 10 per request
  const chunks = [];
  for (let i = 0; i < skus.length; i += CHUNK_SIZE) {
    chunks.push(skus.slice(i, i + CHUNK_SIZE));
  }

  let cursor = 0;
  let processedCount = 0;
  let lastBreatherMilestone = 0;
  const n = Math.max(1, Math.min(3, Number(workersCount) || 1));

  async function workerLoop(workerIndex) {
    // Stagger worker startup by 1.2s each so they don't fire simultaneously
    if (workerIndex > 0) {
      await sleep(workerIndex * 1200);
    }

    while (!batchState.stopped) {
      while (batchState.paused && !batchState.stopped) {
        await sleep(300);
      }
      if (batchState.stopped) break;

      const idx = cursor++;
      if (idx >= chunks.length) break;

      let outcome = await checkChunk(chunks[idx]);

      if (outcome.fatal === "RATE_LIMITED") {
        await jitterSleep(30);
        if (!batchState.stopped) {
          outcome = await checkChunk(chunks[idx]);
        }
      }

      batchState.results.push(...outcome.rows);
      processedCount += chunks[idx].length;
      await saveState();

      if (outcome.fatal === "LOGIN_REQUIRED" || outcome.fatal === "CAPTCHA_DETECTED" || outcome.fatal === "RATE_LIMITED") {
        batchState.stopped = true;
        await saveState();
        break;
      }

      if (cursor < chunks.length && !batchState.stopped) {
        // Take a 20-second breather every 100 SKUs processed
        const milestone = Math.floor(processedCount / 100);
        if (milestone > lastBreatherMilestone) {
          lastBreatherMilestone = milestone;
          await jitterSleep(20);
        } else {
          await jitterSleep(delaySec);
        }
      }
    }
  }

  const workers = [];
  for (let i = 0; i < n; i++) {
    workers.push(workerLoop(i));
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
      sendResponse({ ok: true, version: "1.2.0" });
      return;
    }

    if (msg.action === "START_BATCH") {
      if (batchState.running && activeLoopRunning) {
        sendResponse({ ok: false, error: "Batch already running." });
        return;
      }
      runBatch(msg.skus || [], msg.delaySec ?? 5, msg.workers ?? 1);
      sendResponse({ ok: true });
      return;
    }

    if (msg.action === "GET_PROGRESS") {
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

  return true;
});
