import { h, todayStr, csvCell, parseCSV, downloadText, readFile, copyText, fmtDate, daysAgo, text } from "./util.js";
import { S } from "./state.js";
import { LIMITS, STORE_NO } from "./config.js";
import { createPogs } from "./data.js";
import { openSheet, toast } from "./ui.js";
import { stateOf, LABEL, ftOf, sanitizePog, numOf, NEEDS } from "./pogcore.js";

const HEADS = {
  pog: "pogNumber", pognumber: "pogNumber", number: "pogNumber",
  name: "pogName", pogname: "pogName", category: "pogName",
  description: "description", planogram: "planogram",
  revisiondate: "revisionDate", revision: "revisionDate",
  lastupdated: "lastUpdated", updated: "lastUpdated",
  snoozeduntil: "snoozeUntil", assignee: "assignee", pinned: "pinned", notes: "notes", id: "id",
};

function csvObjects(src) {
  const rows = parseCSV(src);
  if (rows.length < 2) throw new Error("The CSV has no data rows.");
  const cols = rows[0].map((c) => HEADS[c.toLowerCase().replace(/[^a-z]/g, "")] || null);
  if (!cols.includes("pogNumber") || !cols.includes("pogName")) throw new Error("The CSV needs a POG column and a Name column.");
  return rows.slice(1).map((r) => {
    const o = {};
    cols.forEach((k, i) => {
      const v = (r[i] || "").trim();
      if (!k || v === "") return;
      o[k] = k === "pinned" ? /^(yes|true|1|y)$/i.test(v) : v;
    });
    return o;
  });
}

export function exportCSV(list) {
  const head = ["POG", "Name", "Description", "Planogram", "Size (ft)", "Status", "Last updated", "Days since update", "Revision date", "Snoozed until", "Assignee", "Pinned", "Notes", "Updated by"];
  const lines = [head.join(",")];
  list.forEach((p) => {
    const d = daysAgo(p.lastUpdated);
    lines.push([numOf(p), p.pogName, p.description || "", p.planogram || "", ftOf(p) || "", LABEL[stateOf(p)], p.lastUpdated || "", d === null ? "" : d, p.revisionDate || "", p.snoozeUntil || "", p.assignee || "", p.pinned ? "yes" : "", p.notes || "", p.updatedBy || ""].map(csvCell).join(","));
  });
  downloadText("﻿" + lines.join("\r\n"), `pogs-${todayStr()}.csv`, "text/csv");
  toast(`Exported ${list.length} POGs`);
}

export function downloadBackup() {
  downloadText(JSON.stringify(S.pogs, null, 2), `pog-backup-${todayStr()}.json`, "application/json");
  toast(`Backed up ${S.pogs.length} POGs`);
}

export async function importPogFile(file) {
  const src = await readFile(file);
  let rows;
  if (/\.csv$/i.test(file.name) || !/^\s*[\[{]/.test(src)) rows = csvObjects(src);
  else {
    const j = JSON.parse(src);
    rows = Array.isArray(j) ? j : j.pogs;
    if (!Array.isArray(rows)) throw new Error('The file needs a "pogs" list.');
  }
  const byId = new Map();
  rows.forEach((r) => {
    const c = r && typeof r === "object" ? sanitizePog(r, LIMITS) : null;
    if (c) byId.set(c.id, c);
  });
  const clean = [...byId.values()];
  if (!clean.length) throw new Error("No valid POGs found. Each row needs a number and a name.");
  const known = new Set(S.pogs.map((p) => p.id));
  const fresh = clean.filter((c) => !known.has(c.id)).length;
  const skipped = rows.length - clean.length;
  const api = openSheet({
    title: "Import POGs",
    small: true,
    body: h(
      "div",
      { class: "stack" },
      h("p", null, `${clean.length} POGs ready: ${fresh} new, ${clean.length - fresh} already in the list.`),
      h("p", { class: "muted" }, "Existing POGs keep their update dates unless the file includes them." + (skipped ? ` ${skipped} rows were skipped because they had no number or name.` : "")),
      h(
        "div",
        { class: "row" },
        h("button", { class: "btn", type: "button", onclick: () => api.close() }, "Cancel"),
        h("button", { class: "btn primary", type: "button", onclick: async () => { api.close(); await createPogs(clean, `Imported ${clean.length} POGs`); } }, `Import ${clean.length} POGs`),
      ),
    ),
  });
}

export async function copySummary() {
  const lines = [`Store ${STORE_NO} POG status, ${fmtDate(todayStr())}`];
  const need = S.pogs.filter((p) => NEEDS.has(stateOf(p)));
  lines.push(`Needs work: ${need.length} of ${S.pogs.length}`);
  ["rev", "red", "never"].forEach((k) => {
    const g = need.filter((p) => stateOf(p) === k).sort((a, b) => numOf(a).localeCompare(numOf(b), undefined, { numeric: true }));
    if (g.length) lines.push("", `${LABEL[k]} (${g.length}):`, ...g.map((p) => `${numOf(p)} ${text(p.pogName)}`));
  });
  toast((await copyText(lines.join("\n"))) ? "Summary copied" : "Couldn't copy the summary");
}
