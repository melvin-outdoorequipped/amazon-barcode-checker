// Toast notifications. The region is a popover so toasts stay visible above open dialogs.
import { byId, el } from "../utils/helpers.js";

const MAX_TOASTS = 4;
const DEFAULT_DURATION_MS = { info: 4000, success: 4000, error: 8000 };
const EXIT_TRANSITION_MS = 250;

function showRegion(region) {
  try {
    // Re-showing moves the popover above any dialog opened since the last toast
    if (region.matches(":popover-open")) region.hidePopover();
    region.showPopover();
  } catch {
    /* Popover API unsupported: the fixed-position fallback still works */
  }
}

function hideRegionIfEmpty(region) {
  if (region.childElementCount) return;
  try {
    region.hidePopover();
  } catch {
    /* ignore */
  }
}

function dismiss(toast, region) {
  if (!toast.isConnected) return;
  toast.classList.remove("is-visible");
  setTimeout(() => {
    toast.remove();
    hideRegionIfEmpty(region);
  }, EXIT_TRANSITION_MS);
}

export function notify({ type = "info", title = "", message, duration }) {
  const region = byId("toastRegion");
  while (region.childElementCount >= MAX_TOASTS) region.firstElementChild.remove();

  const toast = el("div", {
    className: `toast toast-${type}`,
    attrs: { role: type === "error" ? "alert" : "status" },
  }, [
    el("div", { className: "toast-body" }, [
      title && el("div", { className: "toast-title", text: title }),
      el("div", { className: "toast-message", text: message }),
    ]),
    el("button", {
      className: "toast-close",
      text: "×",
      attrs: { type: "button", "aria-label": "Dismiss notification" },
      on: { click: () => dismiss(toast, region) },
    }),
  ]);

  region.append(toast);
  showRegion(region);
  requestAnimationFrame(() => toast.classList.add("is-visible"));
  setTimeout(() => dismiss(toast, region), duration ?? DEFAULT_DURATION_MS[type]);
}

export const notifyInfo = (message, title) => notify({ type: "info", title, message });
export const notifySuccess = (message, title) => notify({ type: "success", title, message });
export const notifyError = (message, title) => notify({ type: "error", title, message });
