const APP_CACHE = "apothecary-ledger-v1";
const FONT_CACHE = "apothecary-fonts-v1";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon.svg"
];

const OPTIONAL_ASSETS = [
  "./index_full.html",
  "./Bartender%20Recipe%20%26%20Garnish%20Instruction%20Book.pdf",
  "./Evening%20Bar%20Prep%20%26%20Ingredient%20Checklist.pdf"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP_CACHE);
      await cache.addAll(CORE_ASSETS);
      await Promise.allSettled(OPTIONAL_ASSETS.map((url) => cache.add(url)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== APP_CACHE && key !== FONT_CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Cache-First for Google Fonts stylesheets & font files
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(FONT_CACHE);
        const cached = await cache.match(request);
        const fetchAndUpdate = fetch(request)
          .then((res) => {
            if (res && (res.ok || res.type === "opaque")) {
              cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(fetchAndUpdate);
          return cached;
        }
        const networkRes = await fetchAndUpdate;
        return networkRes || Response.error();
      })()
    );
    return;
  }

  // Only handle same-origin app requests below
  if (url.origin !== self.location.origin) return;

  const isHtmlOrNavigation =
    request.mode === "navigate" ||
    url.pathname.endsWith(".html") ||
    url.pathname.endsWith("/");

  if (isHtmlOrNavigation) {
    // Network-First with Cache Fallback so online guests get updates immediately
    event.respondWith(
      (async () => {
        const cache = await caches.open(APP_CACHE);
        try {
          const fresh = await fetch(request);
          if (fresh && fresh.ok) {
            cache.put(request, fresh.clone());
          }
          return fresh;
        } catch (err) {
          const cachedExact = await cache.match(request, { ignoreSearch: true });
          if (cachedExact) return cachedExact;
          const cachedIndex = await cache.match("./index.html");
          if (cachedIndex) return cachedIndex;
          const cachedRoot = await cache.match("./");
          if (cachedRoot) return cachedRoot;
          return Response.error();
        }
      })()
    );
    return;
  }

  // Stale-While-Revalidate for other same-origin assets (icons, manifest, PDFs)
  event.respondWith(
    (async () => {
      const cache = await caches.open(APP_CACHE);
      const cached = await cache.match(request, { ignoreSearch: true });
      const networkPromise = fetch(request)
        .then((res) => {
          if (res && res.ok) {
            cache.put(request, res.clone());
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }
      const networkRes = await networkPromise;
      return networkRes || Response.error();
    })()
  );
});
