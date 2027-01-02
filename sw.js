/* ISP Gallery service worker.
   - Shell + core data precached at install (versioned cache names).
   - Brand JSON: network-first, cache fallback only after a network
     failure or non-auth error. A password-gate 401/503 is never replaced
     by a cached file. Version bump drops the previous cache.
   - Photos: network-first, cache fallback offline, capped at the most
     recent 400 runtime entries. Only r.ok responses are cached.
   - Explicit "Save for offline" writes to "ispg-saved", which is never
     evicted here and is left alone across version bumps. Fetches tagged
     X-ISPG-Save skip the runtime caches so a save is stored once. */
var VERSION = "ispg-v9";
var CORE = VERSION + "-core";
var DATA = VERSION + "-data";
var PHOTOS = VERSION + "-photos";
var PHOTO_CAP = 400;
var PRECACHE = [
  "./",
  "./index.html",
  "./404.html",
  "./manifest.webmanifest",
  "./styles.css",
  "./js/state.js",
  "./js/hooks.js",
  "./js/util.js",
  "./js/storage.js",
  "./js/data.js",
  "./js/search.js",
  "./js/routes.js",
  "./js/lightbox.js",
  "./js/offline.js",
  "./js/views.js",
  "./js/app.js",
  "./assets/favicon.svg",
  "./assets/favicon.ico",
  "./assets/favicon-32.png",
  "./assets/apple-touch-icon.png",
  "./assets/img-unavailable.svg",
  "./assets/logo-chimera.png",
  "./assets/logo-tsm.png",
  "./assets/logo-unlocktool.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/icon-maskable-512.png",
  "./data/index.json",
  "./data/search.json",
  "./data/routes-lite.json",
  "./data/photos-lite.json",
  "./data/duplicates.json",
  "./data/chips.json"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CORE)
      .then(function (c) {
        /* One missing asset must not fail the whole install. */
        return Promise.all(PRECACHE.map(function (u) {
          return c.add(u).catch(function () {});
        }));
      })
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

/* Network first. If the network is slow, a cached copy (any cache, including
   an explicit save) is returned and the network response still refreshes
   DATA when it lands. Offline, the cache is the only answer. */
function networkFirst(request) {
  return caches.open(DATA).then(function (cache) {
    return new Promise(function (resolve) {
      var done = false;
      function finish(r) { if (!done) { done = true; resolve(r); } }
      /* Do not race a timeout into the cache while the request is in
         flight: a slow 401 from the password gate must win over a
         previously cached brand file. Cache is used only after the
         network fails or returns a non-auth error. */
      fetch(request).then(function (r) {
        if (r && r.ok) { cache.put(request, r.clone()); finish(r); return; }
        /* 401/503 from the password gate must not fall back to a cached
           brand file — that would leak gated JSON after logout/expiry. */
        if (r && (r.status === 401 || r.status === 503)) { finish(r); return; }
        caches.match(request).then(function (hit) { finish(hit || r); });
      }).catch(function () {
        caches.match(request).then(function (hit) { finish(hit || Response.error()); });
      });
    });
  });
}

self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  var path = url.pathname;

  /* The page stores these itself in ispg-saved. Don't also copy them into
     the runtime photo/data caches. */
  if (e.request.headers.get("X-ISPG-Save") === "1") {
    e.respondWith(fetch(e.request));
    return;
  }

  /* Brand data, and any other per-brand JSON. Core data files are excluded
     so they stay on the shell's network-first path below. */
  if (/\/data\/[a-z0-9-]+\.json$/.test(path) &&
      !/(index|search|routes-lite|photos-lite|duplicates|chips)\.json$/.test(path)) {
    e.respondWith(networkFirst(e.request));
    return;
  }

  /* Photos: network-first so a password-gate 401/503 is never hidden by
     a cached image. Offline, fall back to any cache (including ispg-saved).
     Only r.ok responses are written to the runtime photo cache. */
  if (path.indexOf("/photos/") !== -1) {
    e.respondWith(
      fetch(e.request).then(function (r) {
        if (r && (r.status === 401 || r.status === 503)) return r;
        if (r && r.ok) {
          var copy = r.clone();
          caches.open(PHOTOS).then(function (cache) {
            cache.put(e.request, copy);
            trimPhotos(cache);
          });
          return r;
        }
        return caches.match(e.request).then(function (hit) { return hit || r; });
      }).catch(function () {
        return caches.match(e.request).then(function (hit) { return hit || Response.error(); });
      })
    );
    return;
  }

  /* Shell + core data: network-first, cache fallback. Deploys land on
     the very next load (no stale-shell lag), offline visits render from
     the cache. Navigations that fail fall back to the cached 404 page
     (which redirects path URLs to their hash route). */
  e.respondWith(
    caches.open(CORE).then(function (cache) {
      return new Promise(function (resolve) {
        var done = false;
        function finish(r) { if (!done) { done = true; resolve(r); } }
        function fallback(r) {
          cache.match(e.request).then(function (hit) {
            if (hit) finish(hit);
            else if (r) finish(r);
            else if (e.request.mode === "navigate") caches.match("./404.html").then(finish);
            else finish(Response.error());
          });
        }
        /* Wait for the network so a password-gate 401/503 cannot lose a
           race with the cached shell. Offline still falls back to cache. */
        fetch(e.request).then(function (r) {
          if (r.ok) { cache.put(e.request, r.clone()); finish(r); }
          /* Password-gate 401/503 must reach the page. Falling back to a
             cached shell would keep the gallery open after logout. */
          else if (r && (r.status === 401 || r.status === 503)) finish(r);
          else fallback(r);
        }).catch(function () { fallback(null); });
      });
    })
  );
});
