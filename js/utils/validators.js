import { EXTENSION_ID_PATTERN, FILE_LIMITS } from "../config/constants.js";

/** Returns an error message for an unusable upload, or null when the file is acceptable. */
export function validateSkuFile(file) {
  const name = file.name.toLowerCase();
  if (!FILE_LIMITS.extensions.some((extension) => name.endsWith(extension))) {
    return `Unsupported file type. Attach one of: ${FILE_LIMITS.extensions.join(", ")}.`;
  }
  if (file.size === 0) return "The selected file is empty.";
  if (file.size > FILE_LIMITS.maxBytes) {
    return `File is too large. The limit is ${FILE_LIMITS.maxBytes / (1024 * 1024)} MB.`;
  }
  return null;
}

export const isValidExtensionId = (id) => EXTENSION_ID_PATTERN.test(id);
