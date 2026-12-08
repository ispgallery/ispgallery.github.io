/* ISP Gallery service worker (UX 3.2).
   - Shell + core data precached at install (versioned cache names).
   - Brand data files: stale-while-revalidate.
   - Photos: cache-first, capped at the most recent 400 entries.
   - A separate "ispg-saved" cache is managed by the page itself
     (Save brand for offline, UX 3.3); caches.match() below searches
     every cache, so saved photos are served from here too. */
var VERSION = "ispg-v1";
var CORE = VERSION + "-core";
var DATA = VERSION + "-data";
var PHOTOS = VERSION + "-photos";
var PHOTO_CAP = 400;
var PRECACHE = [
  "./",
  "./index.html",
  "./404.html",
  "./manifest.webmanifest",
  "./assets/bootstrap-lite.css",
  "./assets/favicon.svg",
  "./assets/apple-touch-icon.png",
  "./assets/img-unavailable.svg",
  "./assets/logo-chimera.png",
  "./assets/logo-tsm.png",
  "./assets/logo-unlocktool.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./data/index.json",
  "./data/search.json",
  "./data/routes-lite.json",
  "./data/photos-lite.json",
  "./data/duplicates.json"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CORE)
      .then(function (c) { return c.addAll(PRECACHE); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k.indexOf(VERSION) !== 0 && k !== "ispg-saved"; })
          .map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

function trimPhotos(cache) {
  return cache.keys().then(function (keys) {
    if (keys.length <= PHOTO_CAP) return;
    var extra = keys.slice(0, keys.length - PHOTO_CAP);
    return Promise.all(extra.map(function (k) { return cache.delete(k); }));
  });
}

self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  var path = url.pathname;

  /* Brand data: stale-while-revalidate. */
  if (/\/data\/[a-z0-9-]+\.json$/.test(path) &&
      !/(index|search|routes-lite|photos-lite|duplicates)\.json$/.test(path)) {
    e.respondWith(
      caches.open(DATA).then(function (cache) {
        return cache.match(e.request).then(function (hit) {
          var net = fetch(e.request).then(function (r) {
            if (r.ok) cache.put(e.request, r.clone());
            return r;
          }).catch(function () { return null; });
          return hit || net.then(function (r) { return r || Response.error(); });
        });
      })
    );
    return;
  }

  /* Photos: cache-first (any cache, including ispg-saved), cap runtime. */
  if (path.indexOf("/photos/") !== -1) {
    e.respondWith(
      caches.match(e.request).then(function (hit) {
        if (hit) return hit;
        return fetch(e.request).then(function (r) {
          if (r.ok) {
            var copy = r.clone();
            caches.open(PHOTOS).then(function (cache) {
              cache.put(e.request, copy);
              trimPhotos(cache);
            });
          }
          return r;
        });
      })
    );
    return;
  }

  /* Shell + core data: stale-while-revalidate, so a deploy is picked up
     on the next load while offline visits still render instantly.
     Navigations fall back to the cached 404 page (which redirects path
     URLs to their hash route). */
  e.respondWith(
    caches.open(CORE).then(function (cache) {
      return cache.match(e.request).then(function (hit) {
        var net = fetch(e.request).then(function (r) {
          if (r.ok) cache.put(e.request, r.clone());
          return r;
        }).catch(function () { return null; });
        if (hit) return hit;
        return net.then(function (r) {
          if (r) return r;
          if (e.request.mode === "navigate") return caches.match("./404.html");
          return Response.error();
        });
      });
    })
  );
});
