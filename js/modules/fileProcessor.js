// Reads SKU rows from Excel / CSV files using SheetJS (loaded globally as XLSX).
import { ASIN_COLUMN_KEYS, SKU_COLUMN_KEYS } from "../config/constants.js";
import { validateSkuFile } from "../utils/validators.js";

const normalizeHeader = (header) => String(header).toLowerCase().trim();

async function readRows(file) {
  const XLSX = globalThis.XLSX;
  if (!XLSX) {
    throw new Error("The spreadsheet library failed to load. Check your connection and reload the page.");
  }
  try {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    return XLSX.utils.sheet_to_json(sheet, { defval: "" });
  } catch {
    throw new Error("Could not read this file. Make sure it is a valid Excel or CSV file.");
  }
}

/**
 * @param {File} file
 * @returns {Promise<{sku: string, asin: string}[]>}
 * @throws {Error} with a user-presentable message
 */
export async function parseSkuFile(file) {
  const problem = validateSkuFile(file);
  if (problem) throw new Error(problem);

  const rows = await readRows(file);
  if (!rows.length) throw new Error("Uploaded file is empty.");

  const headers = Object.keys(rows[0]);
  const skuColumn = headers.find((header) => SKU_COLUMN_KEYS.includes(normalizeHeader(header)));
  if (!skuColumn) {
    throw new Error(`File must contain a SKU column. Found: ${headers.join(", ")}`);
  }
  const asinColumn = headers.find((header) => ASIN_COLUMN_KEYS.includes(normalizeHeader(header)));

  const skus = [];
  for (const row of rows) {
    const sku = String(row[skuColumn] || "").trim();
    if (!sku) continue;
    skus.push({ sku, asin: asinColumn ? String(row[asinColumn] || "").trim() : "" });
  }
  if (!skus.length) throw new Error("No SKU values were found in the SKU column.");
  return skus;
}
