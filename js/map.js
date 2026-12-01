import { h, todayStr, clamp, daysAgo, plural, debounce, download, fmtDate } from "./util.js";
import { icon } from "./icons.js";
import { S, hooks } from "./state.js";
import { settings, saveSettings } from "./store.js";
import { ENTRANCE, STORE_NO } from "./config.js";
import { patchPogs } from "./data.js";
import { toast, seg, setSeg, empty, openSheet, setCount } from "./ui.js";
import { stateOf, STATES, LABEL, NEEDS, numOf, ftOf } from "./pogcore.js";
import { openPog, pogDetail } from "./detail.js";
import { loadMapData, saveExtras } from "./mapdata.js";
import { orderStops, clusterRows } from "./geo.js";

const RANK = { rev: 5, red: 4, never: 3, yellow: 2, green: 1, snoozed: 0 };
const VAR = { rev: "--s-rev", red: "--s-red", never: "--s-never", yellow: "--s-yellow", green: "--s-green", snoozed: "--s-snoozed" };
const COLOR = Object.fromEntries(Object.entries(VAR).map(([k, v]) => [k, `var(${v})`]));
const MODES = [["status", "Status"], ["age", "Age"], ["size", "Size"]];
const VIEWS = [["heat", "Heat"], ["outline", "Outline"], ["plain", "Plain"]];
const FILTERS = [["all", "All zones"], ["needs", "Needs work"], ...STATES.map((k) => [k, LABEL[k]])];

const MV = {
  built: false,
  s: 1, x: 0, y: 0, fitS: 1, minS: 0.2, vw: 0, vh: 0, moved: false, full: false,
  info: new Map(), vis: [], glows: [], rects: [], labs: [],
  pick: null, pickIdx: -1, selecting: false, sel: new Set(), placing: null,
  route: [], routeAt: -1, routeCur: -1, routeKey: "", marksKey: "", rows: [],
  pendingFocus: null, cum: 0, dist: 0, restored: false,
};

const panelMode = () => window.matchMedia("(min-width: 1100px)").matches && !MV.full;

function infoFor() {
  const map = new Map();
  S.pogs.forEach((p) => {
    const n = numOf(p);
    const st = stateOf(p);
    const ft = ftOf(p);
    const d = daysAgo(p.lastUpdated);
    let e = map.get(n);
    if (!e) { e = { state: st, days: d, ft, entries: [] }; map.set(n, e); }
    else {
      if (RANK[st] > RANK[e.state]) e.state = st;
      if (d !== null && (e.days === null || d > e.days)) e.days = d;
      e.ft = Math.max(e.ft, ft);
    }
    e.entries.push(p);
  });
  return map;
}

function colorFor(info) {
  if (settings.mapMode === "age") {
    if (info.state === "snoozed") return COLOR.snoozed;
    if (info.days === null) return COLOR.never;
    const t = clamp(info.days / (settings.amber * 2), 0, 1);
    return `hsl(${Math.round(140 * (1 - t))} 72% 42%)`;
  }
  if (settings.mapMode === "size") {
    if (!info.ft) return COLOR.snoozed;
    return `hsl(200 78% ${Math.round(74 - Math.min(info.ft, 16) * 3.2)}%)`;
  }
  return COLOR[info.state];
}

function passFilter(info) {
  const f = settings.mapFilter;
  if (f === "all") return true;
  if (f === "needs") return NEEDS.has(info.state);
  return info.state === f;
}

function setTransform() {
  MV.stage.style.transform = `translate(${MV.x}px,${MV.y}px) scale(${MV.s})`;
  MV.svg.style.setProperty("--lz", String(11 / MV.s));
  MV.ring.setAttribute("r", String(Math.max(6, 18 / MV.s)));
  MV.zoomText.textContent = Math.round((MV.s / MV.fitS) * 100) + "%";
}

const saveView = debounce(() => {
  if (!MV.vw || !MV.moved) return;
  settings.mapPos = { cx: (MV.vw / 2 - MV.x) / MV.s, cy: (MV.vh / 2 - MV.y) / MV.s, z: MV.s / MV.fitS };
  saveSettings();
}, 500);

function fit() {
  const d = S.map.data;
  MV.s = MV.fitS;
  MV.x = (MV.vw - d.w * MV.s) / 2;
  MV.y = (MV.vh - d.h * MV.s) / 2;
  setTransform();
}

function zoomAt(f, cx, cy) {
  const s = clamp(MV.s * f, MV.minS, 10);
  const k = s / MV.s;
  MV.x = cx - (cx - MV.x) * k;
  MV.y = cy - (cy - MV.y) * k;
  MV.s = s;
  MV.moved = true;
  setTransform();
  saveView();
}

function animate() {
  MV.stage.classList.add("anim");
  setTimeout(() => MV.stage.classList.remove("anim"), 340);
}

function centerOn(cx, cy, zoom) {
  MV.s = clamp(Math.max(MV.s, zoom), MV.minS, 10);
  MV.x = MV.vw / 2 - cx * MV.s;
  MV.y = MV.vh * 0.45 - cy * MV.s;
  MV.moved = true;
  animate();
  setTransform();
  saveView();
}

function fitBox(x0, y0, x1, y1) {
  const pad = 24;
  const w = x1 - x0 + pad * 2, hh = y1 - y0 + pad * 2;
  MV.s = clamp(Math.min(MV.vw / w, MV.vh / hh), MV.minS, 10);
  MV.x = MV.vw / 2 - ((x0 + x1) / 2) * MV.s;
  MV.y = MV.vh / 2 - ((y0 + y1) / 2) * MV.s;
  MV.moved = true;
  animate();
  setTransform();
  saveView();
}

function onResize() {
  if (!S.map.data) return;
  const w = MV.view.clientWidth, hh = MV.view.clientHeight;
  if (!w || !hh) return;
  const cx = MV.vw ? (MV.vw / 2 - MV.x) / MV.s : S.map.data.w / 2;
  const cy = MV.vh ? (MV.vh / 2 - MV.y) / MV.s : S.map.data.h / 2;
  MV.vw = w;
  MV.vh = hh;
  MV.fitS = Math.min(w / S.map.data.w, hh / S.map.data.h);
  MV.minS = MV.fitS * 0.9;
  if (!MV.moved) {
    const p = settings.mapPos;
    if (p && !MV.restored) {
      MV.restored = true;
      MV.s = clamp(MV.fitS * p.z, MV.minS, 10);
      MV.x = w / 2 - p.cx * MV.s;
      MV.y = hh / 2 - p.cy * MV.s;
      MV.moved = true;
      setTransform();
    } else fit();
  } else {
    MV.x = w / 2 - cx * MV.s;
    MV.y = hh / 2 - cy * MV.s;
    setTransform();
  }
}

function toMap(clientX, clientY) {
  const r = MV.view.getBoundingClientRect();
  return { x: (clientX - r.left - MV.x) / MV.s, y: (clientY - r.top - MV.y) / MV.s };
}

function nearest(mx, my) {
  const limit = 18 / MV.s;
  let best = -1, bd = limit;
  S.map.marks.forEach((m, i) => {
    if (!MV.vis[i]) return;
    const d = Math.hypot(m[1] + m[3] / 2 - mx, m[2] + m[4] / 2 - my);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

function rebuildMarks() {
  const marks = S.map.marks;
  MV.glowG.replaceChildren();
  MV.rectG.replaceChildren();
  MV.labG.replaceChildren();
  MV.glows = []; MV.rects = []; MV.labs = [];
  marks.forEach((m, i) => {
    const cx = m[1] + m[3] / 2, cy = m[2] + m[4] / 2;
    const g = h("circle", { class: "gl", cx, cy, r: 13 });
    const r = h("rect", { class: "rc", x: m[1] - 1.5, y: m[2] - 1.5, width: m[3] + 3, height: m[4] + 3, rx: 2 });
    const t = h("text", { class: "lab", x: cx, y: cy }, m[0]);
    MV.glowG.append(g);
    MV.rectG.append(r);
    MV.labG.append(t);
    MV.glows[i] = g; MV.rects[i] = r; MV.labs[i] = t;
  });
  MV.rows = clusterRows(marks.map((m, i) => ({ i, x: m[1] + m[3] / 2, y: m[2] + m[4] / 2, w: m[3], h: m[4] })), 5);
  MV.numbers.replaceChildren(...[...S.map.byNum.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((n) => h("option", { value: n })));
}

function computeRoute(needIdx) {
  const d = S.map.data;
  const pts = needIdx.map((i) => ({ i, x: S.map.marks[i][1] + S.map.marks[i][3] / 2, y: S.map.marks[i][2] + S.map.marks[i][4] / 2 }));
  return orderStops(pts, { x: d.w * ENTRANCE[0], y: d.h * ENTRANCE[1] }).map((p) => p.i);
}

function drawRoute() {
  MV.routeG.replaceChildren();
  if (!settings.route || !MV.route.length || settings.mapView === "plain") return;
  const points = MV.route.map((i) => `${S.map.marks[i][1] + S.map.marks[i][3] / 2},${S.map.marks[i][2] + S.map.marks[i][4] / 2}`);
  MV.routeG.append(h("polyline", { class: "rline", points: points.join(" ") }));
  MV.route.forEach((i, k) => {
    const m = S.map.marks[i];
    MV.routeG.append(h("text", { class: "rnum" + (k === MV.routeAt ? " cur" : ""), x: m[1] + m[3] / 2, y: m[2] + m[4] / 2 - 7 }, k + 1));
  });
}

function showPick() {
  const hasPick = MV.pickIdx >= 0 && S.map.marks[MV.pickIdx] && settings.mapView !== "plain";
  if (!hasPick) {
    MV.ring.setAttribute("class", "ring hide");
    MV.cap.hidden = true;
    return;
  }
  const m = S.map.marks[MV.pickIdx];
  MV.ring.setAttribute("cx", String(m[1] + m[3] / 2));
  MV.ring.setAttribute("cy", String(m[2] + m[4] / 2));
  MV.ring.setAttribute("class", "ring");
  const info = MV.info.get(MV.pick);
  const name = info ? info.entries[0].pogName + (info.entries.length > 1 ? ` +${info.entries.length - 1}` : "") : "not in your list";
  MV.capTitle.replaceChildren(h("b", null, `POG ${MV.pick}`), ` ${name}`);
  MV.cap.hidden = panelMode();
}

function pickMark(i, fly = true) {
  MV.pickIdx = i;
  MV.pick = S.map.marks[i][0];
  if (fly) centerOn(S.map.marks[i][1] + S.map.marks[i][3] / 2, S.map.marks[i][2] + S.map.marks[i][4] / 2, 3);
  showPick();
  updatePanel(true);
}

function clearPick() {
  MV.pick = null;
  MV.pickIdx = -1;
  showPick();
  updatePanel(true);
}

function openEntries(n) {
  const info = MV.info.get(n);
  if (!info) return toast(`POG ${n} isn't in your list yet`);
  if (info.entries.length === 1) return openPog(info.entries[0].id);
  const api = openSheet({
    title: `POG ${n}`,
    small: true,
    body: h("div", { class: "stack" }, h("p", { class: "muted" }, `${plural(info.entries.length, "entry", "entries")} share this number.`), info.entries.map((p) => h("button", { class: "btn wide", type: "button", onclick: () => { api.close(); openPog(p.id); } }, `${p.pogName}`, p.description ? h("small", null, p.description) : null))),
  });
}

function toggleSel(n) {
  if (MV.sel.has(n)) MV.sel.delete(n); else MV.sel.add(n);
  update();
}

async function placeAt(mx, my) {
  const n = MV.placing;
  const d = S.map.data;
  if (mx < 0 || my < 0 || mx > d.w || my > d.h) return;
  const mark = [n, Math.round((mx - 7) * 10) / 10, Math.round((my - 4) * 10) / 10, 14, 8];
  MV.placing = null;
  try {
    await saveExtras([...S.map.extras, mark]);
    toast(`POG ${n} placed on the map`);
  } catch {
    toast("Couldn't save the placement. Check your Firestore rules.");
  }
  update();
}

async function removePlacement(i) {
  const k = i - S.map.base;
  if (k < 0) return;
  try {
    await saveExtras(S.map.extras.filter((_, j) => j !== k));
    clearPick();
    toast("Placement removed");
  } catch {
    toast("Couldn't remove the placement.");
  }
  update();
}

function handleClick(clientX, clientY) {
  const p = toMap(clientX, clientY);
  if (MV.placing) return placeAt(p.x, p.y);
  if (settings.mapView === "plain") return;
  const i = nearest(p.x, p.y);
  if (i < 0) { if (!MV.selecting) clearPick(); return; }
  const n = S.map.marks[i][0];
  if (MV.selecting) return toggleSel(n);
  pickMark(i, false);
  if (!panelMode()) openEntries(n);
}

function stepRoute(dir) {
  if (!MV.route.length) return toast("Nothing needs work in this view");
  const len = MV.route.length;
  MV.routeAt = MV.routeAt < 0 ? (dir > 0 ? 0 : len - 1) : (MV.routeAt + dir + len) % len;
  MV.routeCur = MV.route[MV.routeAt];
  pickMark(MV.routeCur);
  update();
}

function legendNode(counts) {
  if (settings.mapMode === "age") {
    return h("div", { class: "scale" }, h("span", null, "Updated today"), h("i", { class: "grad-age" }), h("span", null, `${settings.amber * 2}d or more`), h("span", { class: "scale-note" }, h("i", { class: "sw", style: { background: "var(--s-never)" } }), "Never"));
  }
  if (settings.mapMode === "size") {
    return h("div", { class: "scale" }, h("span", null, "2 ft"), h("i", { class: "grad-size" }), h("span", null, "16 ft"), h("span", { class: "scale-note" }, h("i", { class: "sw", style: { background: "var(--s-snoozed)" } }), "No size"));
  }
  const all = h("button", { class: "chip", type: "button", "aria-pressed": String(settings.mapFilter === "all"), onclick: () => { settings.mapFilter = "all"; saveSettings(); update(); } }, "All");
  return h("div", { class: "chips" }, all, STATES.map((k) => h("button", { class: "chip", type: "button", "aria-pressed": String(settings.mapFilter === k), onclick: () => { settings.mapFilter = settings.mapFilter === k ? "all" : k; saveSettings(); update(); } }, h("i", { class: "sw", style: { background: COLOR[k] } }), LABEL[k], h("b", null, counts[k]))));
}

function rowsSection() {
  const list = MV.rows.map((r, n) => {
    const nums = [...new Set(r.idx.map((i) => S.map.marks[i][0]))].filter((x) => MV.info.has(x));
    const c = { rev: 0, red: 0, never: 0, yellow: 0, green: 0, snoozed: 0 };
    nums.forEach((x) => c[MV.info.get(x).state]++);
    return { r, n, nums, c };
  }).filter((x) => x.nums.length);
  if (!list.length) return null;
  return h("section", { class: "psec" }, h("h4", null, "Rows, top to bottom"), h("ul", { class: "rows" }, list.map(({ r, n, nums, c }) => h("li", null, h("button", { class: "rowbtn", type: "button", onclick: () => fitBox(r.x0, r.y0, r.x1, r.y1) }, h("span", { class: "rn" }, `Row ${n + 1}`), h("span", { class: "rbar" }, STATES.filter((k) => c[k]).map((k) => h("i", { style: { width: (c[k] / nums.length) * 100 + "%", background: COLOR[k] } }))), h("span", { class: "rc2" }, `${c.green} of ${nums.length} current`))))));
}

function offMapSection() {
  const off = [...MV.info.keys()].filter((n) => !S.map.byNum.has(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!off.length) return null;
  return h("section", { class: "psec" }, h("h4", null, `Not on the map (${off.length})`), h("p", { class: "muted small" }, "Tap one, then tap the map to place it."), h("div", { class: "chips wrap" }, off.map((n) => h("button", { class: "chip", type: "button", onclick: () => startPlace(n) }, h("i", { class: "sw", style: { background: COLOR[MV.info.get(n).state] } }), n))));
}

function selectedSection() {
  const info = MV.info.get(MV.pick);
  const sec = h("section", { class: "psec selected" }, h("div", { class: "psec-head" }, h("h4", null, `POG ${MV.pick}`), h("button", { class: "icon-btn flat", type: "button", "aria-label": "Clear selection", onclick: clearPick }, icon("x", 16))));
  if (!info) sec.append(h("p", { class: "muted" }, "This number isn't in your POG list."));
  else info.entries.forEach((p) => sec.append(pogDetail(p)));
  if (MV.pickIdx >= S.map.base) sec.append(h("div", { class: "d-row" }, h("button", { class: "btn danger", type: "button", onclick: () => removePlacement(MV.pickIdx) }, "Remove from map")));
  return sec;
}

function routeSection() {
  const need = MV.route.length;
  return h("section", { class: "psec" }, h("h4", null, "Walk route"), h("p", { class: "muted small" }, need ? `${plural(need, "stop")} needing work, in walking order from the entrance.` : "Nothing needs work with the current filter."), h("div", { class: "row wrap start" }, h("button", { class: "btn small", type: "button", disabled: !need, onclick: () => stepRoute(-1) }, icon("left", 14), "Previous"), h("button", { class: "btn small primary", type: "button", disabled: !need, onclick: () => stepRoute(1) }, "Next", icon("right", 14))));
}

function updatePanel(force = false) {
  if (!MV.built) return;
  const a = document.activeElement;
  if (!force && a && MV.panelBody.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  const parts = [];
  if (panelMode() && MV.pick) parts.push(selectedSection());
  parts.push(routeSection(), rowsSection(), offMapSection());
  MV.panelBody.replaceChildren(...parts.filter(Boolean));
}

function bulkUpdate() {
  const list = S.pogs.filter((p) => MV.sel.has(numOf(p)));
  if (!list.length) return;
  patchPogs(list, { lastUpdated: todayStr() }, { action: "done", msg: `${plural(list.length, "POG")} updated today` }).then((ok) => {
    if (ok) { MV.sel.clear(); update(); }
  });
}

function startPlace(n) {
  if (S.map.status !== "ready") return toast("Open the map first");
  if (S.tab !== "map") hooks.go("map");
  MV.placing = n;
  if (MV.built) update();
}

function searchMap(q) {
  const t = q.trim().toLowerCase();
  if (!t) return;
  let n = null;
  if (S.map.byNum.has(q.trim())) n = q.trim();
  else {
    const hit = S.pogs.find((p) => S.map.byNum.has(numOf(p)) && `${p.pogName} ${p.description || ""} ${p.planogram || ""}`.toLowerCase().includes(t));
    if (hit) n = numOf(hit);
  }
  if (!n) return toast(`Nothing on the map matches "${q.trim()}"`);
  if (settings.mapFilter !== "all") { settings.mapFilter = "all"; saveSettings(); }
  if (settings.mapView === "plain") { settings.mapView = "heat"; saveSettings(); }
  update();
  pickMark(S.map.byNum.get(n)[0]);
  if (!panelMode()) openEntries(n);
}

function toggleFull() {
  MV.full = !MV.full;
  MV.wrap.classList.toggle("full", MV.full);
  document.body.classList.toggle("map-full", MV.full);
  MV.fullBtn.setAttribute("aria-pressed", String(MV.full));
  update();
  requestAnimationFrame(onResize);
}

function rgbOf(color) {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const g = c.getContext("2d");
  g.fillStyle = color;
  g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}

function resolve(color) {
  const m = /^var\((--[\w-]+)\)$/.exec(color);
  return m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() : color;
}

function exportMap() {
  if (!MV.img.complete || !MV.img.naturalWidth) return toast("The map is still loading");
  const d = S.map.data, k = 4, top = 170;
  const c = document.createElement("canvas");
  c.width = d.w * k;
  c.height = d.h * k + top;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(MV.img, 0, top, d.w * k, d.h * k);
  const plain = settings.mapView === "plain";
  const colors = new Map();
  const colorOf = (css) => { if (!colors.has(css)) colors.set(css, rgbOf(resolve(css))); return colors.get(css); };
  if (!plain) {
    S.map.marks.forEach((m, i) => {
      if (!MV.vis[i]) return;
      const info = MV.info.get(m[0]);
      const [r, gg, b] = colorOf(colorFor(info));
      const cx = (m[1] + m[3] / 2) * k, cy = top + (m[2] + m[4] / 2) * k;
      if (settings.mapView === "heat") {
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 22 * k);
        gr.addColorStop(0, `rgba(${r},${gg},${b},.85)`);
        gr.addColorStop(1, `rgba(${r},${gg},${b},0)`);
        g.fillStyle = gr;
        g.beginPath();
        g.arc(cx, cy, 22 * k, 0, Math.PI * 2);
        g.fill();
      }
      const x = (m[1] - 1.5) * k, y = top + (m[2] - 1.5) * k, w = (m[3] + 3) * k, hh = (m[4] + 3) * k;
      g.fillStyle = `rgba(${r},${gg},${b},${settings.mapView === "heat" ? 0.4 : 0.12})`;
      g.strokeStyle = `rgb(${r},${gg},${b})`;
      g.lineWidth = 3;
      g.fillRect(x, y, w, hh);
      g.strokeRect(x, y, w, hh);
    });
    if (settings.route && MV.route.length) {
      const accent = resolve("var(--accent)");
      g.strokeStyle = accent;
      g.lineWidth = 6;
      g.lineJoin = "round";
      g.beginPath();
      MV.route.forEach((i, n) => {
        const m = S.map.marks[i];
        const x = (m[1] + m[3] / 2) * k, y = top + (m[2] + m[4] / 2) * k;
        if (n) g.lineTo(x, y); else g.moveTo(x, y);
      });
      g.stroke();
      g.font = "700 30px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      MV.route.forEach((i, n) => {
        const m = S.map.marks[i];
        const x = (m[1] + m[3] / 2) * k, y = top + (m[2] + m[4] / 2) * k - 28;
        g.lineWidth = 8;
        g.strokeStyle = accent;
        g.strokeText(String(n + 1), x, y);
        g.fillStyle = "#ffffff";
        g.fillText(String(n + 1), x, y);
      });
    }
    if (settings.labels) {
      g.font = "700 26px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      S.map.marks.forEach((m, i) => {
        if (!MV.vis[i]) return;
        const x = (m[1] + m[3] / 2) * k, y = top + (m[2] + m[4] / 2) * k;
        g.lineWidth = 7;
        g.strokeStyle = "#ffffff";
        g.strokeText(m[0], x, y);
        g.fillStyle = "#0d1b2a";
        g.fillText(m[0], x, y);
      });
    }
  }
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillStyle = "#0d1b2a";
  g.font = "700 64px sans-serif";
  g.fillText(`Store ${STORE_NO} POG status`, 40, 80);
  g.fillStyle = "#5d6b7c";
  g.font = "400 40px sans-serif";
  g.fillText(fmtDate(todayStr()), 40, 135);
  if (!plain && settings.mapMode === "status") {
    let lx = c.width - 40;
    [...STATES].reverse().forEach((key) => {
      const n = [...MV.info.entries()].filter(([num, i]) => S.map.byNum.has(num) && i.state === key).length;
      const txt = `${LABEL[key]} ${n}`;
      g.font = "600 38px sans-serif";
      g.textAlign = "left";
      lx -= g.measureText(txt).width;
      g.fillStyle = "#0d1b2a";
      g.fillText(txt, lx, 100);
      lx -= 54;
      const [r, gg, b] = colorOf(COLOR[key]);
      g.fillStyle = `rgb(${r},${gg},${b})`;
      g.fillRect(lx, 66, 40, 40);
      lx -= 36;
    });
  }
  c.toBlob(async (blob) => {
    if (!blob) return toast("Couldn't create the image");
    const file = new File([blob], `store-map-${todayStr()}.png`, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    download(blob, file.name);
  });
}

function btn(iconName, label, fn, extra = {}) {
  return h("button", { class: "btn tb", type: "button", title: label, "aria-label": label, onclick: fn, ...extra }, icon(iconName, 18), h("span", { class: "tb-label" }, label));
}

function build() {
  const d = S.map.data;
  const img = h("img", { class: "mapimg", src: d.img, alt: "Store map", draggable: "false" });
  const glowG = h("g", { class: "glowg", filter: "url(#mblur)" });
  const rectG = h("g");
  const labG = h("g");
  const routeG = h("g");
  const ring = h("circle", { class: "ring hide", r: 12 });
  const svg = h("svg", { class: "mapsvg", viewBox: `0 0 ${d.w} ${d.h}` }, h("defs", null, h("filter", { id: "mblur", x: "-20%", y: "-20%", width: "140%", height: "140%" }, h("feGaussianBlur", { stdDeviation: "5" }))), glowG, rectG, routeG, labG, ring);
  const stage = h("div", { class: "mapstage", style: { width: d.w + "px", height: d.h + "px" } }, img, svg);

  const zoomText = h("span", { class: "zoomtext" }, "100%");
  const mid = () => [MV.vw / 2, MV.vh / 2];
  const ctl = h("div", { class: "mapctl" }, h("button", { type: "button", "aria-label": "Zoom in", onclick: () => zoomAt(1.5, ...mid()) }, icon("plus", 18)), h("button", { type: "button", "aria-label": "Zoom out", onclick: () => zoomAt(1 / 1.5, ...mid()) }, icon("minus", 18)), h("button", { type: "button", onclick: () => { MV.moved = false; settings.mapPos = null; saveSettings(); animate(); fit(); } }, "Fit"), zoomText);

  const capTitle = h("div", { class: "capt" });
  const cap = h("div", { class: "mapcap", hidden: true }, capTitle, h("button", { class: "btn primary small", type: "button", onclick: () => MV.pick && openEntries(MV.pick) }, "Details"));
  const bulk = h("div", { class: "mapbulk", hidden: true });
  const note = h("div", { class: "mapnote", hidden: true });
  const step = h("div", { class: "mapstep", hidden: true });
  const tip = h("div", { class: "maptip", hidden: true });
  const view = h("div", { class: "mapview" }, stage, ctl, cap, bulk, note, step, tip);

  const search = h("input", { type: "search", class: "search", list: "mapnums", placeholder: "Find a POG on the map", "aria-label": "Find a POG on the map", autocomplete: "off", onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); searchMap(search.value); } } });
  const numbers = h("datalist", { id: "mapnums" });
  const viewSeg = seg(VIEWS, settings.mapView, (v) => { settings.mapView = v; saveSettings(); update(); });
  const modeSel = h("select", { "aria-label": "Color by", onchange: (e) => { settings.mapMode = e.target.value; saveSettings(); update(); } }, MODES.map(([v, l]) => h("option", { value: v }, `Color by ${l.toLowerCase()}`)));
  const filterSel = h("select", { "aria-label": "Show zones", onchange: (e) => { settings.mapFilter = e.target.value; saveSettings(); update(); } }, FILTERS.map(([v, l]) => h("option", { value: v }, l)));
  const labelsBtn = btn("label", "Labels", () => { settings.labels = !settings.labels; saveSettings(); update(); });
  const routeBtn = btn("route", "Route", () => { settings.route = !settings.route; saveSettings(); update(); });
  const prevBtn = btn("left", "Previous stop", () => stepRoute(-1));
  const nextBtn = btn("right", "Next stop", () => stepRoute(1));
  const selBtn = btn("select", "Select", () => { MV.selecting = !MV.selecting; MV.sel.clear(); update(); });
  const saveBtn = btn("download", "Save image", exportMap);
  const fullBtn = btn("full", "Full screen", toggleFull);
  const legend = h("div", { class: "maplegend" });
  const toolbar = h("div", { class: "maptb" }, h("div", { class: "tbrow" }, search, numbers), h("div", { class: "tbrow" }, viewSeg, modeSel, filterSel), h("div", { class: "tbrow tools" }, labelsBtn, routeBtn, prevBtn, nextBtn, selBtn, saveBtn, fullBtn));
  const panelBody = h("div", { class: "mappanel-body" });
  const wrap = h("div", { class: "mapwrap" }, toolbar, legend, h("div", { class: "mapbody" }, view, h("aside", { class: "mappanel", "aria-label": "Map details" }, panelBody)));

  Object.assign(MV, { wrap, view, stage, img, svg, glowG, rectG, labG, routeG, ring, cap, capTitle, bulk, note, step, tip, legend, panelBody, search, numbers, viewSeg, modeSel, filterSel, labelsBtn, routeBtn, selBtn, fullBtn, zoomText, prevBtn, nextBtn });

  const pointers = new Map();
  const IGNORE = ".mapctl, .mapcap, .mapbulk, .mapnote, .mapstep";
  view.addEventListener("pointerdown", (e) => {
    if (e.target.closest(IGNORE)) return;
    if (!pointers.size) MV.cum = 0;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    try { view.setPointerCapture(e.pointerId); } catch {}
  });
  view.addEventListener("pointermove", (e) => {
    const o = pointers.get(e.pointerId);
    if (!o) {
      if (e.pointerType === "mouse") hover(e);
      return;
    }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) {
      const dx = e.clientX - o[0], dy = e.clientY - o[1];
      MV.cum += Math.abs(dx) + Math.abs(dy);
      if (MV.cum > 4) { MV.x += dx; MV.y += dy; MV.moved = true; setTransform(); saveView(); }
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const r = view.getBoundingClientRect();
      if (MV.dist) zoomAt(dist / MV.dist, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
      MV.dist = dist;
      MV.cum = 99;
    }
  });
  const end = (e) => {
    const had = pointers.has(e.pointerId);
    const single = pointers.size === 1;
    pointers.delete(e.pointerId);
    MV.dist = 0;
    if (had && single && e.type === "pointerup" && MV.cum < 6) handleClick(e.clientX, e.clientY);
  };
  view.addEventListener("pointerup", end);
  view.addEventListener("pointercancel", end);
  view.addEventListener("pointerleave", () => { MV.tip.hidden = true; });
  view.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = view.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  view.addEventListener("dblclick", (e) => {
    if (e.target.closest(IGNORE)) return;
    const r = view.getBoundingClientRect();
    animate();
    zoomAt(2, e.clientX - r.left, e.clientY - r.top);
  });

  let hoverFrame = 0;
  function hover(e) {
    if (hoverFrame) return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      if (settings.mapView === "plain" || MV.placing) { MV.tip.hidden = true; view.style.cursor = ""; return; }
      const p = toMap(e.clientX, e.clientY);
      const i = nearest(p.x, p.y);
      view.style.cursor = i >= 0 ? "pointer" : "";
      if (i < 0) { MV.tip.hidden = true; return; }
      const n = S.map.marks[i][0], info = MV.info.get(n);
      const r = view.getBoundingClientRect();
      MV.tip.replaceChildren(h("b", null, n), ` ${info.entries[0].pogName}`, h("small", null, LABEL[info.state]));
      MV.tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 220) + "px";
      MV.tip.style.top = Math.max(8, e.clientY - r.top - 12) + "px";
      MV.tip.hidden = false;
    });
  }

  new ResizeObserver(onResize).observe(view);
  MV.built = true;
  MV.marksKey = "";
}

function update() {
  const d = S.map.data;
  MV.info = infoFor();
  const key = `${S.map.marks.length}:${S.map.base}`;
  if (key !== MV.marksKey) {
    MV.marksKey = key;
    rebuildMarks();
    MV.routeKey = "";
  }
  const plain = settings.mapView === "plain";
  const counts = Object.fromEntries(STATES.map((k) => [k, 0]));
  MV.info.forEach((info, n) => { if (S.map.byNum.has(n)) counts[info.state]++; });
  const need = [];
  S.map.marks.forEach((m, i) => {
    const info = MV.info.get(m[0]);
    const vis = !plain && !!info && passFilter(info);
    MV.vis[i] = vis;
    const g = MV.glows[i], r = MV.rects[i], t = MV.labs[i];
    if (!info) {
      [g, r, t].forEach((el) => el.setAttribute("class", el.getAttribute("class").split(" ")[0] + " hide"));
      return;
    }
    const color = colorFor(info);
    const base = (cls) => cls + (plain ? " hide" : vis ? "" : " off") + (MV.sel.has(m[0]) ? " sel" : "");
    g.setAttribute("class", base("gl"));
    r.setAttribute("class", base("rc"));
    t.setAttribute("class", "lab" + (plain || !vis ? " hide" : ""));
    g.style.setProperty("--c", color);
    r.style.setProperty("--c", color);
    if (vis && NEEDS.has(info.state)) need.push(i);
  });

  const rkey = need.join(",");
  if (rkey !== MV.routeKey) {
    MV.routeKey = rkey;
    const was = MV.routeCur;
    MV.route = need.length ? computeRoute(need) : [];
    const at = MV.route.indexOf(was);
    MV.routeAt = at >= 0 ? at : clamp(MV.routeAt - 1, -1, MV.route.length - 1);
  }
  drawRoute();

  MV.svg.classList.toggle("labels-on", settings.labels);
  MV.wrap.className = "mapwrap" + (MV.full ? " full" : "") + ` v-${settings.mapView}` + (MV.placing ? " placing" : "") + (MV.selecting ? " selecting" : "");
  setSeg(MV.viewSeg, settings.mapView);
  MV.modeSel.value = settings.mapMode;
  MV.filterSel.value = settings.mapFilter;
  MV.modeSel.hidden = plain;
  MV.filterSel.hidden = plain;
  MV.labelsBtn.classList.toggle("on", settings.labels);
  MV.routeBtn.classList.toggle("on", settings.route);
  MV.selBtn.classList.toggle("on", MV.selecting);
  [MV.labelsBtn, MV.routeBtn, MV.prevBtn, MV.nextBtn, MV.selBtn].forEach((b) => { b.hidden = plain; });
  MV.prevBtn.disabled = MV.nextBtn.disabled = !MV.route.length;
  MV.legend.replaceChildren(plain ? h("span", { class: "muted small" }, "Plain view: the planogram without status colors.") : legendNode(counts));

  MV.bulk.hidden = !MV.selecting;
  if (MV.selecting) {
    const n = MV.sel.size;
    MV.bulk.replaceChildren(h("b", null, `${n} selected`), h("button", { class: "btn small primary", type: "button", disabled: !n, onclick: bulkUpdate }, "Update today"), h("button", { class: "btn small", type: "button", disabled: !n, onclick: () => { MV.sel.clear(); update(); } }, "Clear"), h("button", { class: "btn small", type: "button", onclick: () => { MV.selecting = false; MV.sel.clear(); update(); } }, "Done"));
  }
  MV.note.hidden = !MV.placing;
  if (MV.placing) MV.note.replaceChildren(h("span", null, `Tap the map to place POG ${MV.placing}`), h("button", { class: "btn small", type: "button", onclick: () => { MV.placing = null; update(); } }, "Cancel"));
  MV.step.hidden = !(MV.routeAt >= 0 && MV.route.length && !plain);
  if (!MV.step.hidden) MV.step.textContent = `Stop ${MV.routeAt + 1} of ${MV.route.length}`;

  if (MV.pickIdx >= S.map.marks.length) { MV.pick = null; MV.pickIdx = -1; }
  showPick();
  updatePanel();
  const shown = [...MV.info.keys()].filter((n) => S.map.byNum.has(n)).length;
  setCount(`${shown} zones`);

  if (MV.pendingFocus && S.map.byNum.has(MV.pendingFocus) && MV.vw) {
    const n = MV.pendingFocus;
    MV.pendingFocus = null;
    pickMark(S.map.byNum.get(n)[0]);
  }
}

export function renderMap(view) {
  if (S.map.status === "idle") loadMapData();
  if (S.map.status !== "ready") {
    const loading = S.map.status === "idle" || S.map.status === "loading";
    view.replaceChildren(empty(loading ? "Loading map" : "No map yet", loading ? "" : "Open Settings, choose Data, then Upload store map. If you already did, check your connection and reload."));
    setCount("");
    return;
  }
  if (!MV.built) build();
  if (view.firstChild !== MV.wrap) view.replaceChildren(MV.wrap);
  update();
  requestAnimationFrame(onResize);
}

export function mapFocus(n) {
  MV.pendingFocus = n;
  if (MV.built && S.map.status === "ready") update();
}

export function mapPlace(n) {
  startPlace(n);
}

export function mapKey(e) {
  if (!MV.built) return false;
  const k = e.key;
  const step = 70;
  const pan = (dx, dy) => { MV.x += dx; MV.y += dy; MV.moved = true; setTransform(); saveView(); };
  if (k === "ArrowLeft") pan(step, 0);
  else if (k === "ArrowRight") pan(-step, 0);
  else if (k === "ArrowUp") pan(0, step);
  else if (k === "ArrowDown") pan(0, -step);
  else if (k === "+" || k === "=") zoomAt(1.3, MV.vw / 2, MV.vh / 2);
  else if (k === "-" || k === "_") zoomAt(1 / 1.3, MV.vw / 2, MV.vh / 2);
  else if (k === "0") { MV.moved = false; settings.mapPos = null; saveSettings(); fit(); }
  else if (k === "f" || k === "F") toggleFull();
  else if (k === "r" || k === "R") { settings.route = !settings.route; saveSettings(); update(); }
  else if (k === "l" || k === "L") { settings.labels = !settings.labels; saveSettings(); update(); }
  else if (k === "n" || k === "N") stepRoute(1);
  else if (k === "p" || k === "P") stepRoute(-1);
  else if (k === "Escape") {
    if (MV.placing) { MV.placing = null; update(); }
    else if (MV.full) toggleFull();
    else if (MV.selecting) { MV.selecting = false; MV.sel.clear(); update(); }
    else if (MV.pick) clearPick();
    else return false;
  } else return false;
  e.preventDefault();
  return true;
}

export const mapIsFull = () => MV.full;
export const mapNeedsEscape = () => MV.built && (MV.placing || MV.full || MV.selecting || MV.pick);
