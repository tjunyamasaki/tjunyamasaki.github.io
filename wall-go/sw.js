// Keeps Wall Go playable without a connection. The deploy adds ?v=<release> to
// every script and style path below (.github/scripts/stamp-pages.mjs), and to
// this file's own address, so each release gets its own complete cache.
const CACHE = `wall-go${self.location.search}`;
const FILES = [
  "./",
  "./style.css",
  "./app.js",
  "./board.js",
  "./bot.mjs",
  "./bot-worker.js",
  "./rules.mjs",
  "../js/config.js",
  "../js/liveApp.js",
  "../js/localRoom.js",
  "../js/sessionStore.js",
  "./fonts/archivo.woff2",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((path) => new Request(path, { cache: "reload" }))))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith("wall-go") && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // The newest page when online; the saved one when offline or the network hangs.
    const fresh = fetch(request);
    const late = new Promise((resolve) => setTimeout(resolve, 4000)).then(() => saved("./"));
    event.respondWith(
      Promise.race([fresh, late.then((page) => page || fresh)]).catch(async () => (await saved("./")) || Response.error())
    );
    return;
  }
  // A versioned file never changes, so the saved copy is always right.
  const fixed = url.searchParams.has("v");
  event.respondWith(
    (async () => (fixed && (await saved(request))) || fetch(request).catch(async () => (await saved(request)) || Response.error()))()
  );
});

async function saved(request) {
  return (await caches.open(CACHE)).match(request);
}
