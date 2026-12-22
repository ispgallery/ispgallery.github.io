/* Save for offline into Cache Storage "ispg-saved". */
import { state } from "./state.js";
import { esc, plural } from "./util.js";
import { lsGet, lsSet } from "./storage.js";
import { showToast } from "./util.js";
import { thumbOf, midOf, findBrand } from "./data.js";

/* ---------- offline save (Cache Storage "ispg-saved") ----------
   Averages from the 14 Dec 2026 review: thumb 32 KB, mid 73 KB,
   original about 250 KB. The figure shown before a download is an
   estimate; the finished row shows bytes actually stored. */
var SAVE_KEY = "ispg.offline";
var PHOTO_EST = (32 + 73 + 250) * 1024;
export function fmtBytes(n) {
  n = n || 0;
  if (n < 1048576) return Math.max(1, Math.round(n / 1024)) + " KB";
  var mb = n / 1048576;
  return (mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)) + " MB";
}
export function offlineState() {
  var s = lsGet(SAVE_KEY, null);
  if (!s || typeof s !== "object") s = {};
  if (!s.brands || typeof s.brands !== "object") s.brands = {};
  return s;
}
export function absUrl(u) { return new URL(u, location.href).href; }
export function brandPhotoUrls(brandId) {
  var urls = ["data/" + brandId + ".json"];
  var seen = {}, n = 0;
  Object.keys(state.PHOTOS).forEach(function (k) {
    if (k.indexOf(brandId + "/") !== 0) return;
    var cats = state.PHOTOS[k] || {};
    Object.keys(cats).forEach(function (c) {
      (cats[c] || []).forEach(function (p) {
        if (!p.src || seen[p.src]) return;
        seen[p.src] = 1;
        n++;
        urls.push(p.src, thumbOf(p.src), midOf(p.src));
      });
    });
  });
  return { urls: urls, photos: n };
}
export function urlsFromBrandJson(brandId, d) {
  var urls = ["data/" + brandId + ".json"];
  var seen = {}, n = 0;
  var photos = (d && d.photos) || {};
  Object.keys(photos).forEach(function (mid) {
    var cats = photos[mid] || {};
    Object.keys(cats).forEach(function (c) {
      (cats[c] || []).forEach(function (p) {
        if (!p.src || seen[p.src]) return;
        seen[p.src] = 1;
        n++;
        urls.push(p.src, thumbOf(p.src), midOf(p.src));
      });
    });
  });
  return { urls: urls, photos: n };
}
export function saveBoxHtml(kind, id) {
  if (!("caches" in window)) return "";
  var st = offlineState();
  var saved = kind === "all" ? st.all : st.brands[id];
  var title, note, btn;
  if (saved && !saved.partial) {
    title = kind === "all" ? "Everything saved" : "Saved for offline";
    note = (saved.label ? saved.label + " · " : "") + fmtBytes(saved.bytes || 0);
    btn = '<button type="button" class="btn ghost" data-save-remove>Remove</button>';
  } else {
    title = kind === "all" ? "Save everything" : "Save for offline";
    if (kind === "brand") {
      var pack = brandPhotoUrls(id);
      var brand = findBrand(id);
      note = "About " + fmtBytes(pack.photos * PHOTO_EST + 80 * 1024) + " · " + pack.photos + " photos, plus thumbs and mid-size. Best on Wi-Fi.";
      if (brand) note = brand.name + " · " + note;
    } else {
      note = "Every brand, photo, thumb and mid-size image. The size is shown before it downloads. Best on Wi-Fi.";
    }
    if (saved && saved.partial) note = "Storage filled up. " + fmtBytes(saved.bytes || 0) + " was saved. Remove it or free some space, then try again.";
    btn = (saved && saved.partial ? '<button type="button" class="btn ghost" data-save-remove>Remove</button>' : "") +
      '<button type="button" class="btn" data-save-start>' + (kind === "all" ? "Save everything" : "Save") + "</button>";
  }
  return '<div class="card savebox" data-save-kind="' + kind + '" data-save-id="' + esc(id || "") + '">' +
    '<div class="save-line" data-save-idle><div class="save-copy"><strong>' + title + "</strong><p>" + esc(note) + "</p></div>" +
    '<div class="save-actions">' + btn + "</div></div>" +
    '<div class="save-run" hidden><div class="save-line"><div class="save-copy"><strong data-save-title>Saving</strong>' +
    '<p data-save-status aria-live="polite">Starting\u2026</p><div class="save-bar" aria-hidden="true"><span data-save-bar></span></div></div>' +
    '<div class="save-actions"><button type="button" class="btn" data-save-go hidden>Start</button>' +
    '<button type="button" class="btn ghost" data-save-cancel>Cancel</button></div></div></div></div>';
}
export function refreshSaveBox() {
  var view = document.getElementById("view");
  var box = view.querySelector(".savebox");
  if (!box) return;
  var kind = box.getAttribute("data-save-kind");
  var id = box.getAttribute("data-save-id") || "";
  var wrap = document.createElement("div");
  wrap.innerHTML = saveBoxHtml(kind, id);
  if (wrap.firstChild) box.replaceWith(wrap.firstChild);
}
export function saveStatus(text, pct, titleText) {
  var view = document.getElementById("view");
  var p = view.querySelector("[data-save-status]");
  var bar = view.querySelector("[data-save-bar]");
  var title = view.querySelector("[data-save-title]");
  if (p) p.textContent = text;
  if (bar && pct != null) bar.style.width = pct + "%";
  if (title && pct != null) title.textContent = titleText || "Saving";
}
export function cancelSave(rollback) {
  var job = state.saveRun;
  if (!job) return;
  state.saveRun = null;
  job.dead = true;
  try { job.ac.abort(); } catch (e) {}
  if (rollback && job.stored.length) dropUrls(job.stored);
}
export function dropUrls(urls) {
  return caches.keys().then(function (keys) {
    var names = keys.filter(function (k) {
      return k === "ispg-saved" || k.indexOf("-photos") !== -1 || k.indexOf("-data") !== -1;
    });
    return Promise.all(names.map(function (n) { return caches.open(n); })).then(function (opened) {
      return Promise.all(urls.map(function (u) {
        var abs = absUrl(u);
        return Promise.all(opened.map(function (c) { return c.delete(abs); }));
      }));
    });
  }).catch(function () {});
}
export function beginSave(box) {
  if (!box || state.saveRun) return;
  var kind = box.getAttribute("data-save-kind");
  var id = box.getAttribute("data-save-id") || "";
  var idle = box.querySelector("[data-save-idle]");
  var run = box.querySelector(".save-run");
  if (idle) idle.hidden = true;
  if (run) run.hidden = false;
  var job = { ac: new AbortController(), dead: false, stored: [], bytes: 0, done: 0, skipped: 0, quota: false, kind: kind, id: id, urls: null };
  state.saveRun = job;
  if (kind === "brand") {
    var pack = brandPhotoUrls(id);
    job.urls = pack.urls;
    job.photos = pack.photos;
    job.label = (findBrand(id) || {}).name || id;
    downloadJob(job);
    return;
  }
  saveStatus("Checking size\u2026", 0, "Checking download size\u2026");
  prepareEverything(job);
}
export function prepareEverything(job) {
  var shell = ["index.html", "404.html", "manifest.webmanifest", "sw.js", "styles.css",
    "js/state.js", "js/hooks.js", "js/util.js", "js/storage.js", "js/data.js", "js/search.js",
    "js/routes.js", "js/lightbox.js", "js/offline.js", "js/views.js", "js/app.js",
    "assets/favicon.svg", "assets/favicon.ico", "assets/favicon-32.png", "assets/apple-touch-icon.png",
    "assets/img-unavailable.svg", "assets/logo-chimera.png", "assets/logo-tsm.png", "assets/logo-unlocktool.png",
    "assets/icon-192.png", "assets/icon-512.png", "assets/icon-maskable-512.png",
    "data/index.json", "data/search.json", "data/routes-lite.json", "data/photos-lite.json", "data/duplicates.json", "data/chips.json"];
  fetch("data/index.json", { signal: job.ac.signal, headers: { "X-ISPG-Save": "1" } }).then(function (r) { return r.json(); }).then(function (idx) {
    var brands = idx.brands || [];
    var urls = shell.slice();
    var photos = 0;
    var i = 0;
    function next() {
      if (job.dead || state.saveRun !== job) return;
      if (i >= brands.length) {
        job.urls = urls;
        job.photos = photos;
        job.label = "Everything";
        saveStatus("About " + fmtBytes(photos * PHOTO_EST + brands.length * 40 * 1024) + " · " + photos.toLocaleString("en-US") + " photos. This uses a lot of storage.", 0, "Ready to save");
        var view = document.getElementById("view");
        var go = view.querySelector("[data-save-go]");
        var title = view.querySelector("[data-save-title]");
        if (title) title.textContent = "Ready to save";
        if (go) go.hidden = false;
        return;
      }
      var id = brands[i].id;
      saveStatus("Checking " + (i + 1) + " of " + brands.length, Math.round(100 * i / brands.length), "Checking download size\u2026");
      i++;
      fetch("data/" + id + ".json", { signal: job.ac.signal, headers: { "X-ISPG-Save": "1" } }).then(function (r) {
        if (!r.ok) throw new Error("skip");
        return r.json();
      }).then(function (d) {
        var part = urlsFromBrandJson(id, d);
        urls = urls.concat(part.urls);
        photos += part.photos;
        next();
      }).catch(function (e) {
        if (job.dead || (e && e.name === "AbortError")) return;
        next();
      });
    }
    next();
  }).catch(function (e) {
    if (job.dead || (e && e.name === "AbortError")) return;
    state.saveRun = null;
    showToast("Couldn’t check the download size");
    refreshSaveBox();
  });
}
export function confirmSave() {
  var job = state.saveRun;
  if (!job || !job.urls) return;
  var view = document.getElementById("view");
  var go = view.querySelector("[data-save-go]");
  if (go) go.hidden = true;
  var title = view.querySelector("[data-save-title]");
  if (title) title.textContent = "Saving";
  downloadJob(job);
}
export function downloadJob(job) {
  var urls = job.urls || [];
  caches.open("ispg-saved").then(function (cache) {
    var i = 0;
    function update() {
      if (job.dead || state.saveRun !== job) return;
      var pct = urls.length ? Math.round(100 * job.done / urls.length) : 100;
      saveStatus(job.done + " / " + urls.length + " · " + fmtBytes(job.bytes), pct);
    }
    function worker() {
      if (job.dead || job.quota || i >= urls.length) return Promise.resolve();
      var u = urls[i++];
      return fetch(u, { signal: job.ac.signal, headers: { "X-ISPG-Save": "1" } }).then(function (res) {
        if (!res.ok) { job.done++; job.skipped++; update(); return worker(); }
        return res.blob().then(function (blob) {
          if (job.dead) return;
          return cache.put(absUrl(u), new Response(blob, {
            status: 200,
            headers: { "Content-Type": res.headers.get("Content-Type") || "application/octet-stream" }
          })).then(function () {
            job.stored.push(u);
            job.bytes += blob.size;
            job.done++;
            update();
            return worker();
          });
        });
      }).catch(function (e) {
        if (job.dead || (e && e.name === "AbortError")) return;
        if (e && (e.name === "QuotaExceededError" || /quota/i.test(String(e.name || "") + (e.message || "")))) {
          job.quota = true;
          return;
        }
        job.done++;
        job.skipped++;
        update();
        return worker();
      });
    }
    var workers = [];
    for (var n = 0; n < 4; n++) workers.push(worker());
    return Promise.all(workers);
  }).then(function () {
    if (job.dead || state.saveRun !== job) return;
    state.saveRun = null;
    var st = offlineState();
    var rec = { bytes: job.bytes, files: job.stored.length, photos: job.photos || 0, at: Date.now(), label: job.label || "", urls: job.stored, partial: !!job.quota };
    if (job.kind === "all") st.all = rec;
    else st.brands[job.id] = rec;
    try { lsSet(SAVE_KEY, st); } catch (e) { showToast("Saved, but this browser blocked the saved-state note"); }
    if (job.quota) showToast("Not enough space — saved " + fmtBytes(job.bytes));
    else showToast("Saved " + fmtBytes(job.bytes));
    refreshSaveBox();
  }).catch(function (e) {
    if (job.dead) return;
    state.saveRun = null;
    showToast("Couldn’t save — " + ((e && e.message) || "storage error"));
    refreshSaveBox();
  });
}
export function removeSaved(box) {
  if (!box || state.saveRun) return;
  var kind = box.getAttribute("data-save-kind");
  var id = box.getAttribute("data-save-id") || "";
  var st = offlineState();
  var rec = kind === "all" ? st.all : st.brands[id];
  var urls = (rec && rec.urls) || [];
  if (kind === "all") {
    st.all = null;
    st.brands = {};
    caches.delete("ispg-saved").catch(function () {});
  } else {
    delete st.brands[id];
    if (st.all) st.all = null;
  }
  lsSet(SAVE_KEY, st);
  dropUrls(urls).then(function () { showToast("Removed saved data"); });
  refreshSaveBox();
}

