import { h, todayStr, fmtDate, ago, copyText, addDays, buzz } from "./util.js";
import { icon } from "./icons.js";
import { S, hooks } from "./state.js";
import { settings, saveSettings } from "./store.js";
import { patchPog, patchPogs, deletePogs } from "./data.js";
import { openSheet, ask, toast, pill } from "./ui.js";
import { stateOf, statusText, dueText, histText, numOf, ftOf, isSnoozed } from "./pogcore.js";
import { loadMapData } from "./mapdata.js";
import { SNOOZE_FOREVER, LIMITS } from "./config.js";

let sheet = null;

export const setHash = (str) => {
  try { history.replaceState(null, "", "#" + str); } catch {}
};

export function shareLink(p) {
  return `${location.origin}${location.pathname}#pogs/${encodeURIComponent(p.id)}`;
}

export function chooseSnooze(list) {
  const apply = (until, label) => {
    api.close();
    patchPogs(list, { snoozeUntil: until }, { action: "snooze", msg: `${list.length === 1 ? "POG " + numOf(list[0]) : list.length + " POGs"} ${label}` });
  };
  const opts = [
    ["1 week", () => apply(addDays(todayStr(), 7), "snoozed for 1 week")],
    ["2 weeks", () => apply(addDays(todayStr(), 14), "snoozed for 2 weeks")],
    ["30 days", () => apply(addDays(todayStr(), 30), "snoozed for 30 days")],
    ["Not applicable", () => apply(SNOOZE_FOREVER, "marked not applicable")],
  ];
  const api = openSheet({
    title: "Snooze",
    small: true,
    body: h(
      "div",
      { class: "stack" },
      h("p", { class: "muted" }, "Snoozed POGs drop out of overdue counts and the walk route until the snooze ends."),
      opts.map(([label, fn]) => h("button", { class: "btn wide", type: "button", onclick: fn }, label)),
    ),
  });
}

export function togglePlan(ids, on) {
  const set = new Set(settings.plan);
  ids.forEach((id) => (on ? set.add(id) : set.delete(id)));
  settings.plan = [...set];
  saveSettings();
  hooks.render();
}

function histList(p) {
  const list = p.history || [];
  if (!list.length) return h("p", { class: "muted" }, "No changes recorded yet.");
  return h("ul", { class: "hist" }, list.map((e) => h("li", null, h("b", null, histText(e)), h("small", null, `#${e.by} · ${ago(e.t)}`))));
}

export function pogDetail(p) {
  const n = numOf(p);
  const st = stateOf(p);
  const today = todayStr();
  const done = p.lastUpdated === today;
  const inPlan = settings.plan.includes(p.id);
  const ft = ftOf(p);
  const onMap = S.map.byNum.has(n);

  const metaBits = [p.planogram && `Planogram ${p.planogram}`, p.revisionDate && `Revision ${fmtDate(p.revisionDate)}`, ft && `${ft} ft`].filter(Boolean).join(" · ");
  const head = h(
    "div",
    { class: "d-head" },
    h("span", { class: "num big" }, n),
    h("div", null, h("h3", null, p.pogName), p.description ? h("p", { class: "meta" }, p.description) : null, metaBits ? h("p", { class: "meta" }, metaBits) : null),
  );

  const pills = h("div", { class: "pills" }, pill(st, statusText(p)));
  if (p.assignee) pills.append(h("span", { class: "pill info" }, icon("user", 12), ` #${p.assignee}`));
  const due = dueText(p);
  if (due) pills.append(h("span", { class: "pill gray" }, due));

  const updateBtn = h("button", { class: "btn primary", type: "button", disabled: done, onclick: () => { buzz(); patchPog(p, { lastUpdated: today }, { action: "done", msg: `POG ${n} updated today` }); } }, icon("check", 16), done ? "Done today" : "Update today");
  const pinBtn = h("button", { class: "btn", type: "button", onclick: () => patchPog(p, { pinned: !p.pinned }, { msg: p.pinned ? `POG ${n} unpinned` : `POG ${n} pinned` }) }, icon("bookmark", 16, p.pinned ? "fill" : ""), p.pinned ? "Unpin" : "Pin");
  const planBtn = h("button", { class: "btn", type: "button", onclick: () => togglePlan([p.id], !inPlan) }, icon("route", 16), inPlan ? "In plan" : "Add to plan");
  const linkBtn = h("button", { class: "btn", type: "button", onclick: async () => toast((await copyText(shareLink(p))) ? "Link copied" : "Couldn't copy the link") }, icon("share", 16), "Copy link");
  const actions = h("div", { class: "d-actions" }, updateBtn, pinBtn, planBtn, linkBtn);

  const date = h("input", { type: "date", value: p.lastUpdated || today, "aria-label": "Last updated date" });
  const dateRow = h(
    "div",
    { class: "d-row" },
    date,
    h("button", { class: "btn", type: "button", onclick: () => date.value && patchPog(p, { lastUpdated: date.value }, { action: "done", msg: `POG ${n} date set to ${fmtDate(date.value)}` }) }, "Save date"),
    h("button", { class: "btn", type: "button", disabled: !p.lastUpdated, onclick: () => patchPog(p, { lastUpdated: null }, { action: "clear", msg: `POG ${n} date cleared` }) }, "Clear date"),
  );

  const snoozeRow = isSnoozed(p)
    ? h("div", { class: "d-row" }, h("span", { class: "muted" }, statusText(p)), h("button", { class: "btn", type: "button", onclick: () => patchPog(p, { snoozeUntil: null }, { action: "wake", msg: `POG ${n} snooze ended` }) }, "End snooze"))
    : h("div", { class: "d-row" }, h("button", { class: "btn", type: "button", onclick: () => chooseSnooze([p]) }, icon("clock", 16), "Snooze or mark not applicable"));

  const notes = h("textarea", { rows: 3, maxlength: LIMITS.notes, placeholder: "Notes for everyone, like waiting on fixtures or tags missing", value: p.notes || "", "aria-label": "Notes" });
  const saveNotes = h("button", { class: "btn", type: "button", disabled: true, onclick: () => patchPog(p, { notes: notes.value.trim() || null }, { msg: "Notes saved", undo: false }) }, icon("note", 16), "Save notes");
  notes.addEventListener("input", () => { saveNotes.disabled = notes.value.trim() === (p.notes || ""); });

  const mine = p.assignee === S.emp;
  const assignRow = h(
    "div",
    { class: "d-row" },
    p.assignee && !mine ? h("span", { class: "muted" }, `Assigned to #${p.assignee}`) : null,
    mine
      ? h("button", { class: "btn", type: "button", onclick: () => patchPog(p, { assignee: null }, { msg: `POG ${n} unassigned` }) }, "Unassign me")
      : h("button", { class: "btn", type: "button", onclick: () => patchPog(p, { assignee: S.emp }, { msg: p.assignee ? `POG ${n} taken over` : `POG ${n} assigned to you` }) }, icon("user", 16), p.assignee ? "Take over" : "Assign to me"),
  );

  const mapRow = onMap
    ? h("button", { class: "btn", type: "button", onclick: () => { if (sheet) sheet.close(); hooks.go("map", { focus: n }); } }, icon("map", 16), "Show on map")
    : S.map.status === "ready"
      ? h("button", { class: "btn", type: "button", onclick: () => { if (sheet) sheet.close(); hooks.placeOnMap(n); } }, icon("place", 16), "Place on map")
      : null;

  const del = h("button", {
    class: "btn danger",
    type: "button",
    onclick: async () => {
      if (await ask({ title: "Delete POG", message: `Delete POG ${n} (${p.pogName})? This removes it for everyone.`, ok: "Delete", danger: true })) {
        if (sheet) sheet.close();
        deletePogs([p], `Deleted POG ${n}`);
      }
    },
  }, icon("trash", 16), "Delete POG");

  const foot = p.updatedBy ? `Last change by #${p.updatedBy}${p.updatedAt ? " · " + ago(p.updatedAt) : ""}` : "";

  return h(
    "div",
    { class: "detail" },
    head,
    pills,
    actions,
    h("h4", null, "Update date"),
    dateRow,
    snoozeRow,
    h("h4", null, "Notes"),
    notes,
    h("div", { class: "d-row" }, saveNotes),
    h("h4", null, "Assigned to"),
    assignRow,
    mapRow ? h("div", { class: "d-row" }, mapRow) : null,
    h("h4", null, "History"),
    histList(p),
    h("div", { class: "d-row end" }, del),
    foot ? h("p", { class: "muted small" }, foot) : null,
  );
}

export function openPog(id) {
  const p = S.pogs.find((x) => x.id === id);
  if (!p) return;
  S.detailId = id;
  if (S.map.status === "idle") loadMapData();
  const title = `POG ${numOf(p)}`;
  if (sheet) {
    sheet.setTitle(title);
    sheet.setBody(pogDetail(p));
  } else {
    sheet = openSheet({
      title,
      body: pogDetail(p),
      onClose: () => {
        sheet = null;
        S.detailId = null;
        setHash(S.tab);
      },
    });
  }
  setHash(`pogs/${encodeURIComponent(id)}`);
}

export function refreshDetail() {
  if (!sheet || !S.detailId) return;
  const p = S.pogs.find((x) => x.id === S.detailId);
  if (!p) {
    if (S.loaded) sheet.close();
    return;
  }
  const a = document.activeElement;
  if (a && sheet.body.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  sheet.setBody(pogDetail(p));
}
