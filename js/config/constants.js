// Central configuration. Values here must stay in sync with the Chrome extension.

export const STORAGE_KEYS = Object.freeze({
  batches: "fba_checker_batches_v1",
  extensionId: "fba_ext_id",
});

// Message actions understood by the extension bridge
export const EXTENSION_ACTIONS = Object.freeze({
  ping: "PING",
  start: "START_BATCH",
  pauseToggle: "PAUSE_TOGGLE",
  stop: "STOP",
  progress: "GET_PROGRESS",
});

export const BATCH_STATUS = Object.freeze({
  running: "Running",
  completed: "Completed",
  stopped: "Stopped",
});

export const BARCODE_TYPE = Object.freeze({
  manufacturer: "Manufacturer",
  amazon: "Amazon",
  unknown: "Unknown",
});

export const RESULT_STATUS_SUCCESS = "Success";

export const CONNECTION_STATE = Object.freeze({
  disconnected: "disconnected",
  connecting: "connecting",
  connected: "connected",
  error: "error",
});

export const POLL_INTERVAL_MS = 600;
// Consecutive failed polls before the UI warns that contact with the extension was lost
export const MAX_POLL_FAILURES = 5;

export const DEFAULT_DELAY_SEC = 8;
export const DEFAULT_WORKERS = 1;

export const FILE_LIMITS = Object.freeze({
  extensions: [".xlsx", ".xls", ".csv"],
  maxBytes: 10 * 1024 * 1024,
});

export const FILE_PROMPT = "Click to attach Excel (.xlsx) or CSV file";
export const FILE_HINT = "or drag and drop here";

// Header names (case-insensitive) recognised in uploaded spreadsheets
export const SKU_COLUMN_KEYS = ["sku", "seller sku", "seller-sku", "merchant sku", "msku"];
export const ASIN_COLUMN_KEYS = ["asin", "asin1", "asin 1"];

// Chrome extension IDs are 32 characters in the range a-p
export const EXTENSION_ID_PATTERN = /^[a-p]{32}$/;
