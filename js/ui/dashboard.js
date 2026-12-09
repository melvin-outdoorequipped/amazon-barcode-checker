// Renders the KPI strip from precomputed statistics.
import { byId } from "../utils/helpers.js";
import { formatNumber } from "../utils/formatters.js";

const shareLabel = (share) => (share === null ? "No results yet" : `${Math.round(share)}% of checked`);

export function renderDashboard(stats) {
  byId("kpiBatches").textContent = formatNumber(stats.audits);
  byId("kpiChecked").textContent = formatNumber(stats.checked);
  byId("kpiMfg").textContent = formatNumber(stats.manufacturer);
  byId("kpiAmz").textContent = formatNumber(stats.amazon);
  byId("kpiMfgShare").textContent = shareLabel(stats.manufacturerShare);
  byId("kpiAmzShare").textContent = shareLabel(stats.amazonShare);
}
