import { h, todayStr, mark, stop, buzz, fmtDate, daysAgo, text, plural } from "./util.js";
import { icon } from "./icons.js";
import { S, hooks } from "./state.js";
import { settings, saveSettings } from "./store.js";
import { LIMITS, ENTRANCE } from "./config.js";
import { patchPog, patchPogs, createPogs, deletePogs } from "./data.js";
import { openSheet, ask, toast, seg, setSeg, field, empty, pill, setCount } from "./ui.js";
import { stateOf, STATES, LABEL, NEEDS, numOf, ftOf, isUpcoming, statusText, dueText, weekBuckets, computeStats } from "./pogcore.js";
import { openPog, chooseSnooze, togglePlan } from "./detail.js";
import { exportCSV, copySummary, importPogFile, downloadBackup } from "./importer.js";
import { openHealth } from "./health.js";
import { loadMapData, posOf } from "./mapdata.js";
import { orderStops } from "./geo.js";

export const FILTERS = [
  ["all", "All"], ["needs", "Needs work"], ["rev", "Revised"], ["never", "Never"], ["red", "Overdue"], ["yellow", "Due soon"],
  ["green", "Current"], ["pinned", "Pinned"], ["mine", "Mine"], ["plan", "Plan"], ["week", "This week"], ["upcoming", "Upcoming"], ["snoozed", "Snoozed"],
];

const SORTS = [
  ["attention", "Needs attention"], ["oldest", "Oldest update"], ["newest", "Newest update"], ["overdue", "Most overdue"],
  ["number", "POG number"], ["name", "Name A to Z"], ["size", "Largest first"], ["revision", "Latest revision"], ["pinned", "Pinned first"],
];

const GROUPS = [["none", "No grouping"], ["status", "By status"], ["size", "By size"], ["category", "By category"]];
const ATT = { rev: 0, never: 1, red: 2, yellow: 3, green: 4, snoozed: 5 };
const byNum = (a, b) => numOf(a).localeCompare(numOf(b), undefined, { numeric: true });
const upd = (p) => p.lastUpdated || "";
const age = (p) => (stateOf(p) === "snoozed" ? -1 : daysAgo(p.lastUpdated) ?? 1e9);
const attention = (a, b) => ATT[stateOf(a)] - ATT[stateOf(b)] || upd(a).localeCompare(upd(b)) || byNum(a, b);

const SORT_FN = {
  attention,
  oldest: (a, b) => (upd(a) || "9999").localeCompare(upd(b) || "9999") || byNum(a, b),
  newest: (a, b) => (upd(b) || "0000").localeCompare(upd(a) || "0000") || byNum(a, b),
  overdue: (a, b) => age(b) - age(a) || byNum(a, b),
  number: byNum,
  name: (a, b) => text(a.pogName).localeCompare(text(b.pogName)) || byNum(a, b),
  size: (a, b) => ftOf(b) - ftOf(a) || byNum(a, b),
  revision: (a, b) => (b.revisionDate || "").localeCompare(a.revisionDate || "") || byNum(a, b),
  pinned: (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || attention(a, b),
};

const hay = (p) => `${p.pogNumber} ${p.pogName} ${p.description || ""} ${p.planogram || ""} ${p.notes || ""} ${p.assignee ? "#" + p.assignee : ""}`.toLowerCase();

function passes(p, f, ctx) {
  switch (f) {
    case "all": return true;
    case "needs": return NEEDS.has(stateOf(p));
    case "pinned": return !!p.pinned;
    case "mine": return p.assignee === S.emp;
    case "plan": return ctx.plan.has(p.id);
    case "week": return ctx.week.has(p.id);
    case "upcoming": return isUpcoming(p);
    default: return stateOf(p) === f;
  }
}

const wide = () => window.matchMedia("(min-width: 760px)").matches;
const useTable = () => wide() && settings.layout !== "cards";
const ui = { root: null, shown: [] };

function context() {
  const buckets = weekBuckets(S.pogs, 1);
  return { plan: new Set(settings.plan), week: buckets[0].ids };
}

function groupItems(items) {
  const mode = settings.group;
  if (mode === "none") return [{ label: "", items }];
  const map = new Map();
  items.forEach((p) => {
    let key, label;
    if (mode === "status") { key = stateOf(p); label = LABEL[key]; }
    else if (mode === "size") { const f = ftOf(p); key = f || 1e9; label = f ? `${f} ft` : "Unknown size"; }
    else { key = text(p.pogName) || "Other"; label = key; }
    if (!map.has(key)) map.set(key, { key, label, items: [] });
    map.get(key).items.push(p);
  });
  const groups = [...map.values()];
  if (mode === "status") groups.sort((a, b) => STATES.indexOf(a.key) - STATES.indexOf(b.key));
  else if (mode === "size") groups.sort((a, b) => a.key - b.key);
  else groups.sort((a, b) => a.label.localeCompare(b.label));
  return groups;
}

function pickRow(p) {
  if (S.pog.selecting) {
    if (S.pog.sel.has(p.id)) S.pog.sel.delete(p.id); else S.pog.sel.add(p.id);
    update();
  } else openPog(p.id);
}

const quickDone = (p) => { buzz(); patchPog(p, { lastUpdated: todayStr() }, { action: "done", msg: `POG ${numOf(p)} updated today` }); };
const pinBtn = (p) => h("button", { class: "icon-btn flat" + (p.pinned ? " on" : ""), type: "button", "aria-label": p.pinned ? "Unpin" : "Pin", "aria-pressed": String(!!p.pinned), onclick: stop(() => patchPog(p, { pinned: !p.pinned }, { msg: p.pinned ? `POG ${numOf(p)} unpinned` : `POG ${numOf(p)} pinned`, undo: false })) }, icon("bookmark", 18, p.pinned ? "fill" : ""));
const check = (p) => h("input", { type: "checkbox", class: "pick", checked: S.pog.sel.has(p.id), "aria-label": `Select POG ${numOf(p)}`, onclick: (e) => e.stopPropagation(), onchange: () => pickRow(p) });

function pillsFor(p) {
  const st = stateOf(p);
  const out = [pill(st, statusText(p))];
  if (p.assignee) out.push(h("span", { class: "pill info" }, icon("user", 12), ` #${p.assignee}`));
  return out;
}

function card(p, tokens, ctx) {
  const st = stateOf(p);
  const done = p.lastUpdated === todayStr();
  const sel = S.pog.sel.has(p.id);
  const due = dueText(p);
  const meta = [p.description, p.planogram, p.revisionDate && "Rev " + fmtDate(p.revisionDate, false)].filter(Boolean).join(" · ");
  return h(
    "article",
    { class: `entry st-${st}${sel ? " sel" : ""}${ctx.plan.has(p.id) ? " planned" : ""}`, tabindex: "0", role: "button", dataset: { id: p.id }, onclick: () => pickRow(p), onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pickRow(p); } } },
    h("div", { class: "entry-top" }, S.pog.selecting ? check(p) : null, h("span", { class: "num" }, mark(numOf(p), tokens)), h("div", { class: "grow" }, h("p", { class: "desc" }, mark(text(p.pogName), tokens)), meta ? h("p", { class: "meta" }, mark(meta, tokens)) : null), pinBtn(p)),
    h("div", { class: "pills" }, pillsFor(p), due ? h("span", { class: "due" }, due) : null),
    p.notes ? h("p", { class: "note" }, icon("note", 14), mark(p.notes, tokens)) : null,
    h("div", { class: "foot" }, h("span", { class: "muted small" }, p.lastUpdated ? `Last update ${fmtDate(p.lastUpdated)}` : "No update yet"), S.pog.selecting ? null : h("button", { class: "btn primary small", type: "button", disabled: done, onclick: stop(() => quickDone(p)) }, done ? "Done today" : "Update today")),
  );
}

function tableRow(p, tokens, ctx) {
  const st = stateOf(p);
  const done = p.lastUpdated === todayStr();
  const ft = ftOf(p);
  return h(
    "tr",
    { class: `st-${st}${S.pog.sel.has(p.id) ? " sel" : ""}${ctx.plan.has(p.id) ? " planned" : ""}`, tabindex: "0", onclick: () => pickRow(p), onkeydown: (e) => { if (e.target === e.currentTarget && e.key === "Enter") pickRow(p); } },
    S.pog.selecting ? h("td", { class: "c-pick" }, check(p)) : null,
    h("td", { class: "c-pin" }, pinBtn(p)),
    h("td", { class: "c-num" }, h("span", { class: "num" }, mark(numOf(p), tokens))),
    h("td", { class: "c-name" }, h("b", null, mark(text(p.pogName), tokens)), p.description ? h("small", null, mark(p.description, tokens)) : null, p.notes ? h("small", { class: "note-inline" }, icon("note", 12), mark(p.notes, tokens)) : null),
    h("td", { class: "c-size" }, ft ? `${ft} ft` : ""),
    h("td", { class: "c-status" }, pillsFor(p)),
    h("td", { class: "c-date" }, p.lastUpdated ? fmtDate(p.lastUpdated) : "", h("small", null, dueText(p))),
    h("td", { class: "c-rev" }, p.revisionDate ? fmtDate(p.revisionDate, false) : ""),
    h("td", { class: "c-by" }, p.updatedBy ? `#${p.updatedBy}` : ""),
    h("td", { class: "c-act" }, S.pog.selecting ? null : h("button", { class: "btn primary small", type: "button", disabled: done, onclick: stop(() => quickDone(p)) }, done ? "Done" : "Update")),
  );
}

function listNode(groups, tokens, ctx) {
  if (useTable()) {
    const cols = (S.pog.selecting ? 1 : 0) + 9;
    const head = h("tr", null, S.pog.selecting ? h("th", { class: "c-pick" }) : null, h("th", { class: "c-pin" }), h("th", null, "POG"), h("th", null, "Name"), h("th", null, "Size"), h("th", null, "Status"), h("th", null, "Updated"), h("th", null, "Revision"), h("th", null, "By"), h("th", null));
    const body = h("tbody");
    groups.forEach((g) => {
      if (g.label) body.append(h("tr", { class: "grouprow" }, h("td", { colspan: cols }, g.label, h("span", { class: "gcount" }, `${g.items.length} · ${g.items.reduce((s, p) => s + ftOf(p), 0)} ft`))));
      g.items.forEach((p) => body.append(tableRow(p, tokens, ctx)));
    });
    return h("div", { class: "tablewrap" }, h("table", { class: "pogtable" }, h("thead", null, head), body));
  }
  const out = h("div", { class: "cards" });
  groups.forEach((g) => {
    if (g.label) out.append(h("h3", { class: "group" }, g.label, h("span", { class: "gcount" }, `${g.items.length} · ${g.items.reduce((s, p) => s + ftOf(p), 0)} ft`)));
    g.items.forEach((p) => out.append(card(p, tokens, ctx)));
  });
  return out;
}

function build() {
  const search = h("input", { type: "search", class: "search", placeholder: "Search number, name, notes", "aria-label": "Search POGs", autocomplete: "off", oninput: (e) => { S.pog.q = e.target.value; update(); } });
  const sort = h("select", { "aria-label": "Sort POGs", onchange: (e) => { settings.sort = e.target.value; saveSettings(); update(); } }, SORTS.map(([v, l]) => h("option", { value: v }, l)));
  const group = h("select", { "aria-label": "Group POGs", onchange: (e) => { settings.group = e.target.value; saveSettings(); update(); } }, GROUPS.map(([v, l]) => h("option", { value: v }, l)));
  const layout = h("div", { class: "only-wide" }, seg([["auto", "Auto"], ["cards", "Cards"], ["table", "Table"]], settings.layout, (v) => { settings.layout = v; saveSettings(); update(); }));
  const chips = h("div", { class: "chips" });
  const goal = h("div", { class: "goalstrip" });
  const summary = h("div", { class: "summary" });
  const list = h("div", { class: "listhost" });
  const bulk = h("div", { class: "bulkbar", hidden: true });
  const root = h("div", { class: "pogview" }, h("div", { class: "toolbar" }, goal, h("div", { class: "toolrow" }, search), chips, h("div", { class: "toolrow selects" }, sort, group, layout), summary), list, bulk);
  return { root, search, sort, group, layout, chips, goal, summary, list, bulk };
}

function bulkBar() {
  const n = S.pog.sel.size;
  const b = ui.bulk;
  b.hidden = !S.pog.selecting;
  if (!S.pog.selecting) return;
  const sel = () => S.pogs.filter((p) => S.pog.sel.has(p.id));
  const after = (ok) => { if (ok) { S.pog.sel.clear(); update(); } };
  const dis = n === 0;
  b.replaceChildren(
    h("span", { class: "bulk-count" }, `${n} selected`),
    h("button", { class: "btn small", type: "button", onclick: () => { ui.shown.forEach((p) => S.pog.sel.add(p.id)); update(); } }, "Select shown"),
    h("button", { class: "btn small primary", type: "button", disabled: dis, onclick: async () => after(await patchPogs(sel(), { lastUpdated: todayStr() }, { action: "done", msg: `${plural(n, "POG")} updated today` })) }, "Update today"),
    h("button", { class: "btn small", type: "button", disabled: dis, onclick: async () => after(await patchPogs(sel(), { pinned: true }, { msg: `${plural(n, "POG")} pinned` })) }, "Pin"),
    h("button", { class: "btn small", type: "button", disabled: dis, onclick: () => { togglePlan(sel().map((p) => p.id), true); toast(`${plural(n, "POG")} added to plan`); } }, "Add to plan"),
    h("button", { class: "btn small", type: "button", disabled: dis, onclick: () => chooseSnooze(sel()) }, "Snooze"),
    h("button", { class: "btn small danger", type: "button", disabled: dis, onclick: async () => { if (await ask({ title: "Delete POGs", message: `Delete ${plural(n, "POG")}? This removes them for everyone.`, ok: "Delete", danger: true })) after(await deletePogs(sel(), `Deleted ${plural(n, "POG")}`)); } }, "Delete"),
    h("button", { class: "btn small", type: "button", onclick: () => { S.pog.selecting = false; S.pog.sel.clear(); hooks.render(); } }, "Done"),
  );
}

export function update() {
  const ctx = context();
  const counts = {};
  FILTERS.forEach(([k]) => (counts[k] = 0));
  S.pogs.forEach((p) => FILTERS.forEach(([k]) => { if (passes(p, k, ctx)) counts[k]++; }));
  if (!FILTERS.some(([k]) => k === settings.pogFilter)) settings.pogFilter = "all";
  const f = settings.pogFilter;

  ui.chips.replaceChildren(...FILTERS.filter(([k]) => counts[k] > 0 || k === f || k === "all").map(([k, l]) => h("button", { class: "chip", type: "button", "aria-pressed": String(f === k), onclick: () => { settings.pogFilter = k; saveSettings(); update(); } }, l, k === "all" ? null : h("b", null, counts[k]))));
  ui.sort.value = settings.sort;
  ui.group.value = settings.group;
  setSeg(ui.layout.firstChild, settings.layout);

  const tokens = S.pog.q.toLowerCase().split(/\s+/).filter(Boolean);
  let items = S.pogs.filter((p) => passes(p, f, ctx) && tokens.every((t) => hay(p).includes(t)));
  if (f === "plan") {
    const order = new Map(settings.plan.map((id, i) => [id, i]));
    items.sort((a, b) => order.get(a.id) - order.get(b.id));
  } else items.sort(SORT_FN[settings.sort] || SORT_FN.attention);
  ui.shown = items;

  const st = computeStats(S.pogs);
  const week = ctx.week.size;
  const pct = Math.min(100, Math.round((week / settings.goal) * 100));
  ui.goal.replaceChildren(h("div", { class: "goalstrip-text" }, h("b", null, `${week} of ${settings.goal} this week`), h("span", { class: "muted small" }, week >= settings.goal ? "Goal reached" : `${settings.goal - week} to go`)), h("div", { class: "bar" }, h("i", { style: { width: pct + "%" } })));
  const needFt = items.reduce((s, p) => (NEEDS.has(stateOf(p)) ? s + ftOf(p) : s), 0);
  ui.summary.replaceChildren(h("span", null, `${items.length} of ${S.pogs.length} shown`), needFt ? h("span", null, `${needFt} ft needing work in view`) : null, h("span", null, `${st.compliance}% current`));
  setCount(`${items.length} of ${S.pogs.length}`);

  if (!S.loaded) ui.list.replaceChildren(empty("Loading POGs", "Connecting to the shared list."));
  else if (!S.pogs.length) ui.list.replaceChildren(empty("No POGs yet", "Add one, paste a list, or import a file.", h("button", { class: "btn primary", type: "button", onclick: () => openAdd() }, "Add POGs")));
  else if (!items.length) ui.list.replaceChildren(empty(f === "plan" ? "No plan yet" : "No matches", f === "plan" ? "Open Tools and choose Build week plan." : "Try a different search or filter."));
  else ui.list.replaceChildren(listNode(groupItems(items), tokens, ctx));
  bulkBar();
}

export function renderPogs(view) {
  if (!ui.root) Object.assign(ui, build(), { shown: [] });
  if (view.firstChild !== ui.root) view.replaceChildren(ui.root);
  update();
}

export function focusSearch() {
  if (ui.search) ui.search.focus();
}

export function setPogQuery(q, filter) {
  S.pog.q = q || "";
  if (filter) { settings.pogFilter = filter; saveSettings(); }
  if (ui.search) ui.search.value = S.pog.q;
}

export function pogActions() {
  return [
    h("button", { class: "icon-btn" + (S.pog.selecting ? " on" : ""), type: "button", "aria-label": "Select several POGs", "aria-pressed": String(S.pog.selecting), title: "Select several", onclick: () => { S.pog.selecting = !S.pog.selecting; S.pog.sel.clear(); hooks.render(); } }, icon("select", 20)),
    h("button", { class: "icon-btn", type: "button", "aria-label": "POG tools", title: "Tools", onclick: openTools }, icon("tools", 20)),
    h("button", { class: "icon-btn accent", type: "button", "aria-label": "Add POG", title: "Add POG", onclick: () => openAdd() }, icon("plus", 20)),
  ];
}

function tool(iconName, title, sub, fn, api) {
  return h("button", { class: "tool", type: "button", onclick: () => { api.close(); fn(); } }, icon(iconName, 20), h("span", null, h("b", null, title), h("small", null, sub)));
}

function openTools() {
  const pick = (file) => { const f = file.files[0]; file.value = ""; if (f) importPogFile(f).catch((e) => toast(e.message || "Couldn't read that file.")); };
  const input = h("input", { type: "file", accept: ".json,.csv,application/json,text/csv", hidden: true, onchange: () => pick(input) });
  const api = openSheet({
    title: "POG tools",
    body: h(
      "div",
      { class: "tools" },
      tool("route", "Build week plan", "Pick the most urgent POGs in walking order", () => openPlanBuilder(), { close: () => api.close() }),
      tool("plus", "Add several POGs", "Paste a list of numbers and names", () => openAdd("paste"), { close: () => api.close() }),
      tool("download", "Export CSV", `Download the ${ui.shown.length} POGs in view`, () => exportCSV(ui.shown), { close: () => api.close() }),
      tool("copy", "Copy needs-work summary", "Plain text list for a message or email", () => copySummary(), { close: () => api.close() }),
      tool("health", "Data health check", "Duplicates, missing map spots, odd dates", () => openHealth(), { close: () => api.close() }),
      tool("upload", "Import POG file", "JSON backup or CSV, merged into the list", () => input.click(), { close: () => {} }),
      tool("download", "Download backup", "Everything in the list, as JSON", () => downloadBackup(), { close: () => api.close() }),
      input,
    ),
  });
}

async function buildPlan(n) {
  await loadMapData();
  const pool = S.pogs.filter((p) => NEEDS.has(stateOf(p)));
  pool.sort((a, b) => ATT[stateOf(a)] - ATT[stateOf(b)] || age(b) - age(a) || byNum(a, b));
  const pick = pool.slice(0, n);
  const mapW = S.map.data ? S.map.data.w : 0;
  const mapH = S.map.data ? S.map.data.h : 0;
  const located = [], rest = [];
  pick.forEach((p) => {
    const pos = posOf(numOf(p));
    if (pos) located.push({ id: p.id, x: pos.x, y: pos.y }); else rest.push(p.id);
  });
  const ordered = mapW ? orderStops(located, { x: mapW * ENTRANCE[0], y: mapH * ENTRANCE[1] }).map((s) => s.id) : located.map((s) => s.id);
  settings.plan = [...ordered, ...rest];
  saveSettings();
  settings.pogFilter = "plan";
  saveSettings();
  hooks.render();
  return pick.length;
}

export function openPlanBuilder() {
  const week = weekBuckets(S.pogs, 1)[0].ids.size;
  const input = h("input", { type: "number", min: 1, max: 100, value: Math.max(1, Math.min(100, settings.goal - week || settings.goal)), "aria-label": "Number of POGs" });
  const remaining = settings.plan.filter((id) => { const p = S.pogs.find((x) => x.id === id); return p && p.lastUpdated !== todayStr(); }).length;
  const api = openSheet({
    title: "Week plan",
    small: true,
    body: h(
      "div",
      { class: "stack" },
      h("p", { class: "muted" }, "Picks revised, never-updated and overdue POGs, most urgent first, then orders them along the shortest walk from the entrance."),
      field("How many POGs", input),
      remaining ? h("p", { class: "muted small" }, `Your current plan has ${remaining} left. Building a new one replaces it.`) : null,
      h(
        "div",
        { class: "row wrap" },
        settings.plan.length ? h("button", { class: "btn", type: "button", onclick: () => { settings.plan = []; saveSettings(); api.close(); hooks.render(); toast("Plan cleared"); } }, "Clear plan") : null,
        h("button", { class: "btn primary", type: "button", onclick: async () => { const n = Math.max(1, Math.min(100, Math.round(Number(input.value) || 0))); api.close(); const made = await buildPlan(n); toast(made ? `Plan ready with ${plural(made, "POG")}` : "Nothing needs work right now"); } }, "Build plan"),
      ),
    ),
  });
  input.select();
}

function parsePaste(src) {
  const rows = [], bad = [];
  src.split(/\r?\n/).forEach((line) => {
    const t = line.trim();
    if (!t) return;
    const m = /^([^\s,;\t]+)\s*[,;\t ]\s*(.+)$/.exec(t);
    if (!m) { bad.push(t); return; }
    const number = m[1].slice(0, LIMITS.number);
    const name = m[2].trim().slice(0, LIMITS.name);
    const id = number.replaceAll("/", "-").slice(0, LIMITS.docId);
    rows.push({ id, pogNumber: number, pogName: name });
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return { rows: [...byId.values()], bad };
}

export function openAdd(start = "one") {
  const num = h("input", { required: true, autocomplete: "off", maxlength: LIMITS.number, inputmode: "text" });
  const name = h("input", { required: true, autocomplete: "off", maxlength: LIMITS.name });
  const desc = h("input", { autocomplete: "off", maxlength: LIMITS.desc, placeholder: "Optional, like 4Ft-84in High" });
  const date = h("input", { type: "date" });
  const save = h("button", { class: "btn primary", type: "submit" }, "Save POG");
  const one = h(
    "form",
    { class: "stack", onsubmit: async (e) => {
      e.preventDefault();
      const number = text(num.value), pogName = text(name.value);
      if (!number || !pogName) return;
      const id = number.replaceAll("/", "-").slice(0, LIMITS.docId);
      if (S.pogs.some((p) => p.id === id) && !(await ask({ title: "POG exists", message: `POG ${number} is already in the list. Update its name and details?`, ok: "Update" }))) return;
      const doc = { id, pogNumber: number, pogName };
      if (text(desc.value)) doc.description = text(desc.value);
      if (date.value) doc.lastUpdated = date.value;
      save.disabled = true;
      const ok = await createPogs([doc], `Saved POG ${number}`);
      save.disabled = false;
      if (ok) { num.value = ""; name.value = ""; desc.value = ""; num.focus(); }
    } },
    field("POG number", num),
    field("POG name", name),
    field("Description", desc),
    field("Last updated (optional)", date),
    h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => api.close() }, "Done"), save),
  );
  num.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); name.focus(); } });

  const area = h("textarea", { rows: 8, placeholder: "One per line, number then name\n12345 Writing Instruments\n23456, Binders", "aria-label": "POG list" });
  const info = h("p", { class: "muted small" }, "Nothing to add yet.");
  const go = h("button", { class: "btn primary", type: "button", disabled: true }, "Add POGs");
  let parsed = { rows: [], bad: [] };
  area.addEventListener("input", () => {
    parsed = parsePaste(area.value);
    const known = new Set(S.pogs.map((p) => p.id));
    const fresh = parsed.rows.filter((r) => !known.has(r.id)).length;
    info.textContent = parsed.rows.length ? `${fresh} new, ${parsed.rows.length - fresh} already in the list${parsed.bad.length ? `, ${parsed.bad.length} lines skipped` : ""}.` : "Nothing to add yet.";
    go.disabled = !parsed.rows.length;
    go.textContent = parsed.rows.length ? `Add ${parsed.rows.length} POGs` : "Add POGs";
  });
  go.addEventListener("click", async () => {
    go.disabled = true;
    if (await createPogs(parsed.rows, `Added ${plural(parsed.rows.length, "POG")}`)) api.close();
    else go.disabled = false;
  });
  const paste = h("div", { class: "stack" }, area, info, h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => api.close() }, "Cancel"), go));

  const panels = h("div", null, one, paste);
  const show = (v) => { one.hidden = v !== "one"; paste.hidden = v !== "paste"; (v === "one" ? num : area).focus(); };
  const api = openSheet({ title: "Add POGs", small: true, body: h("div", { class: "stack" }, seg([["one", "One POG"], ["paste", "Paste a list"]], start, show), panels) });
  one.hidden = start !== "one";
  paste.hidden = start !== "paste";
  (start === "one" ? num : area).focus();
}
