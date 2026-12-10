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

export function formatDuration(ms) {
  const totalSec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) return `${mins}m ${secs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m ${secs}s`;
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
