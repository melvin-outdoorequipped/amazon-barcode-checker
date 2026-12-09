/**
 * Parse pasted text into unique SKU rows. SKUs may be separated by new lines,
 * commas, semicolons or tabs. Duplicates are removed case-insensitively.
 * @returns {{sku: string, asin: string}[]}
 */
export function parseSkuText(raw) {
  const seen = new Set();
  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    for (const token of line.replace(/\t/g, ",").replace(/;/g, ",").split(",")) {
      const sku = token.trim();
      const key = sku.toLowerCase();
      if (!sku || seen.has(key)) continue;
      seen.add(key);
      rows.push({ sku, asin: "" });
    }
  }
  return rows;
}

/** Pasted SKUs take priority over an attached file. */
export const resolveSkus = (pastedRows, fileRows) => (pastedRows.length ? pastedRows : fileRows);
