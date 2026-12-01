import { settings } from "./store.js";
import { SNOOZE_FOREVER } from "./config.js";
import { todayStr, daysAgo, rawDays, addDays, weekStart, text, fmtDate, parseDate } from "./util.js";

export const STATES = ["rev", "red", "never", "yellow", "green", "snoozed"];

export const LABEL = {
  rev: "Revised",
  red: "Overdue",
  never: "Never updated",
  yellow: "Due soon",
  green: "Current",
  snoozed: "Snoozed",
};

export const NEEDS = new Set(["rev", "red", "never"]);
export const numOf = (p) => text(p.pogNumber);
export const isSnoozed = (p) => !!p.snoozeUntil && p.snoozeUntil > todayStr();
export const isForever = (p) => p.snoozeUntil === SNOOZE_FOREVER;
export const isRev = (p) => !!(p.lastUpdated && p.revisionDate && p.revisionDate <= todayStr() && p.revisionDate > p.lastUpdated);
export const daysUntil = (s) => { const n = rawDays(s); return n === null ? null : -n; };
export const isUpcoming = (p) => { const n = p.revisionDate ? daysUntil(p.revisionDate) : null; return n !== null && n > 0 && n <= 30; };

export function stateOf(p) {
  if (isSnoozed(p)) return "snoozed";
  if (isRev(p)) return "rev";
  const d = daysAgo(p.lastUpdated);
  if (d === null) return "never";
  if (d <= settings.green) return "green";
  return d <= settings.amber ? "yellow" : "red";
}

export function ftOf(p) {
  const m = /(\d+(?:\.\d+)?)\s*ft/i.exec(p.description || "");
  const v = m ? Number(m[1]) : 0;
  return v > 0 && v <= 24 ? v : 0;
}

export function statusText(p) {
  const st = stateOf(p);
  if (st === "snoozed") return isForever(p) ? "Not applicable" : `Snoozed until ${fmtDate(p.snoozeUntil, false)}`;
  if (st === "never") return "Never updated";
  const d = daysAgo(p.lastUpdated);
  const base = d === 0 ? "Updated today" : `Updated ${d}d ago`;
  return st === "rev" ? `${base}, revision ${fmtDate(p.revisionDate, false)}` : base;
}

export function dueText(p) {
  const st = stateOf(p);
  if (st === "snoozed" || st === "never") return "";
  const d = daysAgo(p.lastUpdated);
  if (d === null) return "";
  if (d > settings.amber) return `${d - settings.amber}d past due`;
  return `Overdue in ${settings.amber + 1 - d}d`;
}

export function histText(e) {
  switch (e.a) {
    case "done": return `Updated for ${fmtDate(e.d)}`;
    case "clear": return "Update date cleared";
    case "snooze": return e.d === SNOOZE_FOREVER ? "Marked not applicable" : `Snoozed until ${fmtDate(e.d)}`;
    case "wake": return "Snooze ended";
    default: return "Changed";
  }
}

export function computeStats(pogs) {
  const c = { rev: 0, red: 0, never: 0, yellow: 0, green: 0, snoozed: 0 };
  const ages = [0, 0, 0, 0, 0, 0, 0];
  let ft = 0, ftAll = 0, sum = 0, n = 0, oldest = null;
  for (const p of pogs) {
    const st = stateOf(p);
    c[st]++;
    if (st === "snoozed") continue;
    const f = ftOf(p);
    ftAll += f;
    if (NEEDS.has(st)) ft += f;
    const d = daysAgo(p.lastUpdated);
    if (d === null) { ages[6]++; continue; }
    sum += d;
    n++;
    if (!oldest || d > oldest.days) oldest = { p, days: d };
    ages[d <= 30 ? 0 : d <= 60 ? 1 : d <= 90 ? 2 : d <= 180 ? 3 : d <= 365 ? 4 : 5]++;
  }
  const active = pogs.length - c.snoozed;
  return { c, ages, ft, ftAll, active, total: pogs.length, avg: n ? Math.round(sum / n) : null, oldest, compliance: active ? Math.round((c.green / active) * 100) : 0 };
}

export function weekBuckets(pogs, weeks) {
  const cur = weekStart();
  const buckets = [];
  const byStart = new Map();
  for (let i = weeks - 1; i >= 0; i--) {
    const b = { start: addDays(cur, -7 * i), ids: new Set() };
    buckets.push(b);
    byStart.set(b.start, b);
  }
  const put = (id, d) => {
    if (!parseDate(d)) return;
    const b = byStart.get(weekStart(d));
    if (b) b.ids.add(id);
  };
  for (const p of pogs) {
    if (p.lastUpdated) put(p.id, p.lastUpdated);
    for (const e of p.history || []) if (e && e.a === "done" && e.d) put(p.id, e.d);
  }
  return buckets;
}

export function streakOf(buckets, goal) {
  let i = buckets.length - 1;
  if (buckets[i].ids.size < goal) i--;
  let n = 0;
  while (i >= 0 && buckets[i].ids.size >= goal) { n++; i--; }
  return n;
}

const str = (v, max) => { const s = text(v); return s ? s.slice(0, max) : null; };
const dateOrNull = (v) => (parseDate(v) ? text(v) : null);
const HIST_KINDS = new Set(["done", "clear", "snooze", "wake"]);

export function sanitizeHistory(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((e) => e && HIST_KINDS.has(e.a) && Number.isFinite(Number(e.t)))
    .slice(0, 12)
    .map((e) => ({ a: e.a, d: dateOrNull(e.d) || todayStr(), by: str(e.by, 32) || "?", t: Number(e.t) }));
}

export function sanitizePog(r, lim) {
  const get = (...keys) => { for (const k of keys) if (r[k] !== undefined && r[k] !== null) return r[k]; return undefined; };
  const number = str(get("pogNumber", "number", "pog"), lim.number);
  const name = str(get("pogName", "name", "category"), lim.name);
  if (!number || !name) return null;
  const idSrc = text(r.id) || number;
  const out = { id: idSrc.replaceAll("/", "-").slice(0, lim.docId), pogNumber: number, pogName: name };
  const desc = str(get("description"), lim.desc);
  if (desc) out.description = desc;
  const plano = str(get("planogram"), lim.plano);
  if (plano) out.planogram = plano;
  const rev = dateOrNull(get("revisionDate", "revision"));
  if (rev) out.revisionDate = rev;
  if (Object.prototype.hasOwnProperty.call(r, "lastUpdated")) out.lastUpdated = dateOrNull(r.lastUpdated);
  if (Object.prototype.hasOwnProperty.call(r, "notes")) out.notes = str(r.notes, lim.notes);
  if (Object.prototype.hasOwnProperty.call(r, "assignee")) out.assignee = str(r.assignee, lim.who);
  if (Object.prototype.hasOwnProperty.call(r, "pinned")) out.pinned = r.pinned === true;
  if (Object.prototype.hasOwnProperty.call(r, "snoozeUntil")) out.snoozeUntil = dateOrNull(r.snoozeUntil);
  if (Array.isArray(r.history)) out.history = sanitizeHistory(r.history);
  return out;
}
