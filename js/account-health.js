const AH_DRIVE_WEBAPP_URL = "https://script.google.com/macros/s/AKfycbxfN1eBAgWJfFsrBGoHUeLcCsY_zlvtJ_GLf4yBrYjvd3zpTBJxNBZnv0EA_La33Tt0vQ/exec";

const AH_HEADER = [
  "Category",
  "Reason",
  "Date",
  "Title",
  "ASIN",
  "SKU",
  "At Risk Sales",
  "Action Taken",
  "Account Health Rating Impact",
  "Next Steps Status",
  "Scraped At (US Eastern)"
];

const tabBarcode = document.getElementById("tabBarcode");
const tabAH = document.getElementById("tabAccountHealth");
const viewBarcode = document.getElementById("toolBarcode");
const viewAH = document.getElementById("toolAccountHealth");

const btnQuick = document.getElementById("btnAhQuick");
const btnFull = document.getElementById("btnAhFull");
const btnCsv = document.getElementById("btnAhDownloadCsv");
const btnXlsx = document.getElementById("btnAhDownloadXlsx");
const statusEl = document.getElementById("ahStatus");
const statusTag = document.getElementById("ahStatusTag");

const logPanel = document.getElementById("ahLogPanel");
const liveLog = document.getElementById("ahLiveLog");
const progressFill = document.getElementById("ahProgressFill");
const catCountEl = document.getElementById("ahCategoryCount");

const reconPanel = document.getElementById("ahReconPanel");
const reconBody = document.getElementById("ahReconBody");
const issuesPanel = document.getElementById("ahIssuesPanel");
const issuesBody = document.getElementById("ahIssuesBody");

let lastData = null;

function switchTool(tool) {
  const isAH = tool === "ah";
  viewBarcode.hidden = isAH;
  viewAH.hidden = !isAH;
  tabBarcode.className = isAH ? "btn btn-secondary" : "btn btn-primary";
  tabAH.className = isAH ? "btn btn-primary" : "btn btn-secondary";
}

tabBarcode?.addEventListener("click", () => switchTool("barcode"));
tabAH?.addEventListener("click", () => switchTool("ah"));

function appendLog(text) {
  if (!liveLog) return;
  const time = new Date().toLocaleTimeString();
  const line = document.createElement("div");
  line.textContent = `[${time}] ${text}`;
  liveLog.appendChild(line);
  liveLog.scrollTop = liveLog.scrollHeight;
}

function setRunningState(running, text) {
  btnQuick.disabled = running;
  btnFull.disabled = running;
  statusTag.textContent = running ? "Running" : "Idle";
  statusTag.className = running ? "tag tag-running" : "tag tag-idle";
  if (text) statusEl.textContent = text;
}

function startScrape(maxPages) {
  btnCsv.hidden = true;
  btnXlsx.hidden = true;
  logPanel.hidden = false;
  liveLog.textContent = "";
  progressFill.style.width = "0%";
  catCountEl.textContent = "0 / 10 categories";
  appendLog(`Starting ${maxPages === 2 ? "Quick Test (2 pages/category)" : "Full Scrape"}...`);
  setRunningState(true, "Starting Account Health scrape...");
  window.postMessage({ source: "ah-page", type: "start", maxPages }, "*");
}

btnQuick?.addEventListener("click", () => startScrape(2));
btnFull?.addEventListener("click", () => startScrape(100));

function uploadToDrive(data, rowCount) {
  if (!AH_DRIVE_WEBAPP_URL || AH_DRIVE_WEBAPP_URL.includes("PASTE_YOUR")) {
    appendLog("ℹ️ Drive Web App URL not set — skipping auto-upload.");
    return;
  }

  appendLog("Uploading spreadsheet & CSV to Google Drive...");
  statusEl.textContent = `Done: ${rowCount.toLocaleString()} rows scraped. Saving to Google Drive...`;

  fetch(AH_DRIVE_WEBAPP_URL, {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(data)
  })
    .then(() => {
      appendLog("✅ Uploaded to Google Drive folder (Account Health Scraped Data).");
      statusEl.textContent = `Done: ${rowCount.toLocaleString()} rows scraped & uploaded to Google Drive!`;
    })
    .catch((err) => {
      appendLog(`❌ Drive upload failed: ${err.message}`);
      statusEl.textContent = `Scraped ${rowCount.toLocaleString()} rows, but Drive upload failed: ${err.message}`;
    });
}

window.addEventListener("message", (e) => {
  const msg = e.data;
  if (e.source !== window || !msg || msg.source !== "ah-ext") return;

  if (msg.type === "progress") {
    setRunningState(true, msg.text);
    appendLog(msg.text);
    if (msg.total) {
      const pct = Math.min(100, Math.round((msg.step / msg.total) * 100));
      progressFill.style.width = pct + "%";
      catCountEl.textContent = `${msg.step} / ${msg.total} categories`;
    }
  } else if (msg.type === "error") {
    setRunningState(false, msg.text);
    appendLog("❌ ERROR: " + msg.text);
    statusTag.textContent = "Error";
    statusTag.className = "tag tag-stopped";
  } else if (msg.type === "done") {
    lastData = msg.data;
    const { recon = [], issues = [] } = lastData;
    progressFill.style.width = "100%";
    catCountEl.textContent = "10 / 10 categories";
    appendLog(`✅ Scrape complete! Total rows collected: ${issues.length.toLocaleString()}`);
    setRunningState(false, `Done: ${issues.length.toLocaleString()} rows scraped.`);
    statusTag.textContent = "Completed";
    statusTag.className = "tag tag-completed";

    reconBody.innerHTML = "";
    for (const r of recon) {
      const tr = reconBody.insertRow();
      r.forEach((v) => {
        tr.insertCell().textContent = v;
      });
    }
    reconPanel.hidden = false;

    issuesBody.innerHTML = "";
    for (const r of issues.slice(0, 100)) {
      const tr = issuesBody.insertRow();
      r.slice(0, 10).forEach((v) => {
        tr.insertCell().textContent = v;
      });
    }
    issuesPanel.hidden = false;

    btnCsv.hidden = false;
    btnXlsx.hidden = !window.XLSX;

    uploadToDrive(lastData, issues.length);
  }
});

btnCsv?.addEventListener("click", () => {
  if (!lastData) return;
  const csv = [AH_HEADER, ...lastData.issues]
    .map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
  a.download = "Account_Health_Export.csv";
  a.click();
});

btnXlsx?.addEventListener("click", () => {
  if (!lastData || !window.XLSX) return;
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(
    wb,
    window.XLSX.utils.aoa_to_sheet([
      ["Metric / Category", "Count / Value", "Scraped At (US Eastern)"],
      ...lastData.summary
    ]),
    "Summary"
  );
  window.XLSX.utils.book_append_sheet(
    wb,
    window.XLSX.utils.aoa_to_sheet([
      ["Category", "Dashboard Count", "Scraped Rows", "Status"],
      ...lastData.recon
    ]),
    "Reconciliation"
  );
  window.XLSX.utils.book_append_sheet(
    wb,
    window.XLSX.utils.aoa_to_sheet([AH_HEADER, ...lastData.issues]),
    "All Issues"
  );
  window.XLSX.writeFile(wb, "Account_Health_Export.xlsx");
});
