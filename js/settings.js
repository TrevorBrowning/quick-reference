import { h, clamp } from "./util.js";
import { icon } from "./icons.js";
import { S, hooks } from "./state.js";
import { settings, saveSettings, clearRef } from "./store.js";
import { openSheet, ask, toast, seg, row } from "./ui.js";
import { applyAppearance } from "./theme.js";
import { importRefFile, exportRef } from "./ref.js";
import { importPogFile, exportCSV, downloadBackup } from "./importer.js";
import { saveMapFiles } from "./mapdata.js";
import { errText } from "./util.js";

export const VERSION = "2.0";

const ACCENTS = [["teal", "#0f8b8d"], ["blue", "#2563eb"], ["violet", "#6d4aff"], ["orange", "#c2570c"], ["rose", "#d12c5c"]];

const SHORTCUTS = [
  ["Ctrl or Cmd + K", "Search everything"],
  ["/", "Search the current list"],
  ["1 to 5", "Switch tabs"],
  ["N", "Add a POG (POG tab)"],
  ["?", "Show this list"],
  ["Esc", "Close a window, or step back on the map"],
  ["Arrow keys", "Pan the map"],
  ["+ and -", "Zoom the map"],
  ["0", "Fit the whole map"],
  ["F", "Map full screen"],
  ["R", "Show or hide the walk route"],
  ["L", "Show or hide map labels"],
  ["N and P", "Next and previous route stop (map)"],
];

export function openShortcuts() {
  openSheet({
    title: "Keyboard shortcuts",
    small: true,
    body: h("dl", { class: "keys" }, SHORTCUTS.map(([k, d]) => [h("dt", null, h("kbd", null, k)), h("dd", null, d)])),
  });
}

function group(title, ...kids) {
  return h("section", { class: "setgroup" }, h("h3", null, title), ...kids);
}

function numberInput(value, min, max, onSet) {
  const input = h("input", { type: "number", min, max, value, inputmode: "numeric", class: "narrow" });
  input.addEventListener("change", () => {
    const v = clamp(Math.round(Number(input.value) || min), min, max);
    onSet(v);
    input.value = String(v);
  });
  return input;
}

export function openSettings() {
  const refFile = h("input", { type: "file", accept: ".json,application/json", hidden: true });
  const pogFile = h("input", { type: "file", accept: ".json,.csv,application/json,text/csv", hidden: true });
  const mapFile = h("input", { type: "file", accept: ".json,.webp,.png,.jpg,.jpeg,application/json,image/*", multiple: true, hidden: true });

  const safe = (fn) => async (e) => {
    const f = e.target.files[0];
    const all = [...e.target.files];
    e.target.value = "";
    if (!f) return;
    try { await fn(f, all); } catch (err) { toast(err.message || "Couldn't read that file."); }
  };
  refFile.addEventListener("change", safe((f) => importRefFile(f)));
  pogFile.addEventListener("change", safe((f) => importPogFile(f)));
  mapFile.addEventListener("change", safe(async (_f, all) => {
    const json = all.find((f) => /\.json$/i.test(f.name));
    const img = all.find((f) => /^image\//.test(f.type) || /\.(webp|png|jpe?g)$/i.test(f.name));
    if (!json || !img) return toast("Pick map.json and the map image together.");
    toast("Uploading map");
    try {
      if (await saveMapFiles(json, img)) { toast("Map saved to Firebase"); hooks.render(); }
    } catch (err) {
      toast("Couldn't upload the map: " + errText(err));
    }
  }));

  const account = group(
    "Account",
    row("Signed in", `Employee #${S.emp}`, h("button", { class: "btn small", type: "button", onclick: () => { api.close(); hooks.lock("", true); } }, icon("lock", 14), "Lock app")),
  );

  const appearance = group(
    "Appearance",
    row("Theme", null, seg([["system", "System"], ["light", "Light"], ["dark", "Dark"]], settings.theme, (v) => { settings.theme = v; saveSettings(); applyAppearance(); })),
    row("Accent color", null, h("div", { class: "swatches" }, ACCENTS.map(([k, c]) => h("button", { class: "swatch" + (settings.accent === k ? " on" : ""), type: "button", "aria-label": k, "aria-pressed": String(settings.accent === k), style: { background: c }, onclick: (e) => { settings.accent = k; saveSettings(); applyAppearance(); e.currentTarget.parentNode.querySelectorAll(".swatch").forEach((b) => { const on = b === e.currentTarget; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }); } })))),
    row("Text size", null, seg([["s", "Small"], ["m", "Medium"], ["l", "Large"]], settings.text, (v) => { settings.text = v; saveSettings(); applyAppearance(); })),
    row("Density", null, seg([["comfy", "Roomy"], ["compact", "Compact"]], settings.density, (v) => { settings.density = v; saveSettings(); applyAppearance(); })),
  );

  const greenIn = numberInput(settings.green, 1, 180, (v) => { settings.green = v; if (settings.amber <= v) { settings.amber = v + 1; amberIn.value = String(v + 1); } saveSettings(); hooks.render(); });
  const amberIn = numberInput(settings.amber, 2, 365, (v) => { if (v <= settings.green) v = settings.green + 1; settings.amber = v; amberIn.value = String(v); saveSettings(); hooks.render(); });
  const goalIn = numberInput(settings.goal, 1, 200, (v) => { settings.goal = v; saveSettings(); hooks.render(); });
  const lockSel = h("select", { "aria-label": "Auto-lock", onchange: (e) => { settings.lockMins = Number(e.target.value); saveSettings(); hooks.idle(); } }, [[0, "Never"], [5, "5 minutes"], [15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"]].map(([v, l]) => h("option", { value: v, selected: settings.lockMins === v }, l)));
  const tracking = group(
    "Tracking",
    row("Current for", "Days after an update that a POG counts as current", greenIn),
    row("Overdue after", "Days before a POG turns overdue", amberIn),
    row("Weekly goal", "POGs to update each week", goalIn),
    row("Auto-lock", "Ask for your Employee ID after being away", lockSel),
  );

  const dataBtn = (ic, label, sub, fn) => h("button", { class: "tool", type: "button", onclick: fn }, icon(ic, 20), h("span", null, h("b", null, label), h("small", null, sub)));
  const data = group(
    "Data",
    dataBtn("upload", "Import MPP and codes", "Merge or replace from a JSON file", () => refFile.click()),
    dataBtn("download", "Download MPP and codes", "Your reference lists as JSON", () => exportRef()),
    dataBtn("upload", "Import POGs", "JSON backup or CSV, merged into the list", () => pogFile.click()),
    dataBtn("download", "Download POG backup", "Everything in the list, as JSON", () => downloadBackup()),
    dataBtn("download", "Export POGs as CSV", "For a spreadsheet", () => exportCSV(S.pogs)),
    dataBtn("map", "Upload store map", "Pick map.json and the image together", () => mapFile.click()),
    dataBtn("trash", "Clear local MPP and codes", "Removes them from this device only", async () => {
      if (await ask({ title: "Clear local data", message: "Remove the MPP and inventory code lists from this device?", ok: "Clear", danger: true })) {
        clearRef();
        S.mpp = [];
        S.inv = [];
        hooks.render();
        toast("Local data cleared");
      }
    }),
    refFile,
    pogFile,
    mapFile,
  );

  const help = group("Help", dataBtn("keyboard", "Keyboard shortcuts", "For laptops", () => openShortcuts()), h("p", { class: "muted small pad" }, `Quick Reference ${VERSION}`));

  const api = openSheet({ title: "Settings", wide: true, body: h("div", { class: "settings" }, account, appearance, tracking, data, help) });
}
