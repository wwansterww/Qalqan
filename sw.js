// Qalqan — service worker: сайт открывается и без интернета (проверка по правилам работает офлайн).
const CACHE = "qalqan-v23";
// Библиотеки с CDN: версии зафиксированы и проверяются по SRI
const CDN = [
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js",
  "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js",
  "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/ScrollTrigger.min.js",
  "https://cdn.jsdelivr.net/npm/lenis@1.1.14/dist/lenis.min.js",
];
const FILES = ["./", "./index.html", "./app.html", "./login.html", "./manifest.json", "./config.js",
  "./css/fonts.css", "./css/style.css", "./css/landing.css", "./css/login.css",
  "./js/analyzer.js", "./js/i18n.js", "./js/backend.js", "./js/app.js", "./js/qr.js", "./js/assistant.js", "./js/admin.js",
  "./js/landing-boot.js", "./js/landing.js", "./js/login.js",
  "./fonts/juz40-regular.woff", "./fonts/juz40-medium.woff", "./fonts/juz40-bold.woff",
  "./icon.svg", "./icon-192.png", "./icon-512.png", "./mark-white.svg", "./logo.svg", "./logo-white.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  // удаляем кэши прошлых версий (в том числе со старым названием)
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((k) => (k.startsWith("qalqan-") || k.startsWith("fraudshield-")) && k !== CACHE)
    .map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Библиотеки с CDN: версия зафиксирована, берём из кэша (ответ CORS — подходит для проверки SRI)
  if (CDN.includes(url.href)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
      if (r.ok && r.type === "cors") { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return r;
    })));
    return;
  }
  // Запросы к Supabase, DNS и другим сервисам не кэшируем: там личные данные и свежие результаты
  if (url.origin !== self.location.origin) return;
  // Свои файлы: сначала интернет (чтобы обновления доходили), без интернета — из кэша
  e.respondWith(fetch(req).then((r) => {
    if (r.ok && r.type === "basic") { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return r;
  }).catch(() => caches.match(req, { ignoreSearch: req.mode === "navigate" }).then((hit) => {
    if (hit || req.mode !== "navigate") return hit || Response.error();
    // без сети: страница приложения или входа — приложение, всё остальное — главная
    return caches.match(/\/(app|login)\.html$/.test(url.pathname) ? "./app.html" : "./index.html");
  })));
});
