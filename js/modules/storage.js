// Thin wrapper over localStorage. Failures (private mode, quota, corrupt JSON) never throw.
import { STORAGE_KEYS } from "../config/constants.js";

export function loadBatches() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.batches) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** @returns {boolean} whether the write succeeded */
export function saveBatches(batches) {
  try {
    localStorage.setItem(STORAGE_KEYS.batches, JSON.stringify(batches));
    return true;
  } catch (error) {
    console.warn("Could not save audit history:", error);
    return false;
  }
}

export function loadExtensionId() {
  try {
    return localStorage.getItem(STORAGE_KEYS.extensionId) || "";
  } catch {
    return "";
  }
}

export function saveExtensionId(id) {
  try {
    localStorage.setItem(STORAGE_KEYS.extensionId, id);
  } catch {
    /* non-critical */
  }
}
