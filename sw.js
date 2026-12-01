const CACHE = "qr-v9";
const SHELL = ["./", "index.html", "style.css", "manifest.json", "icon.svg", "js/app.js", "js/auth.js", "js/config.js", "js/data.js", "js/db.js", "js/detail.js", "js/geo.js", "js/health.js", "js/icons.js", "js/importer.js", "js/map.js", "js/mapdata.js", "js/pogcore.js", "js/pogs.js", "js/ref.js", "js/search.js", "js/settings.js", "js/state.js", "js/store.js", "js/theme.js", "js/today.js", "js/ui.js", "js/util.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET") return;
  const own = url.origin === location.origin;
  if (!own && url.hostname !== "www.gstatic.com") return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(req);
      if (!own && hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch (err) {
        if (hit) return hit;
        throw err;
      }
    }),
  );
});
