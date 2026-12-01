import { $, h } from "./util.js";
import { icon } from "./icons.js";

const stack = [];
let toastTimer;

export function toast(msg, undo) {
  const box = $("toast");
  $("toastMsg").textContent = msg;
  const btn = $("toastUndo");
  btn.hidden = !undo;
  btn.onclick = () => {
    box.hidden = true;
    if (undo) undo();
  };
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, undo ? 7000 : 3400);
}

export function openSheet({ title, body, wide = false, small = false, onClose }) {
  const opener = document.activeElement;
  const scrim = h("div", { class: "scrim" });
  const bodyEl = h("div", { class: "sheet-body" }, body);
  const titleEl = h("h2", null, title);
  const closeBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Close" }, icon("x", 18));
  const panel = h(
    "section",
    { class: "sheet" + (wide ? " wide" : "") + (small ? " small" : ""), role: "dialog", "aria-modal": "true", "aria-label": title, tabindex: "-1" },
    h("header", { class: "sheet-head" }, titleEl, closeBtn),
    bodyEl,
  );
  const layer = h("div", { class: "layer" }, scrim, panel);
  let closed = false;
  const api = {
    body: bodyEl,
    setBody(node) { bodyEl.replaceChildren(node); },
    setTitle(t) { titleEl.textContent = t; },
    close() {
      if (closed) return;
      closed = true;
      const i = stack.indexOf(api);
      if (i >= 0) stack.splice(i, 1);
      layer.remove();
      if (!stack.length) document.body.classList.remove("modal");
      if (onClose) onClose();
      if (opener && opener.isConnected && typeof opener.focus === "function") opener.focus({ preventScroll: true });
    },
  };
  scrim.addEventListener("click", () => api.close());
  closeBtn.addEventListener("click", () => api.close());
  $("layers").append(layer);
  stack.push(api);
  document.body.classList.add("modal");
  panel.focus({ preventScroll: true });
  return api;
}

export function closeTop() {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

export const sheetOpen = () => stack.length > 0;

export function ask({ title, message, ok = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      sheet.close();
      resolve(v);
    };
    const sheet = openSheet({
      title,
      small: true,
      onClose: () => finish(false),
      body: h(
        "div",
        { class: "ask" },
        h("p", null, message),
        h(
          "div",
          { class: "row" },
          h("button", { class: "btn", type: "button", onclick: () => finish(false) }, "Cancel"),
          h("button", { class: "btn " + (danger ? "danger" : "primary"), type: "button", onclick: () => finish(true) }, ok),
        ),
      ),
    });
  });
}

export function setSeg(box, value) {
  box.querySelectorAll("button").forEach((b) => {
    const on = b.dataset.v === String(value);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  });
}

export function seg(options, value, onChange) {
  const box = h("div", { class: "seg", role: "group" });
  options.forEach(([v, label]) => {
    box.append(h("button", { type: "button", dataset: { v: String(v) }, onclick: () => { setSeg(box, v); onChange(v); } }, label));
  });
  setSeg(box, value);
  return box;
}

export const field = (label, control, hint) => h("label", { class: "field" }, h("span", null, label), control, hint ? h("small", null, hint) : null);

export function row(title, sub, control) {
  return h("div", { class: "setrow" }, h("div", { class: "setrow-text" }, h("b", null, title), sub ? h("small", null, sub) : null), control);
}

export const empty = (title, msg, action) => h("div", { class: "empty" }, h("b", null, title), msg ? h("p", null, msg) : null, action || null);

export const pill = (kind, label) => h("span", { class: `pill ${kind}` }, label);

export const setCount = (t) => { $("count").textContent = t; };
