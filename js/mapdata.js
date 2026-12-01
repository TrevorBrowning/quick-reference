import { mapCol, db } from "./db.js";
import { S, hooks } from "./state.js";
import { KEYS } from "./config.js";
import { getJSON, setJSON, raw } from "./store.js";
import { guard } from "./auth.js";
import { readFile } from "./util.js";

function parseMarks(s) {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.filter((m) => Array.isArray(m) && m.length >= 5) : [];
  } catch {
    return [];
  }
}

function index(data, extras) {
  const marks = [...data.marks, ...extras];
  const byNum = new Map();
  marks.forEach((m, i) => {
    if (!byNum.has(m[0])) byNum.set(m[0], []);
    byNum.get(m[0]).push(i);
  });
  S.map.data = data;
  S.map.extras = extras;
  S.map.marks = marks;
  S.map.base = data.marks.length;
  S.map.byNum = byNum;
}

async function fetchMap() {
  const cached = getJSON(KEYS.map, null);
  let meta, ext;
  try {
    [meta, ext] = await Promise.all([mapCol().doc("meta").get(), mapCol().doc("extras").get()]);
  } catch (err) {
    if (cached && cached.d) return { d: cached.d, x: cached.x || [] };
    throw err;
  }
  const x = ext.exists ? parseMarks(ext.data().marks) : [];
  if (meta.exists) {
    const m = meta.data();
    if (cached && cached.v === m.updatedAt && cached.d) {
      setJSON(KEYS.map, { ...cached, x });
      return { d: cached.d, x };
    }
    const parts = await Promise.all(Array.from({ length: m.parts }, (_, i) => mapCol().doc("img" + i).get()));
    if (parts.some((p) => !p.exists)) throw new Error("The stored map is incomplete. Upload it again from Settings.");
    const d = { w: m.w, h: m.h, marks: parseMarks(m.marks), img: `data:${m.mime};base64,${parts.map((p) => p.data().data).join("")}` };
    setJSON(KEYS.map, { v: m.updatedAt, d, x });
    return { d, x };
  }
  const r = await fetch("map.json");
  if (!r.ok) throw new Error("No store map has been uploaded yet.");
  const d = await r.json();
  return { d, x };
}

let pending = null;

export function loadMapData(force = false) {
  if (S.map.status === "ready" && !force) return Promise.resolve(true);
  if (pending) return pending;
  S.map.status = "loading";
  pending = fetchMap()
    .then(({ d, x }) => {
      index(d, x);
      S.map.status = "ready";
      S.map.err = "";
      return true;
    })
    .catch((e) => {
      S.map.status = "none";
      S.map.err = e.message || "";
      return false;
    })
    .finally(() => {
      pending = null;
      hooks.render();
    });
  return pending;
}

export function posOf(number) {
  const idx = S.map.byNum.get(number);
  if (!idx || !idx.length) return null;
  const m = S.map.marks[idx[0]];
  return { x: m[1] + m[3] / 2, y: m[2] + m[4] / 2 };
}

export async function saveExtras(list) {
  if (!(await guard())) return false;
  await mapCol().doc("extras").set({ marks: JSON.stringify(list), updatedAt: Date.now(), updatedBy: S.emp });
  index(S.map.data, list);
  const cached = getJSON(KEYS.map, null);
  if (cached) setJSON(KEYS.map, { ...cached, x: list });
  return true;
}

export async function saveMapFiles(jsonFile, imgFile) {
  if (!(await guard())) return false;
  const d = JSON.parse(await readFile(jsonFile));
  if (!(d.w > 0 && d.h > 0 && Array.isArray(d.marks) && d.marks.length)) throw new Error("That map.json isn't a valid map file.");
  const url = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(imgFile);
  });
  const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(url);
  if (!m) throw new Error("Couldn't read the image.");
  const size = 600000;
  const parts = Math.ceil(m[2].length / size);
  if (parts > 6) throw new Error("The image is too large. Keep it under about 2.5 MB.");
  const old = await mapCol().get();
  const batch = db.batch();
  for (let i = 0; i < parts; i++) batch.set(mapCol().doc("img" + i), { i, data: m[2].slice(i * size, (i + 1) * size) });
  batch.set(mapCol().doc("meta"), { w: d.w, h: d.h, marks: JSON.stringify(d.marks), parts, mime: m[1], updatedAt: Date.now(), updatedBy: S.emp });
  old.docs.forEach((x) => {
    const keep = x.id === "meta" || x.id === "extras" || (x.id.startsWith("img") && Number(x.id.slice(3)) < parts);
    if (!keep) batch.delete(x.ref);
  });
  await batch.commit();
  raw.del(KEYS.map);
  S.map.status = "idle";
  S.map.data = null;
  await loadMapData(true);
  return true;
}
