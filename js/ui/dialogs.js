// Shared behaviour for native <dialog> elements, plus a promise-based confirmation dialog.
import { byId } from "../utils/helpers.js";

/**
 * Closes a dialog when its backdrop is clicked. Escape and focus trapping come
 * from the native modal dialog. The press must also start on the backdrop, so
 * dragging a text selection out of the dialog does not dismiss it.
 */
export function wireDialog(dialog) {
  let pressStartedOnBackdrop = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressStartedOnBackdrop = event.target === dialog;
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog && pressStartedOnBackdrop) dialog.close();
  });
}

export function openDialog(dialog) {
  if (!dialog.open) dialog.showModal();
}

let confirmWired = false;

/**
 * @param {object} options
 * @param {string} options.title
 * @param {string} options.message
 * @param {string} [options.confirmLabel]
 * @param {"primary"|"danger"} [options.tone]
 * @returns {Promise<boolean>} true when the user confirmed
 */
export function confirmDialog({ title, message, confirmLabel = "Confirm", tone = "primary" }) {
  const dialog = byId("confirmDialog");
  const accept = byId("confirmAccept");
  if (!confirmWired) {
    wireDialog(dialog);
    confirmWired = true;
  }

  byId("confirmTitle").textContent = title;
  byId("confirmMessage").textContent = message;
  accept.textContent = confirmLabel;
  accept.className = `btn ${tone === "danger" ? "btn-danger" : "btn-primary"}`;
  dialog.returnValue = "";

  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
    openDialog(dialog);
  });
}
