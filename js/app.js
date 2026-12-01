import { $, h, text } from "./util.js";
import { icon } from "./icons.js";
import { S, hooks } from "./state.js";
import { KEYS } from "./config.js";
import { raw, settings, saveSettings, loadRef } from "./store.js";
import { ready } from "./db.js";
import { authed } from "./auth.js";
import { subscribe } from "./data.js";
import { toast, closeTop, sheetOpen } from "./ui.js";
import { applyAppearance } from "./theme.js";
import { renderToday } from "./today.js";
import { renderPogs, pogActions, focusSearch, openAdd } from "./pogs.js";
import { renderMap, mapFocus, mapPlace, mapKey, mapNeedsEscape } from "./map.js";
import { renderRef } from "./ref.js";
import { openPog, refreshDetail, setHash } from "./detail.js";
import { openSearch } from "./search.js";
import { openSettings, openShortcuts } from "./settings.js";

const TABS = [
  ["today", "Today", "today"],
  ["mpp", "MPP", "mpp"],
  ["inv", "Codes", "inv"],
  ["pogs", "POGs", "pogs"],
  ["map", "Map", "map"],
];
const TITLES = { today: "Today", mpp: "MPP", inv: "Inventory codes", pogs: "POGs", map: "Store map" };
const TAB_IDS = TABS.map((t) => t[0]);

let pendingHash = null;
let idleTimer = 0;
let hiddenAt = 0;

function buildNav() {
  const make = (cls) => TABS.map(([id, label, ic]) => h("button", { class: cls, type: "button", dataset: { tab: id }, "aria-label": label, onclick: () => go(id) }, icon(ic, 22), h("span", null, label)));
  $("sideNav").replaceChildren(...make("navbtn"));
  $("tabbar").replaceChildren(...make("tabbtn"));
}

function syncStatus() {
  const offline = !navigator.onLine;
  const label = offline ? "Offline" : S.pending ? "Syncing" : "Live";
  const kind = offline ? "off" : S.pending ? "sync" : "live";
  document.querySelectorAll(".sync").forEach((el) => {
    el.dataset.kind = kind;
    el.title = offline ? "Offline. Changes will sync when you reconnect." : S.pending ? "Saving changes" : "Connected to the shared list";
    el.querySelector("span").textContent = label;
  });
}

export function render() {
  if ($("app").hidden) return;
  const tab = S.tab;
  const view = $("view");
  $("title").textContent = TITLES[tab];
  document.querySelectorAll("[data-tab]").forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle("on", on);
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  view.dataset.tab = tab;
  $("topActions").replaceChildren(...(tab === "pogs" ? pogActions() : []));
  if (tab === "today") renderToday(view);
  else if (tab === "pogs") renderPogs(view);
  else if (tab === "map") renderMap(view);
  else renderRef(view, tab);
  refreshDetail();
  syncStatus();
}

function go(tab, opts = {}) {
  if (tab === "settings") return openSettings();
  if (!TAB_IDS.includes(tab)) return;
  const changed = S.tab !== tab;
  S.tab = tab;
  settings.tab = tab;
  saveSettings();
  if (!S.detailId) setHash(tab);
  render();
  if (changed) window.scrollTo(0, 0);
  if (tab === "map" && opts.focus) mapFocus(opts.focus);
}

function applyHash() {
  let raw = "";
  try { raw = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  const [a, ...rest] = raw.split("/");
  const b = rest.join("/");
  if (a === "add") { go("pogs"); openAdd(); return; }
  if (a === "pogs" && b) {
    go("pogs");
    if (S.loaded) openPog(b); else pendingHash = raw;
    return;
  }
  if (a === "map" && b) { go("map", { focus: b }); return; }
  if (TAB_IDS.includes(a)) go(a);
}

function idle() {
  clearTimeout(idleTimer);
  if (!S.emp || !settings.lockMins) return;
  idleTimer = setTimeout(() => lockApp("Locked after inactivity."), settings.lockMins * 60000);
}

function lockApp(msg = "", manual = false) {
  raw.del(KEYS.emp);
  lock(manual ? "" : msg);
}

function lock(msg = "") {
  if (S.unsub) { S.unsub(); S.unsub = null; }
  clearTimeout(idleTimer);
  while (closeTop());
  S.emp = "";
  S.pogs = [];
  S.loaded = false;
  S.detailId = null;
  S.pog.sel.clear();
  S.pog.selecting = false;
  document.body.classList.remove("map-full");
  $("app").hidden = true;
  $("lock").hidden = false;
  $("lockErr").hidden = !msg;
  $("lockErr").textContent = msg;
  $("empInput").value = "";
  $("empInput").focus();
}

async function unlock(value, persist) {
  const id = text(value).replaceAll("/", "");
  if (!id) return;
  const btn = $("unlockBtn");
  btn.disabled = true;
  let ok = false, err = "";
  try { ok = await authed(id); } catch (e) { err = e.message; }
  btn.disabled = false;
  if (err) return lock(err);
  if (!ok) { raw.del(KEYS.emp); return lock("Invalid or unauthorized Employee ID."); }
  if (!ready) return lock("Couldn't load Firebase. Check your connection and reload.");
  S.emp = id;
  if (persist) raw.set(KEYS.emp, id);
  $("lock").hidden = true;
  $("app").hidden = false;
  $("empInput").value = "";
  applyAppearance();
  if (S.unsub) S.unsub();
  S.unsub = subscribe(
    () => {
      render();
      if (pendingHash && S.loaded) {
        const target = pendingHash.split("/").slice(1).join("/");
        pendingHash = null;
        openPog(target);
      }
    },
    () => { toast("Can't reach the shared POG list. Showing saved data."); },
  );
  idle();
  applyHash();
  render();
}

function typing(e) {
  const t = e.target;
  return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

function onKey(e) {
  if ($("app").hidden) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (!sheetOpen()) openSearch();
    return;
  }
  if (e.key === "Escape") {
    if (closeTop()) { e.preventDefault(); return; }
    if (S.tab === "map" && mapNeedsEscape()) mapKey(e);
    return;
  }
  if (sheetOpen() || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/") {
    e.preventDefault();
    if (S.tab === "pogs") focusSearch(); else openSearch();
    return;
  }
  if (e.key === "?") { openShortcuts(); return; }
  if (/^[1-5]$/.test(e.key)) { go(TAB_IDS[Number(e.key) - 1]); return; }
  if (S.tab === "pogs" && (e.key === "n" || e.key === "N")) { e.preventDefault(); openAdd(); return; }
  if (S.tab === "map") mapKey(e);
}

hooks.render = render;
hooks.go = go;
hooks.lock = lockApp;
hooks.idle = idle;
hooks.placeOnMap = mapPlace;

applyAppearance();
const ref = loadRef();
S.mpp = ref.mpp;
S.inv = ref.inv;
S.tab = TAB_IDS.includes(settings.tab) ? settings.tab : "today";
buildNav();

$("searchBtn").append(icon("search", 20));
$("gearBtn").append(icon("sliders", 20));
$("sideSearchIc").append(icon("search", 18));
$("sideGearIc").append(icon("sliders", 18));
$("lockForm").addEventListener("submit", (e) => { e.preventDefault(); unlock($("empInput").value, true); });
$("searchBtn").addEventListener("click", openSearch);
$("gearBtn").addEventListener("click", openSettings);
$("sideSearch").addEventListener("click", openSearch);
$("sideGear").addEventListener("click", openSettings);
document.addEventListener("keydown", onKey);
window.addEventListener("hashchange", applyHash);
window.addEventListener("online", syncStatus);
window.addEventListener("offline", syncStatus);
["pointerdown", "keydown", "touchstart"].forEach((ev) => window.addEventListener(ev, idle, { passive: true, capture: true }));
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (S.emp && settings.lockMins && hiddenAt && Date.now() - hiddenAt > settings.lockMins * 60000) lockApp("Locked after inactivity.");
  hiddenAt = 0;
});
["(min-width: 760px)", "(min-width: 1100px)"].forEach((q) => window.matchMedia(q).addEventListener("change", render));
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyAppearance);

if ("serviceWorker" in navigator) {
  const had = !!navigator.serviceWorker.controller;
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (had) {
      const box = $("update");
      box.hidden = false;
      $("updateBtn").onclick = () => location.reload();
    }
  });
}

const saved = text(raw.get(KEYS.emp));
if (saved) unlock(saved, false); else lock();
