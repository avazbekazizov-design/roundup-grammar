// Ilovaning barcha fayllarini telefonda saqlab qoʻyadi — keyin internetsiz ishlaydi.
// Yangi fayl (masalan, content/book2.js) qoʻshilsa, uni FILES ga yozing va VERSION ni oshiring.
// "roundup-paid" — obunachiga serverdan olingan pullik mavzular (app.js); u oʻchirilmaydi.
const VERSION = "ru-v40";
const FILES = [
  "./", "./index.html", "./style.css", "./app.js", "./manifest.json",
  "./config.js", "./api.js", "./auth.js", "./staff.js",
  "./content/books.js", "./content/book1.js", "./content/book2.js", "./content/book3.js", "./content/book4.js", "./content/book5.js", "./content/book6.js", "./content/scenes.js", "./content/dict.js",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable.png"
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== "roundup-paid").map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Avval saqlangan nusxa beriladi (tez va internetsiz), orqa fonda yangisi yuklab olinadi —
// keyingi ochilishda yangilangan dars va mashqlar koʻrinadi.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, { cache: "no-cache" }).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || (await cache.match("./index.html")) || Response.error();
  }));
});
