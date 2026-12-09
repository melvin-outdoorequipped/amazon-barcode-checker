// Extension pairing control and the setup guide dialog in the navbar.
import { byId, toggleLoading } from "../utils/helpers.js";
import { CONNECTION_STATE } from "../config/constants.js";
import { loadExtensionId, saveExtensionId } from "../modules/storage.js";
import { ping, setExtensionId } from "../services/extensionService.js";
import { isValidExtensionId } from "../utils/validators.js";
import { notifyError, notifyInfo, notifySuccess } from "./notifications.js";
import { openDialog, wireDialog } from "./dialogs.js";

const LABELS = {
  [CONNECTION_STATE.disconnected]: "Disconnected",
  [CONNECTION_STATE.connecting]: "Connecting…",
  [CONNECTION_STATE.connected]: "Connected",
  [CONNECTION_STATE.error]: "Error",
};

const MANIFEST_HELP =
  "Make sure this site's address is listed under externally_connectable in the extension's manifest.json and that you reloaded the extension in chrome://extensions.";

const dom = {};
let onConnected = null;

function setState(state, detail) {
  dom.pill.dataset.state = state;
  dom.pillText.textContent = LABELS[state];
  dom.pill.title = detail || "";
  dom.connect.disabled = state === CONNECTION_STATE.connecting;
  toggleLoading(dom.connect, state === CONNECTION_STATE.connecting);
  dom.connectLabel.textContent = state === CONNECTION_STATE.connected ? "Re-pair" : "Pair";
}

/** @param {{silent: boolean}} options silent attempts (page load) never show toasts */
async function connect({ silent }) {
  const id = dom.input.value.trim();

  if (!id) {
    setState(CONNECTION_STATE.disconnected, "Enter your extension ID to connect.");
    if (!silent) notifyInfo("Paste the extension ID from the extension's popup first.");
    return;
  }
  if (!isValidExtensionId(id)) {
    const message = "Extension IDs are 32 letters (a–p). Copy it again from the extension's popup.";
    setState(CONNECTION_STATE.error, message);
    if (!silent) notifyError(message, "Invalid extension ID");
    return;
  }

  setExtensionId(id);
  saveExtensionId(id);
  setState(CONNECTION_STATE.connecting);

  try {
    const response = await ping();
    if (!response?.ok) throw Object.assign(new Error("The extension did not confirm the connection."), { code: "REJECTED" });
    setState(CONNECTION_STATE.connected, "Chrome extension is reachable.");
    if (!silent) notifySuccess("Chrome extension connected.");
    onConnected?.();
  } catch (error) {
    setState(CONNECTION_STATE.error, error.message);
    if (silent) return;
    const advice = error.code === "UNREACHABLE" ? ` ${MANIFEST_HELP}` : "";
    notifyError(`${error.message}${advice}`, "Connection failed");
  }
}

/** @param {{onConnected?: () => void}} handlers */
export function initConnectionStatus(handlers = {}) {
  onConnected = handlers.onConnected ?? null;
  Object.assign(dom, {
    input: byId("extIdInput"),
    connect: byId("btnConnect"),
    connectLabel: byId("btnConnectLabel"),
    pill: byId("connStatus"),
    pillText: byId("connStatusText"),
    help: byId("btnHelpInstall"),
    guide: byId("installModal"),
    guideClose: byId("installCloseBtn"),
  });

  dom.input.value = loadExtensionId();
  dom.connect.addEventListener("click", () => connect({ silent: false }));
  dom.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") connect({ silent: false });
  });

  wireDialog(dom.guide);
  dom.help.addEventListener("click", () => openDialog(dom.guide));
  dom.guideClose.addEventListener("click", () => dom.guide.close());

  setState(CONNECTION_STATE.disconnected);
  if (dom.input.value.trim()) connect({ silent: true });
}
