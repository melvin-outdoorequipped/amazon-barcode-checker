import { BATCH_STATUS } from "../config/constants.js";

export const formatNumber = (value) => Number(value || 0).toLocaleString("en-US");

export const pluralize = (count, singular, plural = `${singular}s`) =>
  count === 1 ? singular : plural;

export function formatTimestamp(date = new Date()) {
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export const generateBatchId = () => `AUD-${Math.floor(10000 + Math.random() * 90000)}`;

/** Remove characters that are invalid in file names on common operating systems. */
export function toSafeFilename(name) {
  return String(name).replace(/[\\/:*?"<>|]+/g, "-").trim() || "audit";
}

/** Maps a status label to its tag modifier class. */
export function statusTagClass(label) {
  switch (label) {
    case BATCH_STATUS.running:
      return "tag-running";
    case BATCH_STATUS.completed:
      return "tag-completed";
    case BATCH_STATUS.stopped:
      return "tag-stopped";
    case "Paused":
    case "Stopping":
      return "tag-paused";
    default:
      return "tag-idle";
  }
}
