import { db, pogCol } from "./db.js";
import { S } from "./state.js";
import { LIMITS } from "./config.js";
import { guard } from "./auth.js";
import { toast } from "./ui.js";
import { todayStr, errText } from "./util.js";

const chunk = (list, n = 400) => {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};

function historyEntry(action, when) {
  return { a: action, d: when || todayStr(), by: S.emp, t: Date.now() };
}

function buildUpdate(p, patch, action) {
  const data = { ...patch, updatedBy: S.emp, updatedAt: Date.now() };
  if (action) {
    const when = action === "done" ? patch.lastUpdated : action === "snooze" ? patch.snoozeUntil : null;
    data.history = [historyEntry(action, when), ...(p.history || [])].slice(0, LIMITS.history);
  }
  return data;
}

function restoreData(p, patch) {
  const prev = {};
  Object.keys(patch).forEach((k) => { prev[k] = p[k] ?? null; });
  prev.history = p.history || [];
  prev.updatedBy = p.updatedBy || S.emp;
  prev.updatedAt = p.updatedAt ?? null;
  return prev;
}

async function commitAll(ops) {
  for (const group of chunk(ops)) {
    const batch = db.batch();
    group.forEach((fn) => fn(batch));
    await batch.commit();
  }
}

export async function patchPogs(list, patch, { action, msg, undo = true } = {}) {
  if (!list.length || !(await guard())) return false;
  try {
    const ops = [], back = [];
    list.forEach((p) => {
      const ref = pogCol().doc(p.id);
      const data = buildUpdate(p, patch, action);
      ops.push((b) => b.update(ref, data));
      back.push((b) => b.update(ref, restoreData(p, patch)));
    });
    await commitAll(ops);
    if (msg) {
      toast(msg, undo ? async () => {
        if (!(await guard())) return;
        try { await commitAll(back); } catch (e) { toast("Couldn't undo: " + errText(e)); }
      } : undefined);
    }
    return true;
  } catch (e) {
    toast("Couldn't save: " + errText(e));
    return false;
  }
}

export const patchPog = (p, patch, opts) => patchPogs([p], patch, opts);

export async function createPogs(list, msg) {
  if (!list.length || !(await guard())) return false;
  try {
    const known = new Set(S.pogs.map((p) => p.id));
    const ops = list.map(({ id, ...doc }) => {
      const data = { ...doc, updatedBy: S.emp, updatedAt: Date.now() };
      if (!known.has(id) && !("lastUpdated" in data)) data.lastUpdated = null;
      const ref = pogCol().doc(id);
      return (b) => b.set(ref, data, { merge: true });
    });
    await commitAll(ops);
    if (msg) toast(msg);
    return true;
  } catch (e) {
    toast("Couldn't save: " + errText(e));
    return false;
  }
}

export async function deletePogs(list, msg) {
  if (!list.length || !(await guard())) return false;
  try {
    const copies = list.map((p) => { const { id, ...rest } = p; return [pogCol().doc(id), rest]; });
    await commitAll(copies.map(([ref]) => (b) => b.delete(ref)));
    toast(msg, async () => {
      if (!(await guard())) return;
      try { await commitAll(copies.map(([ref, rest]) => (b) => b.set(ref, rest))); } catch (e) { toast("Couldn't undo: " + errText(e)); }
    });
    return true;
  } catch (e) {
    toast("Couldn't delete: " + errText(e));
    return false;
  }
}

export function subscribe(onChange, onError) {
  return pogCol().onSnapshot(
    { includeMetadataChanges: true },
    (snap) => {
      S.pogs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      S.loaded = true;
      S.pending = snap.metadata.hasPendingWrites;
      onChange();
    },
    onError,
  );
}
