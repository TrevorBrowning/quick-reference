import { KEYS } from "./config.js";

export const raw = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

export function getJSON(k, fallback = null) {
  const r = raw.get(k);
  if (r === null) return fallback;
  try { return JSON.parse(r); } catch { return fallback; }
}

export const setJSON = (k, v) => raw.set(k, JSON.stringify(v));

export const DEFAULTS = {
  tab: "today",
  theme: "system",
  accent: "teal",
  text: "m",
  density: "comfy",
  green: 30,
  amber: 60,
  goal: 10,
  lockMins: 0,
  layout: "auto",
  pogFilter: "all",
  sort: "attention",
  group: "none",
  mapMode: "status",
  mapView: "heat",
  mapFilter: "all",
  labels: false,
  route: false,
  mapPos: null,
  plan: [],
  fav: { mpp: [], inv: [] },
  recents: { mpp: [], inv: [] },
  refNotes: {},
  refSort: { mpp: "num", inv: "num" },
};

const saved = getJSON(KEYS.settings, {});
export const settings = { ...DEFAULTS, ...(saved && typeof saved === "object" ? saved : {}) };
settings.fav = { ...DEFAULTS.fav, ...(settings.fav || {}) };
settings.recents = { ...DEFAULTS.recents, ...(settings.recents || {}) };
settings.refSort = { ...DEFAULTS.refSort, ...(settings.refSort || {}) };
if (!Array.isArray(settings.plan)) settings.plan = [];
if (!settings.refNotes || typeof settings.refNotes !== "object") settings.refNotes = {};
if (!(saved && saved.goal)) {
  const og = Number(raw.get(KEYS.oldGoal));
  if (og > 0) settings.goal = og;
}

export const saveSettings = () => setJSON(KEYS.settings, settings);

export function loadRef() {
  const d = getJSON(KEYS.data, null);
  if (!d || !Array.isArray(d.mpp) || !Array.isArray(d.inventoryCodes)) return { mpp: [], inv: [] };
  return { mpp: d.mpp, inv: d.inventoryCodes };
}

export const saveRef = (mpp, inv) => setJSON(KEYS.data, { mpp, inventoryCodes: inv });
export const clearRef = () => raw.del(KEYS.data);
