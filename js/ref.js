import { h, text, mark, copyText, readFile, downloadText, todayStr, plural } from "./util.js";
import { icon } from "./icons.js";
import { S, hooks } from "./state.js";
import { settings, saveSettings, saveRef } from "./store.js";
import { toast, openSheet, empty, setCount, pill } from "./ui.js";

const LABELS = { mpp: "MPP", inv: "inventory code" };

export function refItems(kind) {
  return S[kind].map((i) => {
    if (kind === "mpp") {
      return { kind, num: text(i.classNumber ?? i.class ?? i["Class #"] ?? "—"), desc: text(i.description ?? i.Description ?? "No description"), fields: [["Guideline", text(i.guideline ?? i.Guideline)]], pol: "" };
    }
    return {
      kind,
      num: text(i.codeNumber ?? i.code ?? i["Code #"] ?? "—"),
      desc: text(i.description ?? i.Description ?? "No description"),
      fields: [["Reason for use", text(i.reasonForUse ?? i.reason ?? i["Reason for use"])]],
      pol: text(i.polarity ?? i.positiveNegative ?? i["Positive/Negative"]),
    };
  });
}

const keyOf = (it) => `${it.kind}:${it.num}`;
const isNeg = (it) => it.pol.toLowerCase().includes("neg");
const UIS = {};
const expanded = new Set();
const noting = new Set();

function remember(key, kind) {
  const list = settings.recents[kind].filter((k) => k !== key);
  list.unshift(key);
  settings.recents[kind] = list.slice(0, 8);
  saveSettings();
}

function build(kind) {
  const st = S.ref[kind];
  const search = h("input", { type: "search", class: "search", placeholder: kind === "mpp" ? "Search class, description, guideline" : "Search code, description, reason", "aria-label": "Search", autocomplete: "off", oninput: (e) => { st.q = e.target.value; update(); } });
  const sort = h("select", { "aria-label": "Sort", onchange: (e) => { settings.refSort[kind] = e.target.value; saveSettings(); update(); } }, h("option", { value: "num" }, "By number"), h("option", { value: "desc" }, "By description"));
  const chips = h("div", { class: "chips" });
  const recents = h("div", { class: "recents" });
  const list = h("div", { class: "cards" });
  const root = h("div", { class: "refview" }, h("div", { class: "toolbar" }, h("div", { class: "toolrow" }, search, sort), chips, recents), list);

  function update() {
    const items = refItems(kind);
    const tokens = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    sort.value = settings.refSort[kind];
    const favs = new Set(settings.fav[kind]);
    const defs = [["all", "All"], ["fav", `Favorites ${items.filter((i) => favs.has(keyOf(i))).length}`]];
    if (kind === "inv") defs.push(["pos", "Positive"], ["neg", "Negative"]);
    chips.replaceChildren(...defs.map(([k, l]) => h("button", { class: "chip", type: "button", "aria-pressed": String(st.filter === k), onclick: () => { st.filter = k; update(); } }, l)));

    const recentItems = settings.recents[kind].map((k) => items.find((i) => keyOf(i) === k)).filter(Boolean);
    recents.replaceChildren(
      ...(recentItems.length
        ? [h("span", { class: "muted small" }, "Recent"), ...recentItems.map((i) => h("button", { class: "chip ghost", type: "button", onclick: () => { st.q = i.num; st.filter = "all"; search.value = i.num; update(); } }, i.num)), h("button", { class: "chip ghost", type: "button", "aria-label": "Clear recent", onclick: () => { settings.recents[kind] = []; saveSettings(); update(); } }, icon("x", 12))]
        : []),
    );

    const rows = items.filter((i) => {
      const key = keyOf(i);
      if (st.filter === "fav" && !favs.has(key)) return false;
      if (st.filter === "neg" && !isNeg(i)) return false;
      if (st.filter === "pos" && (!i.pol || isNeg(i))) return false;
      if (!tokens.length) return true;
      const hay = [i.num, i.desc, i.pol, settings.refNotes[key] || "", ...i.fields.map((f) => f[1])].join(" ").toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
    rows.sort((a, b) => (settings.refSort[kind] === "desc" ? a.desc.localeCompare(b.desc) : a.num.localeCompare(b.num, undefined, { numeric: true })) || a.desc.localeCompare(b.desc));
    setCount(`${rows.length}${rows.length !== items.length ? " of " + items.length : ""}`);

    if (!items.length) return list.replaceChildren(empty("Nothing here yet", "Open Settings, then Data, and import your JSON file.", h("button", { class: "btn primary", type: "button", onclick: () => hooks.go("settings") }, "Open settings")));
    if (!rows.length) return list.replaceChildren(empty("No matches", "Try a different search or filter."));
    list.replaceChildren(...rows.map((i) => card(i, tokens, favs, update)));
  }

  return { root, update, search };
}

function card(it, tokens, favs, update) {
  const key = keyOf(it);
  const open = expanded.has(key);
  const fav = favs.has(key);
  const note = settings.refNotes[key] || "";
  const long = it.fields.some((f) => f[1].length > 220);
  const toggle = () => {
    if (open) expanded.delete(key); else expanded.add(key);
    remember(key, it.kind);
    update();
  };
  const num = h("button", { class: "num", type: "button", title: "Copy number", onclick: async (e) => { e.stopPropagation(); remember(key, it.kind); toast((await copyText(it.num)) ? `Copied ${it.num}` : "Couldn't copy"); } }, mark(it.num, tokens));
  const star = h("button", { class: "icon-btn flat" + (fav ? " on" : ""), type: "button", "aria-label": fav ? "Remove favorite" : "Add favorite", "aria-pressed": String(fav), onclick: (e) => {
    e.stopPropagation();
    const set = new Set(settings.fav[it.kind]);
    if (fav) set.delete(key); else set.add(key);
    settings.fav[it.kind] = [...set];
    saveSettings();
    update();
  } }, icon("star", 18, fav ? "fill" : ""));

  const body = [h("div", { class: "entry-top" }, num, h("p", { class: "desc" }, mark(it.desc, tokens)), star)];
  it.fields.forEach(([label, val]) => {
    if (!val) return;
    body.push(h("div", { class: "label" }, label), h("p", { class: "val" + (long && !open ? " clamp" : "") }, mark(val, tokens)));
  });
  if (long) body.push(h("span", { class: "more" }, open ? "Show less" : "Show more"));
  if (it.pol) body.push(pill(isNeg(it) ? "negative" : "positive", it.pol));

  const noteBtn = h("button", { class: "btn small", type: "button", onclick: (e) => { e.stopPropagation(); if (noting.has(key)) noting.delete(key); else noting.add(key); update(); } }, icon("note", 14), note ? "Edit note" : "Add note");
  if (noting.has(key)) {
    const ta = h("textarea", { rows: 2, value: note, placeholder: "Personal note, only on this device", onclick: (e) => e.stopPropagation(), onchange: () => {
      const v = ta.value.trim();
      if (v) settings.refNotes[key] = v; else delete settings.refNotes[key];
      saveSettings();
    } });
    body.push(ta, h("div", { class: "d-row" }, h("button", { class: "btn small primary", type: "button", onclick: (e) => { e.stopPropagation(); noting.delete(key); const v = ta.value.trim(); if (v) settings.refNotes[key] = v; else delete settings.refNotes[key]; saveSettings(); update(); } }, "Done")));
  } else {
    if (note) body.push(h("p", { class: "note" }, icon("note", 14), mark(note, tokens)));
    body.push(h("div", { class: "d-row" }, noteBtn));
  }
  return h("article", { class: "entry ref" + (open ? " open" : ""), tabindex: "0", onclick: toggle, onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggle(); } } }, body);
}

export function renderRef(view, kind) {
  if (!UIS[kind]) UIS[kind] = build(kind);
  const ui = UIS[kind];
  if (view.firstChild !== ui.root) view.replaceChildren(ui.root);
  ui.update();
  return ui;
}

export function setRefQuery(kind, q) {
  S.ref[kind].q = q;
  S.ref[kind].filter = "all";
  if (UIS[kind]) UIS[kind].search.value = q;
}

function normalize(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error("That file isn't a valid MPP and codes file.");
  const mpp = d.mpp ?? d.MPP;
  const inv = d.inventoryCodes ?? d.inventory ?? d.invCodes;
  if (!Array.isArray(mpp) || !Array.isArray(inv)) throw new Error('The file needs "mpp" and "inventoryCodes" lists.');
  return { mpp, inv };
}

function diff(kind, current, incoming) {
  const view = (list) => { const saved = S[kind]; S[kind] = list; const out = refItems(kind); S[kind] = saved; return out; };
  const cur = new Map(view(current).map((it, i) => [it.num, { it, raw: current[i] }]));
  const inc = view(incoming);
  let added = 0, updated = 0, same = 0;
  const merged = current.slice();
  inc.forEach((it, i) => {
    const hit = cur.get(it.num);
    if (!hit) { added++; merged.push(incoming[i]); }
    else if (JSON.stringify(hit.raw) === JSON.stringify(incoming[i])) same++;
    else { updated++; merged[current.indexOf(hit.raw)] = incoming[i]; }
  });
  return { added, updated, same, merged };
}

export async function importRefFile(file) {
  const next = normalize(JSON.parse(await readFile(file)));
  const m = diff("mpp", S.mpp, next.mpp);
  const c = diff("inv", S.inv, next.inv);
  const apply = (mpp, inv, label) => {
    S.mpp = mpp;
    S.inv = inv;
    saveRef(mpp, inv);
    hooks.render();
    toast(label);
  };
  const line = (name, d) => h("li", null, h("b", null, name), ` ${d.added} new, ${d.updated} changed, ${d.same} unchanged`);
  const api = openSheet({
    title: "Import MPP and codes",
    small: true,
    body: h(
      "div",
      { class: "stack" },
      h("ul", { class: "plain" }, line("MPP", m), line("Codes", c)),
      h("p", { class: "muted" }, "Merge keeps entries that aren't in the file. Replace swaps everything for the file's contents."),
      h(
        "div",
        { class: "row wrap" },
        h("button", { class: "btn", type: "button", onclick: () => api.close() }, "Cancel"),
        h("button", { class: "btn", type: "button", onclick: () => { api.close(); apply(next.mpp, next.inv, `Replaced with ${plural(next.mpp.length, "MPP entry", "MPP entries")} and ${plural(next.inv.length, "code")}`); } }, "Replace all"),
        h("button", { class: "btn primary", type: "button", onclick: () => { api.close(); apply(m.merged, c.merged, `Merged: ${m.added + c.added} added, ${m.updated + c.updated} updated`); } }, "Merge"),
      ),
    ),
  });
}

export function exportRef() {
  downloadText(JSON.stringify({ mpp: S.mpp, inventoryCodes: S.inv }, null, 2), `mpp-and-codes-${todayStr()}.json`, "application/json");
  toast("Downloaded MPP and codes");
}

export const refLabel = (kind) => LABELS[kind];
