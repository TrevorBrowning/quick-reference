import { h, mark, text } from "./util.js";
import { icon } from "./icons.js";
import { S, hooks } from "./state.js";
import { openSheet } from "./ui.js";
import { numOf } from "./pogcore.js";
import { openPog } from "./detail.js";
import { refItems, setRefQuery } from "./ref.js";

export function openSearch() {
  const input = h("input", { type: "search", class: "search", placeholder: "Search POGs, MPP and codes", "aria-label": "Search everything", autocomplete: "off" });
  const results = h("div", { class: "results", role: "listbox" });
  let items = [];
  let at = -1;
  const api = openSheet({ title: "Search", wide: true, body: h("div", { class: "palette" }, input, results) });

  const paint = () => results.querySelectorAll(".result").forEach((el, i) => el.classList.toggle("on", i === at));

  function run() {
    const tokens = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    items = [];
    results.replaceChildren();
    if (!tokens.length) return results.append(h("p", { class: "muted pad" }, "Type a POG number or name, an MPP class, or an inventory code."));
    const groups = [];
    const pogs = S.pogs
      .filter((p) => tokens.every((t) => `${p.pogNumber} ${p.pogName} ${p.description || ""} ${p.planogram || ""} ${p.notes || ""}`.toLowerCase().includes(t)))
      .sort((a, b) => numOf(a).localeCompare(numOf(b), undefined, { numeric: true }))
      .slice(0, 8)
      .map((p) => ({ title: numOf(p), sub: text(p.pogName), go: () => openPog(p.id) }));
    if (pogs.length) groups.push(["POGs", pogs]);
    ["mpp", "inv"].forEach((kind) => {
      const list = refItems(kind)
        .filter((i) => tokens.every((t) => [i.num, i.desc, i.pol, ...i.fields.map((f) => f[1])].join(" ").toLowerCase().includes(t)))
        .slice(0, 6)
        .map((i) => ({ title: i.num, sub: i.desc, go: () => { setRefQuery(kind, i.num); hooks.go(kind); } }));
      if (list.length) groups.push([kind === "mpp" ? "MPP" : "Codes", list]);
    });
    if (!groups.length) return results.append(h("p", { class: "muted pad" }, "Nothing matches."));
    groups.forEach(([label, list]) => {
      results.append(h("h4", null, label));
      list.forEach((it) => {
        const el = h("button", { class: "result", type: "button", role: "option", onclick: () => { api.close(); it.go(); } }, h("span", { class: "num" }, mark(it.title, tokens)), h("span", { class: "rtext" }, mark(it.sub, tokens)), icon("right", 16));
        results.append(el);
        items.push(it);
      });
    });
    at = 0;
    paint();
  }

  input.addEventListener("input", run);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!items.length) return;
      at = (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      paint();
      const el = results.querySelectorAll(".result")[at];
      if (el) el.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && items.length) {
      e.preventDefault();
      const it = items[Math.max(at, 0)];
      api.close();
      it.go();
    }
  });
  run();
  input.focus();
}
