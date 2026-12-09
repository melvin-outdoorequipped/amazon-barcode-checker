// Exports a batch's results to an .xlsx download via SheetJS.
import { toSafeFilename } from "../utils/formatters.js";

// Exports a batch's results to an .xlsx download via SheetJS.

const toRow = (result) => ({
  SKU: result.sku,
  ASIN: result.asin,
  "Barcode Type": result.barcode_type,
  "Raw Seller Central Barcode Value": result.raw_value,
  "Seller Central UI State": result.ui_state,
  "Selected Option": result.selected_option,
  "Confirmed Selection": result.confirmed_selection,
  Reason: result.reason,
  Status: result.status,
  Error: result.error,
  "Checked At": result.checked_at,
});

/** @returns {{ok: true, filename: string} | {ok: false, error: string}} */
export function exportBatchToXlsx(batch) {
  if (!batch || !batch.results.length) return { ok: false, error: "No results to export yet." };

  const XLSX = globalThis.XLSX;
  if (!XLSX) return { ok: false, error: "The spreadsheet library failed to load. Reload the page and try again." };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(batch.results.map(toRow)), "Results");
  const filename = `${batch.batchId}.xlsx`;
  XLSX.writeFile(workbook, filename);
  return { ok: true, filename };
}
