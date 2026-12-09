// Pure calculations over audit data. No DOM access.
import { BARCODE_TYPE, RESULT_STATUS_SUCCESS } from "../config/constants.js";

const countByType = (results, type) => results.filter((r) => r.barcode_type === type).length;

/** Totals shown in the KPI strip, computed from stored results only. */
export function computeDashboardStats(batches) {
  let checked = 0;
  let manufacturer = 0;
  let amazon = 0;
  for (const batch of batches) {
    checked += batch.results.length;
    manufacturer += countByType(batch.results, BARCODE_TYPE.manufacturer);
    amazon += countByType(batch.results, BARCODE_TYPE.amazon);
  }
  return {
    audits: batches.length,
    checked,
    manufacturer,
    amazon,
    manufacturerShare: checked ? (manufacturer / checked) * 100 : null,
    amazonShare: checked ? (amazon / checked) * 100 : null,
  };
}

/** Breakdown of a single batch's results for the inspection modal. */
export function summarizeResults(results) {
  return {
    manufacturer: countByType(results, BARCODE_TYPE.manufacturer),
    amazon: countByType(results, BARCODE_TYPE.amazon),
    unknown: countByType(results, BARCODE_TYPE.unknown),
    errors: results.filter((r) => r.status !== RESULT_STATUS_SUCCESS).length,
  };
}

/** Progress derived from real result counts. */
export function getProgress(batch) {
  const done = batch.results.length;
  const total = batch.totalItems || 0;
  return {
    done,
    total,
    remaining: Math.max(0, total - done),
    percent: total ? Math.min(100, Math.round((done / total) * 100)) : 0,
  };
}
