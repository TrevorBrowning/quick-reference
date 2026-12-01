import { settings } from "./store.js";

export function applyAppearance() {
  const r = document.documentElement;
  if (settings.theme === "system") delete r.dataset.theme;
  else r.dataset.theme = settings.theme;
  r.dataset.accent = settings.accent;
  r.dataset.text = settings.text;
  r.dataset.density = settings.density;
  const bar = getComputedStyle(r).getPropertyValue("--bar").trim();
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.append(meta);
  }
  if (bar) meta.content = bar;
}
