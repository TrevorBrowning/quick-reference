export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function orderStops(points, start) {
  const left = points.slice();
  const out = [];
  let cur = start;
  while (left.length) {
    let bi = 0, bd = Infinity;
    for (let k = 0; k < left.length; k++) {
      const d = dist(left[k], cur);
      if (d < bd) { bd = d; bi = k; }
    }
    const [p] = left.splice(bi, 1);
    out.push(p);
    cur = p;
  }
  const n = out.length;
  let improved = true, guard = 0;
  while (improved && guard++ < 8) {
    improved = false;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = i === 0 ? start : out[i - 1];
        const b = out[i], c = out[j];
        const d = j + 1 < n ? out[j + 1] : null;
        const before = dist(a, b) + (d ? dist(c, d) : 0);
        const after = dist(a, c) + (d ? dist(b, d) : 0);
        if (after + 1e-9 < before) {
          const seg = out.slice(i, j + 1).reverse();
          out.splice(i, seg.length, ...seg);
          improved = true;
        }
      }
    }
  }
  return out;
}

export function clusterRows(centers, gap = 5) {
  const sorted = centers.slice().sort((a, b) => a.y - b.y);
  const rows = [];
  let cur = null;
  for (const c of sorted) {
    if (!cur || c.y - cur.last > gap) {
      cur = { idx: [], x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, last: c.y };
      rows.push(cur);
    }
    cur.idx.push(c.i);
    cur.last = c.y;
    cur.x0 = Math.min(cur.x0, c.x - c.w / 2);
    cur.x1 = Math.max(cur.x1, c.x + c.w / 2);
    cur.y0 = Math.min(cur.y0, c.y - c.h / 2);
    cur.y1 = Math.max(cur.y1, c.y + c.h / 2);
  }
  return rows;
}
