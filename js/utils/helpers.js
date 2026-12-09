// Small DOM and event helpers shared across modules.

export const byId = (id) => document.getElementById(id);

/**
 * Create a DOM element. Text is always assigned through textContent, so values
 * coming from spreadsheets or the extension can never be interpreted as HTML.
 */
export function el(tag, { className, text, attrs, dataset, on } = {}, children = []) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (attrs) {
    for (const [name, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      node.setAttribute(name, value === true ? "" : value);
    }
  }
  if (dataset) Object.assign(node.dataset, dataset);
  if (on) {
    for (const [eventName, handler] of Object.entries(on)) node.addEventListener(eventName, handler);
  }
  for (const child of [].concat(children)) {
    if (child) node.append(child);
  }
  return node;
}

/** Minimal publish/subscribe used by the state modules. */
export function createEmitter() {
  const listeners = new Set();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(payload) {
      for (const listener of [...listeners]) listener(payload);
    },
  };
}

export function toggleLoading(button, isLoading) {
  button.classList.toggle("is-loading", isLoading);
  button.setAttribute("aria-busy", String(isLoading));
}
