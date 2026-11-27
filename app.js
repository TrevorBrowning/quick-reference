(() => {
"use strict";
const CFG = {
  apiKey: "AIzaSyAW2nGFyxPuub3-YUlVjJh3AEBLr9B-TcI",
  authDomain: "quickreference-f3995.firebaseapp.com",
  projectId: "quickreference-f3995",
  storageBucket: "quickreference-f3995.firebasestorage.app",
  messagingSenderId: "264548376740",
  appId: "1:264548376740:web:b9358c816ce244fe8b0631",
  measurementId: "G-QRXEB3WQ5L",
};
const HASHES = ["b844926509a5921f6c056ea174342c6c05b6279e1f01115f510aecd7f6466bc2"];
const K = { data: "quick-reference-data-v1", tab: "quick-reference-tab-v1", emp: "quick-reference-employee-id-v1", sort: "quick-reference-sort-v1", goal: "quick-reference-goal-v1", view: "quick-reference-view-v1", map: "quick-reference-map-v1" };

firebase.initializeApp(CFG);
const db = firebase.firestore();
db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
const col = () => db.collection("stores").doc("shared").collection("planograms");
const mapCol = () => db.collection("stores").doc("shared").collection("map");

const $ = (id) => document.getElementById(id);
const t = (v) => String(v ?? "").trim();
const h = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} },
};

const S = { tab: "mpp", q: "", filter: { mpp: "all", inv: "all", pog: "all", map: "all" }, mpp: [], inv: [], pogs: [], emp: "", open: null, unsub: null, sort: store.get(K.sort) || "attention", goal: Number(store.get(K.goal)) || 10, view: ["heat", "outline", "plain"].includes(store.get(K.view)) ? store.get(K.view) : "heat" };
const TITLES = { mpp: "MPP", inv: "Inventory codes", pog: "POG tracker", map: "Store map" };

const pad = (n) => String(n).padStart(2, "0");
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parseDate = (s) => { if (!s) return null; const [y, m, d] = String(s).split("-").map(Number); return y && m && d ? new Date(y, m - 1, d) : null; };
const daysAgo = (s) => { const d = parseDate(s); return d ? Math.max(0, Math.round((parseDate(todayStr()) - d) / 864e5)) : null; };
const group = (p) => { const d = daysAgo(p.lastUpdated); return d === null ? "never" : d <= 30 ? "current" : "overdue"; };
const weekStart = () => {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const isRev = (p) => !!(p.lastUpdated && p.revisionDate && p.revisionDate <= todayStr() && p.revisionDate > p.lastUpdated);
const status = (p) => {
  const d = daysAgo(p.lastUpdated);
  if (d === null) return ["Never updated", "gray"];
  if (d === 0) return ["Updated today", "green"];
  if (d <= 30) return [`Updated ${d}d ago`, "green"];
  return [`${d}d ago`, d <= 60 ? "yellow" : "red"];
};

let toastTimer;
function toast(msg, undo) {
  $("toastMsg").textContent = msg;
  const u = $("toastUndo");
  u.hidden = !undo;
  u.onclick = () => { $("toast").hidden = true; undo && undo(); };
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), undo ? 6000 : 2800);
}
function sheet(el) {
  ["addSheet", "setSheet", "mapSheet"].forEach((id) => ($(id).hidden = $(id) !== el));
  $("scrim").hidden = !el;
  if (el === $("addSheet")) $("aNum").focus();
}

async function sha(v) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const authed = async (id) => !!t(id) && HASHES.includes(await sha(t(id)));
function lock(msg = "") {
  S.unsub && S.unsub(); S.unsub = null; S.emp = ""; S.pogs = [];
  sheet(null);
  $("app").hidden = true; $("lock").hidden = false;
  $("lockErr").hidden = !msg; $("lockErr").textContent = msg;
  $("empInput").focus();
}
async function guard() {
  if (await authed(S.emp)) return true;
  lock("Session expired. Enter your Employee ID.");
  return false;
}
async function unlock(raw, persist) {
  const id = t(raw).replaceAll("/", "");
  if (!id) return;
  $("unlockBtn").disabled = true;
  const ok = await authed(id);
  $("unlockBtn").disabled = false;
  if (!ok) { store.del(K.emp); return lock("Invalid or unauthorized Employee ID."); }
  S.emp = id;
  if (persist) store.set(K.emp, id);
  $("lock").hidden = true; $("app").hidden = false; $("empInput").value = "";
  $("who").textContent = `Signed in as #${id}`;
  S.unsub && S.unsub();
  S.unsub = col().onSnapshot(
    (snap) => { S.pogs = snap.docs.map((d) => ({ id: d.id, ...d.data() })); render(); },
    () => toast("Can't reach the shared POG list. Showing saved data."),
  );
  render();
}

function normalize(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error("File isn't valid JSON data.");
  const mpp = d.mpp ?? d.MPP, inv = d.inventoryCodes ?? d.inventory ?? d.invCodes;
  if (!Array.isArray(mpp) || !Array.isArray(inv)) throw new Error('File needs "mpp" and "inventoryCodes" arrays.');
  return { mpp, inv };
}
function loadLocal() {
  try { const r = store.get(K.data); if (r) Object.assign(S, normalize({ mpp: JSON.parse(r).mpp, inventoryCodes: JSON.parse(r).inventoryCodes })); } catch {}
}
const mppView = (i) => ({ num: t(i.classNumber ?? i.class ?? i["Class #"] ?? "—"), desc: t(i.description ?? i.Description ?? "No description"), fields: [["Guideline", i.guideline ?? i.Guideline]] });
const invView = (i) => ({
  num: t(i.codeNumber ?? i.code ?? i["Code #"] ?? "—"), desc: t(i.description ?? i.Description ?? "No description"),
  fields: [["Reason for use", i.reasonForUse ?? i.reason ?? i["Reason for use"]]],
  pol: t(i.polarity ?? i.positiveNegative ?? i["Positive/Negative"]),
});

function chips(defs) {
  const box = $("chips"); box.replaceChildren();
  defs.forEach(([key, label]) => {
    const b = h("button", "chip", label);
    b.setAttribute("aria-pressed", String(S.filter[S.tab] === key));
    b.onclick = () => { S.filter[S.tab] = key; render(); };
    box.appendChild(b);
  });
}
const empty = (a, b) => { const e = h("div", "empty"); e.append(h("b", "", a), document.createTextNode(b)); return e; };

function renderRef(kind) {
  const items = S[kind].map(kind === "mpp" ? mppView : invView);
  const f = S.filter[kind], q = S.q.toLowerCase();
  if (kind === "inv") chips([["all", "All"], ["pos", "Positive"], ["neg", "Negative"]]); else chips([]);
  const rows = items.filter((v) => {
    if (f === "neg" && !v.pol.toLowerCase().includes("neg")) return false;
    if (f === "pos" && (!v.pol || v.pol.toLowerCase().includes("neg"))) return false;
    return !q || [v.num, v.desc, v.pol, ...v.fields.map((x) => t(x[1]))].join(" ").toLowerCase().includes(q);
  });
  $("count").textContent = `${rows.length}${rows.length !== items.length ? " of " + items.length : ""}`;
  const list = $("list"); list.replaceChildren();
  if (!items.length) return list.append(empty("Nothing here yet", "Tap the gear, then import your JSON file."));
  if (!rows.length) return list.append(empty("No matches", "Try a different search or filter."));
  rows.forEach((v) => {
    const c = h("article", "entry"), top = h("div", "entry-top");
    const n = h("button", "num", v.num);
    n.title = "Copy"; n.onclick = () => { navigator.clipboard?.writeText(v.num).then(() => toast(`Copied ${v.num}`)).catch(() => {}); };
    top.append(n, h("p", "desc", v.desc)); c.append(top);
    v.fields.forEach(([l, val]) => t(val) && c.append(h("div", "label", l), h("p", "val", t(val))));
    if (v.pol) c.append(h("span", `pill ${v.pol.toLowerCase().includes("neg") ? "negative" : "positive"}`, v.pol));
    list.append(c);
  });
}

async function setDate(p, date, msg) {
  if (!(await guard())) return;
  const prev = p.lastUpdated ?? null;
  try {
    await col().doc(p.id).update({ lastUpdated: date, updatedBy: S.emp });
    toast(msg, () => guard().then((ok) => ok && col().doc(p.id).update({ lastUpdated: prev, updatedBy: S.emp })));
  } catch (e) { toast("Couldn't save: " + e.message); }
}

const SORTS = [
  ["attention", "Needs attention first"],
  ["oldest", "Oldest update first"],
  ["newest", "Newest update first"],
  ["number", "POG number"],
  ["name", "Name A–Z"],
  ["revision", "Latest revision first"],
];
const byNum = (a, b) => t(a.pogNumber).localeCompare(t(b.pogNumber), undefined, { numeric: true });
const upd = (p) => p.lastUpdated || "";
const attn = (p) => (isRev(p) ? 0 : { never: 1, overdue: 2, current: 3 }[group(p)]);
const sorters = {
  attention: (a, b) => attn(a) - attn(b) || upd(a).localeCompare(upd(b)) || byNum(a, b),
  oldest: (a, b) => upd(a).localeCompare(upd(b)) || byNum(a, b),
  newest: (a, b) => upd(b).localeCompare(upd(a)) || byNum(a, b),
  number: byNum,
  name: (a, b) => t(a.pogName).localeCompare(t(b.pogName)) || byNum(a, b),
  revision: (a, b) => (b.revisionDate || "").localeCompare(a.revisionDate || "") || byNum(a, b),
};

function setGoal(v) {
  S.goal = Math.min(200, Math.max(1, v));
  store.set(K.goal, S.goal);
  render();
}

function goalCard(done) {
  const card = h("div", "goal"), row = h("div", "goal-row"), bar = h("div", "bar"), fill = h("i");
  fill.style.width = Math.min(100, Math.round((done / S.goal) * 100)) + "%";
  bar.append(fill);
  const text = h("div");
  text.append(h("b", "", `${done} of ${S.goal} this week`), h("span", "goal-msg", done >= S.goal ? "Goal reached" : `${S.goal - done} to go`));
  const minus = h("button", "step", "−"), plus = h("button", "step", "+");
  minus.setAttribute("aria-label", "Lower weekly goal");
  plus.setAttribute("aria-label", "Raise weekly goal");
  minus.onclick = () => setGoal(S.goal - 1);
  plus.onclick = () => setGoal(S.goal + 1);
  const steps = h("div", "goal-steps");
  steps.append(minus, plus);
  row.append(text, steps);
  card.append(row, bar);
  return card;
}

function editRow(p) {
  const ed = h("div", "edit"), d = h("input");
  d.type = "date";
  d.value = p.lastUpdated || todayStr();
  const save = h("button", "btn primary", "Save date");
  save.onclick = () => d.value && setDate(p, d.value, `POG ${p.pogNumber} date set to ${d.value}`);
  const clr = h("button", "btn", "Clear date");
  clr.disabled = !p.lastUpdated;
  clr.onclick = () => setDate(p, null, `POG ${p.pogNumber} date cleared`);
  const del = h("button", "btn danger", "Delete");
  del.onclick = async () => {
    if (!confirm(`Delete POG ${p.pogNumber} (${p.pogName})? This removes it for everyone.`) || !(await guard())) return;
    const copy = { ...p };
    delete copy.id;
    try {
      await col().doc(p.id).delete();
      S.open = null;
      toast(`Deleted POG ${p.pogNumber}`, () => guard().then((ok) => ok && col().doc(p.id).set(copy)));
    } catch (e) { toast("Couldn't delete: " + e.message); }
  };
  ed.append(d, save, clr, del);
  return ed;
}

function renderPog() {
  const q = S.q.toLowerCase(), f = S.filter.pog, wk = weekStart();
  const n = { all: S.pogs.length, never: 0, overdue: 0, current: 0, rev: 0, week: 0 };
  S.pogs.forEach((p) => {
    n[group(p)]++;
    if (isRev(p)) n.rev++;
    if (upd(p) >= wk) n.week++;
  });
  chips([["all", `All ${n.all}`], ["rev", `Revised ${n.rev}`], ["never", `Never ${n.never}`], ["overdue", `Overdue ${n.overdue}`], ["current", `Current ${n.current}`], ["week", `This week ${n.week}`]]);
  const pass = (p) => f === "all" || (f === "rev" ? isRev(p) : f === "week" ? upd(p) >= wk : group(p) === f);
  const rows = S.pogs
    .filter((p) => pass(p) && (!q || `${p.pogNumber} ${p.pogName} ${p.description ?? ""} ${p.planogram ?? ""}`.toLowerCase().includes(q)))
    .sort(sorters[S.sort] || sorters.attention);
  $("count").textContent = `${rows.length} of ${n.all}`;
  const list = $("list");
  list.replaceChildren(goalCard(n.week));
  if (!S.pogs.length) return list.append(empty("No shared POGs yet", "Tap ＋ to add the first one."));
  if (!rows.length) return list.append(empty("No matches", "Try a different search or filter."));
  rows.forEach((p) => {
    const c = h("article", "entry"), top = h("div", "entry-top");
    top.append(h("span", "num", t(p.pogNumber)), h("p", "desc", t(p.pogName)));
    c.append(top);
    if (p.description) c.append(h("p", "meta", [t(p.description), p.planogram, p.revisionDate && "Rev " + p.revisionDate].filter(Boolean).join(" · ")));
    const foot = h("div", "pog-foot"), pills = h("div", "pills"), [label, cls] = status(p);
    pills.append(h("span", `pill ${cls}`, p.lastUpdated ? `${label} · ${p.lastUpdated}` : label));
    if (isRev(p)) pills.append(h("span", "pill blue", `New revision ${p.revisionDate}`));
    const acts = h("div", "pog-acts"), today = p.lastUpdated === todayStr();
    const done = h("button", "btn primary", today ? "Done today ✓" : "Update today");
    done.disabled = today;
    done.onclick = () => setDate(p, todayStr(), `POG ${p.pogNumber} updated today`);
    const more = h("button", "btn", S.open === p.id ? "Close" : "More");
    more.onclick = () => { S.open = S.open === p.id ? null : p.id; render(); };
    acts.append(done, more);
    foot.append(pills, acts);
    c.append(foot);
    if (S.open === p.id) c.append(editRow(p));
    list.append(c);
  });
}

function render() {
  $("title").textContent = TITLES[S.tab];
  $("fab").hidden = S.tab !== "pog";
  $("search").hidden = S.tab === "map";
  $("sort").hidden = S.tab !== "pog";
  $("search").placeholder = S.tab === "pog" ? "Search POG number or name" : "Search";
  document.querySelectorAll(".nav button").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.tab));
  S.tab === "pog" ? renderPog() : S.tab === "map" ? renderMap() : renderRef(S.tab);
}

const RANK = { rev: 5, red: 4, never: 3, yellow: 2, green: 1 };
const PILL = { rev: "blue", red: "red", never: "gray", yellow: "yellow", green: "green" };
const HEX = { rev: "#2d6cdf", red: "#b4232c", never: "#7c5cff", yellow: "#d98a00", green: "#157347" };
const LEGEND = [["red", "Overdue"], ["rev", "Revised"], ["never", "Never"], ["yellow", "Due soon"], ["green", "Current"]];
const VIEWS = [["heat", "Heat"], ["outline", "Outline"], ["plain", "Plain"]];
const MV = { s: 1, x: 0, y: 0, d: 0, cum: 0, min: 0.2, data: undefined, v: null, fitted: false, full: false, pick: null, pickAt: -1, states: {}, cnt: {} };

const pogState = (p) => {
  if (isRev(p)) return "rev";
  const d = daysAgo(p.lastUpdated);
  return d === null ? "never" : d <= 30 ? "green" : d <= 60 ? "yellow" : "red";
};

async function fetchMap() {
  let cached = null;
  try { cached = JSON.parse(store.get(K.map)); } catch {}
  let meta;
  try {
    meta = await mapCol().doc("meta").get();
  } catch (err) {
    if (cached) return cached.d;
    throw err;
  }
  if (meta.exists) {
    const m = meta.data();
    if (cached && cached.v === m.updatedAt) return cached.d;
    const parts = await Promise.all(Array.from({ length: m.parts }, (_, i) => mapCol().doc("img" + i).get()));
    const d = { w: m.w, h: m.h, marks: JSON.parse(m.marks), img: `data:${m.mime};base64,${parts.map((p) => p.data().data).join("")}` };
    store.set(K.map, JSON.stringify({ v: m.updatedAt, d }));
    return d;
  }
  const r = await fetch("map.json");
  if (!r.ok) throw new Error("No map found");
  return r.json();
}

async function loadMap() {
  MV.data = false;
  try { MV.data = await fetchMap(); } catch { MV.data = null; }
  render();
}

async function saveMap(jsonFile, imgFile) {
  if (!(await guard())) return;
  const d = JSON.parse(await jsonFile.text());
  if (!(d.w > 0 && d.h > 0 && Array.isArray(d.marks) && d.marks.length)) throw new Error("That map.json isn't a valid map file");
  const url = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(imgFile);
  });
  const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(url);
  if (!m) throw new Error("Couldn't read the image");
  const size = 600000, parts = Math.ceil(m[2].length / size);
  if (parts > 6) throw new Error("The image is too large. Keep it under about 2.5 MB.");
  const old = await mapCol().get(), batch = db.batch();
  for (let i = 0; i < parts; i++) batch.set(mapCol().doc("img" + i), { i, data: m[2].slice(i * size, (i + 1) * size) });
  batch.set(mapCol().doc("meta"), { w: d.w, h: d.h, marks: JSON.stringify(d.marks), parts, mime: m[1], updatedAt: Date.now(), updatedBy: S.emp });
  old.docs.forEach((x) => {
    if (x.id !== "meta" && !(x.id.startsWith("img") && Number(x.id.slice(3)) < parts)) batch.delete(x.ref);
  });
  await batch.commit();
  store.del(K.map);
  Object.assign(MV, { data: undefined, v: null, fitted: false, offEl: null, pick: null, pickAt: -1 });
}

const applyMap = () => (MV.stage.style.transform = `translate(${MV.x}px,${MV.y}px) scale(${MV.s})`);

function fitMap() {
  const r = MV.v.getBoundingClientRect(), d = MV.data;
  MV.s = Math.min(r.width / d.w, r.height / d.h);
  MV.min = MV.s * 0.9;
  MV.x = (r.width - d.w * MV.s) / 2;
  MV.y = (r.height - d.h * MV.s) / 2;
  applyMap();
}

function zoomAt(f, cx, cy) {
  const s = Math.min(8, Math.max(MV.min, MV.s * f)), k = s / MV.s;
  MV.x = cx - (cx - MV.x) * k;
  MV.y = cy - (cy - MV.y) * k;
  MV.s = s;
  applyMap();
}

function toggleFull() {
  MV.full = !MV.full;
  MV.v.classList.toggle("full", MV.full);
  document.body.classList.toggle("lock", MV.full);
  requestAnimationFrame(fitMap);
}

function focusMark(m) {
  const r = MV.v.getBoundingClientRect(), cx = m[1] + m[3] / 2, cy = m[2] + m[4] / 2;
  MV.s = Math.max(MV.s, 3.5);
  MV.x = r.width / 2 - cx * MV.s;
  MV.y = r.height * 0.4 - cy * MV.s;
  MV.stage.classList.add("anim");
  applyMap();
  setTimeout(() => MV.stage.classList.remove("anim"), 320);
}

function showCap() {
  const n = MV.pick;
  if (!n) {
    MV.cap.hidden = true;
    MV.ring.setAttribute("r", 0);
    return;
  }
  const m = MV.data.marks[MV.pickAt], es = S.pogs.filter((p) => t(p.pogNumber) === n);
  MV.ring.setAttribute("cx", m[1] + m[3] / 2);
  MV.ring.setAttribute("cy", m[2] + m[4] / 2);
  MV.ring.setAttribute("r", 15);
  const name = es.length ? ` · ${t(es[0].pogName)}${es.length > 1 ? ` +${es.length - 1}` : ""}` : " · not in tracker";
  MV.capTitle.replaceChildren(h("b", "", `POG ${n}`), document.createTextNode(name));
  MV.cap.hidden = false;
}

function pickMark(i) {
  MV.pick = MV.data.marks[i][0];
  MV.pickAt = i;
  focusMark(MV.data.marks[i]);
  showCap();
}

function buildMap() {
  const d = MV.data, v = h("div", "mapview"), stage = h("div", "mapstage"), img = h("img", "mapimg");
  stage.style.width = d.w + "px";
  stage.style.height = d.h + "px";
  img.src = d.img;
  img.alt = "Store map";
  img.draggable = false;
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${d.w} ${d.h}`);
  svg.setAttribute("class", "mapsvg");
  const defs = Object.entries({ red: "--bad", rev: "--rev", never: "--never", yellow: "--warn", green: "--ok" })
    .map(([k, c]) => `<radialGradient id="g-${k}"><stop offset="0" style="stop-color:var(${c});stop-opacity:.85"/><stop offset="1" style="stop-color:var(${c});stop-opacity:0"/></radialGradient>`).join("");
  let glows = "", rects = "", hits = "";
  d.marks.forEach(([, x, y, w, hh], i) => {
    const cx = x + w / 2, cy = y + hh / 2;
    glows += `<circle class="gl" cx="${cx}" cy="${cy}" r="22"/>`;
    rects += `<rect class="rc" x="${x - 1.5}" y="${y - 1.5}" width="${w + 3}" height="${hh + 3}" rx="2"/>`;
    hits += `<circle class="hit" data-i="${i}" cx="${cx}" cy="${cy}" r="13"/>`;
  });
  svg.innerHTML = `<defs>${defs}</defs><g>${glows}</g><g>${rects}</g><circle class="ring" r="0"/><g>${hits}</g>`;
  const q = (s) => [...svg.querySelectorAll(s)];
  MV.gl = q(".gl");
  MV.rc = q(".rc");
  MV.hit = q(".hit");
  MV.ring = svg.querySelector(".ring");
  stage.append(img, svg);
  v.append(stage);

  const tools = h("div", "maptools"), seg = h("div", "seg"), filter = h("select");
  filter.setAttribute("aria-label", "Zone filter");
  VIEWS.forEach(([k, l]) => {
    const b = h("button", "", l);
    b.dataset.view = k;
    b.onclick = () => { S.view = k; store.set(K.view, k); renderMap(); };
    seg.append(b);
  });
  filter.onchange = () => { S.filter.map = filter.value; renderMap(); };
  tools.append(seg, filter);

  const ctl = h("div", "mapctl"), mid = () => [v.clientWidth / 2, v.clientHeight / 2];
  [["＋", () => zoomAt(1.5, ...mid())], ["－", () => zoomAt(1 / 1.5, ...mid())], ["Fit", fitMap], ["Full", toggleFull], ["Save", exportMap]].forEach(([l, fn]) => {
    const b = h("button", "", l);
    b.onclick = fn;
    ctl.append(b);
  });

  const cap = h("div", "mapcap"), capTitle = h("div", "capt"), capBtn = h("button", "btn primary", "Details");
  capBtn.onclick = () => MV.pick && openZone(MV.pick);
  cap.hidden = true;
  cap.append(capTitle, capBtn);
  v.append(tools, ctl, cap);

  const P = new Map();
  v.onpointerdown = (e) => {
    if (e.target.closest(".mapctl, .maptools, .mapcap")) return;
    if (!P.size) MV.cum = 0;
    P.set(e.pointerId, [e.clientX, e.clientY]);
  };
  v.onpointermove = (e) => {
    const o = P.get(e.pointerId);
    if (!o) return;
    P.set(e.pointerId, [e.clientX, e.clientY]);
    if (P.size === 1) {
      const dx = e.clientX - o[0], dy = e.clientY - o[1];
      MV.cum += Math.abs(dx) + Math.abs(dy);
      MV.x += dx;
      MV.y += dy;
      applyMap();
    } else if (P.size === 2) {
      const [a, b] = [...P.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]), rc = v.getBoundingClientRect();
      if (MV.d) zoomAt(dist / MV.d, (a[0] + b[0]) / 2 - rc.left, (a[1] + b[1]) / 2 - rc.top);
      MV.d = dist;
      MV.cum = 99;
    }
  };
  v.onpointerup = v.onpointercancel = (e) => { P.delete(e.pointerId); MV.d = 0; };
  v.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rc = v.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - rc.left, e.clientY - rc.top);
  }, { passive: false });
  svg.addEventListener("click", (e) => {
    if (MV.cum >= 8) return;
    const hit = e.target.closest(".hit");
    if (hit) return pickMark(+hit.dataset.i);
    MV.pick = null;
    showCap();
  });
  Object.assign(MV, { v, stage, img, seg, filter, cap, capTitle });
}

function exportMap() {
  if (!MV.img.complete) return toast("Map is still loading");
  const d = MV.data, k = 4, top = 170, c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = d.w * k;
  c.height = d.h * k + top;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(MV.img, 0, top, d.w * k, d.h * k);
  const shown = S.view !== "plain";
  if (shown) {
    d.marks.forEach(([n, x, y, w, hh]) => {
      const s = MV.states[n];
      if (!s || (S.filter.map !== "all" && S.filter.map !== s)) return;
      const col = HEX[s], cx = (x + w / 2) * k, cy = top + (y + hh / 2) * k;
      if (S.view === "heat") {
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 22 * k);
        gr.addColorStop(0, col + "d9");
        gr.addColorStop(1, col + "00");
        g.fillStyle = gr;
        g.beginPath();
        g.arc(cx, cy, 22 * k, 0, Math.PI * 2);
        g.fill();
      }
      const rx = (x - 1.5) * k, ry = top + (y - 1.5) * k, rw = (w + 3) * k, rh = (hh + 3) * k;
      g.fillStyle = col + "66";
      g.strokeStyle = col;
      g.lineWidth = 3;
      g.fillRect(rx, ry, rw, rh);
      g.strokeRect(rx, ry, rw, rh);
    });
  }
  g.fillStyle = "#0d1b2a";
  g.font = "700 64px sans-serif";
  g.fillText("Store 592 · POG status", 40, 80);
  g.fillStyle = "#5d6b7c";
  g.font = "400 40px sans-serif";
  g.fillText(new Date().toLocaleDateString(undefined, { dateStyle: "long" }), 40, 135);
  if (shown) {
    let lx = c.width - 40;
    [...LEGEND].reverse().forEach(([key, label]) => {
      const txt = `${label} ${MV.cnt[key]}`;
      g.font = "600 38px sans-serif";
      lx -= g.measureText(txt).width;
      g.fillStyle = "#0d1b2a";
      g.fillText(txt, lx, 100);
      lx -= 54;
      g.fillStyle = HEX[key];
      g.fillRect(lx, 66, 40, 40);
      lx -= 36;
    });
  }
  c.toBlob(async (blob) => {
    const file = new File([blob], `store-map-${todayStr()}.png`, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = h("a");
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
}

function openZone(n) {
  const list = S.pogs.filter((p) => t(p.pogNumber) === n);
  $("msTitle").textContent = `POG ${n}`;
  const body = $("msBody");
  body.replaceChildren();
  if (!list.length) body.append(h("p", "muted", "This POG isn't in your tracker yet."));
  list.forEach((p) => {
    const row = h("div", "mrow"), info = h("div"), [label, cls] = status(p), today = p.lastUpdated === todayStr();
    info.append(h("b", "", t(p.pogName)), h("p", "meta", t(p.description)), h("span", `pill ${cls}`, label));
    if (isRev(p)) info.append(document.createTextNode(" "), h("span", "pill blue", "New revision"));
    const done = h("button", "btn primary", today ? "Done ✓" : "Update today");
    done.disabled = today;
    done.onclick = async () => { await setDate(p, todayStr(), `POG ${n} updated today`); openZone(n); };
    row.append(info, done);
    body.append(row);
  });
  sheet($("mapSheet"));
}

function renderMap() {
  const list = $("list");
  chips([]);
  if (MV.data === undefined) loadMap();
  if (!MV.data) {
    $("count").textContent = "";
    list.replaceChildren(empty(MV.data === null ? "No map yet" : "Loading map…", MV.data === null ? "Open Settings and choose Upload store map, or check your connection and reload." : ""));
    return;
  }
  if (!MV.v) buildMap();
  const states = {};
  S.pogs.forEach((p) => {
    const k = pogState(p), n = t(p.pogNumber);
    if (!states[n] || RANK[k] > RANK[states[n]]) states[n] = k;
  });
  MV.states = states;
  const onMap = new Set(MV.data.marks.map((m) => m[0])), f = S.filter.map, cnt = { red: 0, rev: 0, never: 0, yellow: 0, green: 0 };
  onMap.forEach((n) => states[n] && cnt[states[n]]++);
  MV.cnt = cnt;
  MV.filter.replaceChildren(...[["all", "All zones"], ...LEGEND.map(([k, l]) => [k, `${l} ${cnt[k]}`])].map(([val, l]) => {
    const o = h("option", "", l);
    o.value = val;
    return o;
  }));
  MV.filter.value = f;
  VIEWS.forEach(([k]) => MV.v.classList.toggle("v-" + k, S.view === k));
  MV.seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.view === S.view));
  $("count").textContent = `${onMap.size} zones`;
  MV.data.marks.forEach(([n], i) => {
    const k = states[n] || "none", c = `z-${k}${f === "all" || f === k ? "" : " off"}`;
    MV.gl[i].setAttribute("class", "gl " + c);
    MV.rc[i].setAttribute("class", "rc " + c);
    MV.hit[i].setAttribute("class", "hit " + c);
  });
  if (MV.v.parentNode !== list) list.replaceChildren(MV.v);
  if (!MV.fitted) {
    fitMap();
    MV.fitted = true;
  }
  if (MV.offEl) MV.offEl.remove();
  const off = Object.keys(states).filter((n) => !onMap.has(n)).sort((a, b) => a - b);
  if (off.length) {
    MV.offEl = h("div", "offmap");
    MV.offEl.append(h("p", "label", `Not on the map (${off.length})`));
    off.forEach((n) => {
      const b = h("button", `pill ${PILL[states[n]]}`, n);
      b.onclick = () => openZone(n);
      MV.offEl.append(b);
    });
    list.append(MV.offEl);
  }
  showCap();
}

document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => {
  S.tab = b.dataset.tab; S.q = ""; $("search").value = ""; store.set(K.tab, S.tab); render(); scrollTo(0, 0);
}));
$("search").oninput = (e) => { S.q = e.target.value; render(); };
$("lockForm").onsubmit = (e) => { e.preventDefault(); unlock($("empInput").value, true); };
$("gear").onclick = () => sheet($("setSheet"));
$("fab").onclick = () => sheet($("addSheet"));
$("scrim").onclick = () => sheet(null);
document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => sheet(null)));
$("lockBtn").onclick = () => { store.del(K.emp); lock(); };
$("importBtn").onclick = () => $("file").click();
$("file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = normalize(JSON.parse(await f.text()));
    store.set(K.data, JSON.stringify({ mpp: d.mpp, inventoryCodes: d.inv }));
    Object.assign(S, d); sheet(null); render();
    toast(`Imported ${d.mpp.length} MPP and ${d.inv.length} codes`);
  } catch (err) { toast(err.message || "Couldn't import file."); }
  e.target.value = "";
};
$("clearBtn").onclick = () => {
  if (!confirm("Clear local MPP and inventory data from this device?")) return;
  store.del(K.data); S.mpp = []; S.inv = []; sheet(null); render(); toast("Local data cleared");
};
$("exportBtn").onclick = () => {
  const rows = S.pogs;
  const a = h("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }));
  a.download = `pog-backup-${todayStr()}.json`; a.click(); URL.revokeObjectURL(a.href);
};
$("mapBtn").onclick = () => $("mapFile").click();
$("mapFile").onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  const json = files.find((f) => /\.json$/i.test(f.name));
  const img = files.find((f) => /^image\//.test(f.type) || /\.(webp|png|jpe?g)$/i.test(f.name));
  if (!json || !img) return toast("Pick map.json and the map image together");
  toast("Uploading map…");
  try {
    await saveMap(json, img);
    sheet(null);
    render();
    toast("Map saved to Firebase");
  } catch (err) { toast("Couldn't upload map: " + err.message); }
};
$("importPogBtn").onclick = () => $("pogFile").click();
$("pogFile").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const j = JSON.parse(await f.text()), list = Array.isArray(j) ? j : j.pogs;
    if (!Array.isArray(list) || !list.length) throw new Error('File needs a "pogs" list.');
    if (!confirm(`Add or update ${list.length} POGs in the shared list? Existing update dates are kept.`) || !(await guard())) return;
    for (let i = 0; i < list.length; i += 400) {
      const b = db.batch();
      list.slice(i, i + 400).forEach(({ id, ...r }) => id && b.set(col().doc(String(id).replaceAll("/", "-")), { ...r, updatedBy: S.emp }, { merge: true }));
      await b.commit();
    }
    sheet(null); toast(`Imported ${list.length} POGs`);
  } catch (err) { toast("Couldn't import POGs: " + err.message); }
};
$("addSheet").onsubmit = async (e) => {
  e.preventDefault();
  if (!(await guard())) return;
  const num = t($("aNum").value), name = t($("aName").value), date = t($("aDate").value) || null;
  const id = num.replaceAll("/", "-");
  if (!id || !name) return;
  try {
    await col().doc(id).set({ pogNumber: num, pogName: name, lastUpdated: date, updatedBy: S.emp }, { merge: true });
    toast(`Saved POG ${num}`);
    $("aNum").value = ""; $("aName").value = ""; $("aNum").focus();
  } catch (err) { toast("Couldn't save: " + err.message); }
};
$("aNum").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("aName").focus(); } };

$("sort").replaceChildren(...SORTS.map(([v, l]) => { const o = h("option", "", l); o.value = v; return o; }));
$("sort").value = sorters[S.sort] ? S.sort : "attention";
$("sort").onchange = (e) => { S.sort = e.target.value; store.set(K.sort, S.sort); render(); };
addEventListener("keydown", (e) => { if (e.key === "Escape" && MV.full) toggleFull(); });
loadLocal();
const tab = store.get(K.tab); if (TITLES[tab]) S.tab = tab;
const saved = t(store.get(K.emp));
saved ? unlock(saved, false) : lock();
})();
