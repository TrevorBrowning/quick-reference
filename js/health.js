import { h, rawDays } from "./util.js";
import { icon } from "./icons.js";
import { S } from "./state.js";
import { openSheet } from "./ui.js";
import { numOf } from "./pogcore.js";
import { loadMapData } from "./mapdata.js";
import { openPog } from "./detail.js";

export function healthIssues() {
  const byNum = new Map();
  S.pogs.forEach((p) => {
    const n = numOf(p);
    if (!byNum.has(n)) byNum.set(n, []);
    byNum.get(n).push(p);
  });
  const ready = S.map.status === "ready";
  const mapNums = new Set([...S.map.byNum.keys()]);
  const pogItem = (p) => ({ label: `${numOf(p)} ${p.pogName}`, id: p.id });
  const cmp = (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true });
  const checks = [];

  checks.push({
    title: "POGs missing from the map",
    note: ready ? "These are in your list but have no spot on the store map." : "Open the map once to check this.",
    skip: !ready,
    items: ready ? [...byNum.entries()].filter(([n]) => !mapNums.has(n)).map(([, l]) => pogItem(l[0])).sort(cmp) : [],
  });
  checks.push({
    title: "Map zones with no POG",
    note: ready ? "These numbers are on the map but not in your list." : "Open the map once to check this.",
    skip: !ready,
    items: ready ? [...mapNums].filter((n) => !byNum.has(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((n) => ({ label: n })) : [],
  });
  checks.push({
    title: "Update dates in the future",
    note: "Probably a typo. These count as updated today.",
    items: S.pogs.filter((p) => p.lastUpdated && rawDays(p.lastUpdated) < 0).map(pogItem).sort(cmp),
  });
  checks.push({
    title: "Odd or missing sizes",
    note: "No size in the description, or a size over 24 ft. Sizes drive the linear feet totals.",
    items: S.pogs.filter((p) => { const m = /(\d+(?:\.\d+)?)\s*ft/i.exec(p.description || ""); return !m || Number(m[1]) > 24 || Number(m[1]) === 0; }).map(pogItem).sort(cmp),
  });
  checks.push({
    title: "Missing descriptions",
    note: "Adding one makes search and sizes work for that POG.",
    items: S.pogs.filter((p) => !p.description).map(pogItem).sort(cmp),
  });
  checks.push({
    title: "Numbers with several entries",
    note: "Fine when sizes differ. They share one map zone and the worst status shows.",
    info: true,
    items: [...byNum.entries()].filter(([, l]) => l.length > 1).map(([n, l]) => ({ label: `${n} (${l.length} entries)`, id: l[0].id })).sort(cmp),
  });
  return checks;
}

export async function openHealth() {
  await loadMapData();
  const checks = healthIssues();
  const bad = checks.filter((c) => !c.skip && !c.info && c.items.length).length;
  const body = h("div", { class: "health" }, h("p", { class: "muted" }, bad ? `${bad} of ${checks.filter((c) => !c.info).length} checks need a look.` : "Everything checks out."));
  checks.forEach((c) => {
    const flag = c.skip ? "skip" : c.items.length ? (c.info ? "info" : "warn") : "ok";
    const head = h("summary", null, icon(flag === "ok" ? "check" : flag === "skip" ? "clock" : "alert", 16, "hl-" + flag), h("span", null, c.title), h("b", null, c.skip ? "—" : c.items.length));
    const inner = h("div", { class: "hl-body" }, h("p", { class: "muted small" }, c.note));
    if (c.items.length) {
      inner.append(h("div", { class: "chips wrap" }, c.items.map((it) => (it.id
        ? h("button", { class: "chip", type: "button", onclick: () => openPog(it.id) }, it.label)
        : h("span", { class: "chip static" }, it.label)))));
    }
    body.append(h("details", { class: "hl", open: flag === "warn" && c.items.length <= 12 }, head, inner));
  });
  openSheet({ title: "Data health", wide: true, body });
}
