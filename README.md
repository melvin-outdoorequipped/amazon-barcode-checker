# Amazon Barcode Checker

A static web app that audits whether SKUs use a **Manufacturer** or **Amazon** barcode in Seller Central. It talks to a companion Chrome extension that performs the read-only checks while you are signed in to Seller Central. There is no build step and no server.

## Run locally

The app uses native ES modules, which browsers will not load from `file://`. Serve the folder over HTTP:

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

The page must be opened in **Chrome** with the extension installed and paired (see the in-app *Setup Guide*). The origin you serve from (for example `http://localhost:8080/*` or `https://<username>.github.io/*`) must be listed under `externally_connectable` in the extension's `manifest.json`.

## Deploy

Push the folder to GitHub and enable **Pages** for the branch root. Keep `amazon-barcode-checker.zip` next to `index.html` so the *Download Extension* button works.

## Project structure

```text
index.html                  Page shell (semantic markup, native <dialog>s, toast region)
css/
  variables.css             Design tokens: colour, type, spacing, radius, shadow, motion, z-index
  main.css                  Reset and base elements
  utilities.css             sr-only, mono, num helpers
  layout.css                Navbar, shell, two-column workspace
  components.css            Panels, buttons, tags, badges, toasts, empty states
  dashboard.css             KPI cards and the progress panel
  forms.css                 Inputs, drop zone, extension pairing control
  tables.css                History table and results table
  modals.css                Dialogs, setup guide, confirmation dialog
  responsive.css            Breakpoints
js/
  app.js                    Entry point: wires modules together
  config/constants.js       Storage keys, extension actions, statuses, limits
  services/
    extensionService.js     Every message to the Chrome extension
  modules/                  Logic with no (or minimal) DOM access
    storage.js              localStorage access
    skuParser.js            Pasted-text parsing and de-duplication
    fileProcessor.js        Excel / CSV import (SheetJS)
    auditHistory.js         Batch list, persistence, change events
    batchManager.js         Start / pause / stop, applying progress
    progressTracker.js      Polling loop
    statistics.js           KPI, progress and result calculations
    exportService.js        XLSX export
  ui/                       Rendering and DOM events
    dashboard.js            KPI strip
    progressPanel.js        Live progress
    auditForm.js            SKU input, file import, controls
    auditTable.js           History table, search, filter, row actions
    inspectionModal.js      Per-SKU results
    connectionStatus.js     Extension pairing and setup guide
    notifications.js        Toasts
    dialogs.js              Dialog helpers and confirmation dialog
  utils/                    formatters, validators, DOM helpers
```

Dependencies flow one way: `ui` → `modules` → `services` / `config`. Only `app.js` connects UI pieces to each other.

## Extension contract

Messages are sent with `chrome.runtime.sendMessage(extensionId, payload)`.

| Action          | Payload                          | Expected response                      |
| --------------- | -------------------------------- | -------------------------------------- |
| `PING`          | none                             | `{ ok: true }`                         |
| `START_BATCH`   | `{ skus, delaySec, workers }`    | `{ ok: true }` or `{ ok: false, error }` |
| `PAUSE_TOGGLE`  | none                             | `{ ok: true, paused: boolean }`        |
| `STOP`          | none                             | any                                    |
| `GET_PROGRESS`  | none                             | `{ ok: true, running: boolean, results: Result[] }` |

`skus` is `{ sku, asin }[]`. Each result uses the fields `sku`, `asin`, `barcode_type` (`Manufacturer` / `Amazon` / `Unknown`), `ui_state`, `raw_value`, `selected_option`, `confirmed_selection`, `reason`, `status` (`Success` or an error state), `error` and `checked_at`.

## Data

Audit history is stored in the browser under `fba_checker_batches_v1` and the extension ID under `fba_ext_id`. Nothing is sent to any server other than the paired extension.
