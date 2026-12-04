const CACHE_NAME = "panchayat-survey-shell-v2";
const APP_SHELL = [
  "/offline.html",
  "/icon.svg",
  "/manifest.webmanifest",
  "/survey/consent",
];
const OFFLINE_SURVEY_ROUTE = "/survey/consent";

function offlineFallback(request) {
  if (request.mode !== "navigate") return Promise.resolve(Response.error());
  return caches.match("/offline.html").then((response) => response || Response.error());
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("panchayat-survey-shell-") && key !== CACHE_NAME,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  const isPrivateRoute =
    /^\/(?:admin|super-admin|panchayat-admin|dashboard|survey)(?:\/|$)/.test(
      url.pathname,
    );
  const isApiRequest =
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    url.pathname.startsWith("/_next/data/");

  const isOfflineSurveyShell =
    request.mode === "navigate"
    && url.pathname === OFFLINE_SURVEY_ROUTE
    && !url.search;

  if (isPrivateRoute && isOfflineSurveyShell) {
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok) {
          event.waitUntil(
            caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone())),
          );
        }
        return response;
      }).catch(() =>
        caches.match(request).then((response) => response || offlineFallback(request)),
      ),
    );
    return;
  }

  if (isPrivateRoute || isApiRequest) {
    event.respondWith(fetch(request).catch(() => offlineFallback(request)));
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith("/_next/static/") ||
    ["/icon.svg", "/manifest.webmanifest"].includes(url.pathname);

  if (isStaticAsset) {
    event.respondWith(
      caches.match(request).then(
        (cachedResponse) =>
          cachedResponse ||
          fetch(request).then((response) => {
            if (response.ok) {
              event.waitUntil(
                caches
                  .open(CACHE_NAME)
                  .then((cache) => cache.put(request, response.clone())),
              );
            }
            return response;
          }),
      ),
    );
    return;
  }

  event.respondWith(
    fetch(request).catch(() => offlineFallback(request)),
  );
});
