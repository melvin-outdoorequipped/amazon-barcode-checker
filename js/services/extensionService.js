// All communication with the Chrome extension bridge lives here.
import { EXTENSION_ACTIONS } from "../config/constants.js";

export class ExtensionError extends Error {
  /** @param {"NO_ID"|"NO_CHROME"|"UNREACHABLE"|"REJECTED"} code */
  constructor(message, code) {
    super(message);
    this.name = "ExtensionError";
    this.code = code;
  }
}

let extensionId = "";

export const setExtensionId = (id) => {
  extensionId = id.trim();
};

function send(payload) {
  return new Promise((resolve, reject) => {
    if (!extensionId) {
      reject(new ExtensionError("Enter the extension ID first.", "NO_ID"));
      return;
    }
    const runtime = globalThis.chrome?.runtime;
    if (!runtime?.sendMessage) {
      reject(new ExtensionError("Open this page in Chrome to connect to the extension.", "NO_CHROME"));
      return;
    }
    try {
      runtime.sendMessage(extensionId, payload, (response) => {
        const lastError = globalThis.chrome.runtime.lastError;
        if (lastError) {
          reject(new ExtensionError(lastError.message, "UNREACHABLE"));
          return;
        }
        resolve(response);
      });
    } catch (error) {
      reject(new ExtensionError(error.message, "UNREACHABLE"));
    }
  });
}

export const ping = () => send({ action: EXTENSION_ACTIONS.ping });

export async function startBatch({ skus, delaySec, workers }) {
  const response = await send({ action: EXTENSION_ACTIONS.start, skus, delaySec, workers });
  if (!response?.ok) {
    throw new ExtensionError(response?.error || "Could not start the batch in the extension.", "REJECTED");
  }
  return response;
}

export async function togglePause() {
  const response = await send({ action: EXTENSION_ACTIONS.pauseToggle });
  if (!response?.ok) {
    throw new ExtensionError(response?.error || "The extension could not change the pause state.", "REJECTED");
  }
  return response;
}

export const stopBatch = () => send({ action: EXTENSION_ACTIONS.stop });

export const getProgress = () => send({ action: EXTENSION_ACTIONS.progress });
