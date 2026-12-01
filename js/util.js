export const $ = (id) => document.getElementById(id);
export const text = (v) => String(v ?? "").trim();
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const pad = (n) => String(n).padStart(2, "0");
export const plural = (n, one, many = one + "s") =>
  `${n} ${n === 1 ? one : many}`;
export const stop = (fn) => (e) => {
  e.stopPropagation();
  fn(e);
};
export const buzz = (ms = 12) => {
  try {
    navigator.vibrate && navigator.vibrate(ms);
  } catch {}
};
export const errText = (e) =>
  e && e.code === "permission-denied"
    ? "Firebase rules blocked this change. Check your Firestore rules."
    : (e && e.message) || "Something went wrong.";

const SVG_TAGS = new Set([
  "svg",
  "g",
  "circle",
  "rect",
  "path",
  "line",
  "polyline",
  "polygon",
  "text",
  "defs",
  "filter",
  "feGaussianBlur",
]);
const PROPS = new Set([
  "value",
  "checked",
  "disabled",
  "hidden",
  "selected",
  "indeterminate",
  "readOnly",
]);

function add(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function h(tag, props, ...kids) {
  const svg = SVG_TAGS.has(tag);
  const el = svg
    ? document.createElementNS("http://www.w3.org/2000/svg", tag)
    : document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") el.setAttribute("class", v);
      else if (k === "style" && typeof v === "object")
        Object.assign(el.style, v);
      else if (k === "dataset") Object.assign(el.dataset, v);
      else if (k.startsWith("on") && typeof v === "function")
        el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (!svg && PROPS.has(k)) el[k] = v;
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  add(el, kids);
  return el;
}

export const toStr = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => toStr(new Date());

export function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(s));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return Number.isNaN(d.getTime()) || d.getMonth() !== +m[2] - 1 ? null : d;
}

export function rawDays(s) {
  const d = parseDate(s);
  return d ? Math.round((parseDate(todayStr()) - d) / 864e5) : null;
}

export function daysAgo(s) {
  const n = rawDays(s);
  return n === null ? null : Math.max(0, n);
}

export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toStr(d);
}

export function weekStart(s = todayStr()) {
  const d = parseDate(s);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toStr(d);
}

export function fmtDate(s, withYear = true) {
  const d = parseDate(s);
  if (!d) return "";
  return d.toLocaleDateString(
    undefined,
    withYear
      ? { month: "short", day: "numeric", year: "numeric" }
      : { month: "short", day: "numeric" },
  );
}

export function ago(t) {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d ago`;
  return fmtDate(toStr(new Date(t)));
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function mark(str, tokens) {
  const s = String(str ?? "");
  if (!tokens || !tokens.length) return s;
  const re = new RegExp("(" + tokens.map(escRe).join("|") + ")", "ig");
  return s.split(re).map((part, i) => (i % 2 ? h("mark", null, part) : part));
}

export function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function parseCSV(src) {
  const rows = [];
  let row = [],
    cell = "",
    q = false;
  const s = src.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const nativePlugins = () => {
  const c = window.Capacitor;
  return c && c.isNativePlatform && c.isNativePlatform() ? c.Plugins : null;
};

async function saveNative(plugins, blob, name) {
  const data = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1]);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
  const saved = await plugins.Filesystem.writeFile({
    path: name,
    data,
    directory: "CACHE",
  });
  await plugins.Share.share({ title: name, url: saved.uri });
}

export function download(blob, name) {
  const plugins = nativePlugins();
  if (plugins && plugins.Filesystem && plugins.Share) {
    saveNative(plugins, blob, name).catch(() => {});
    return;
  }
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export const downloadText = (str, name, type = "text/plain") =>
  download(new Blob([str], { type }), name);

export async function copyText(str) {
  try {
    await navigator.clipboard.writeText(str);
    return true;
  } catch {
    const ta = h("textarea", {
      value: str,
      style: { position: "fixed", opacity: "0" },
    });
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    ta.remove();
    return ok;
  }
}

export const readFile = (file) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsText(file);
  });

export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}
