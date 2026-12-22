/* Bootstrap, hash router, search UI, and delegated events. */
import { state } from "./state.js";
import { hooks } from "./hooks.js";
import { ic, I, esc, hashFor, showToast } from "./util.js";
import { lsGet, lsSet, ssGet, ssSet, getRecents } from "./storage.js";
import {
  loadBrandData, findBrand, findSeries, findModel, findCategory,
  familyById, knownCode
} from "./data.js";
import { prepModel, searchModels } from "./search.js";
import {
  view, renderHome, renderBrand, renderSeries, renderModel, renderVariant,
  renderBrandError, renderChipFamily, renderChipBrand, hydrateChipBadge,
  applyLiveCounts, computeNew, newBadge, wakeSync, toggleWake, refreshNew
} from "./views.js";
import { toggleFav } from "./storage.js";
import { openLightbox, closeLightbox, setStage } from "./lightbox.js";
import {
  cancelSave, beginSave, confirmSave, refreshSaveBox, removeSaved
} from "./offline.js";

"use strict";

/* Broken-image fallback: any gallery photo that fails to load is swapped
   for a local placeholder, never a blank box. A thumb or mid-size image
   that fails first retries with the full-size file. Capture phase,
   because img error events do not bubble. */
document.addEventListener("error", function (e) {
  var t = e.target;
  if (!t || t.tagName !== "IMG") return;
  if (!/\b(photo-img|lb-img)\b/.test(t.className || "")) return;
  if (t.dataset.full && !t.dataset.fbFull && t.getAttribute("src") !== t.dataset.full) {
    t.dataset.fbFull = "1";
    t.src = t.dataset.full;
    return;
  }
  if (t.dataset.fb) return;
  t.dataset.fb = "1";
  t.classList.add("img-broken");
  t.alt = (t.alt || "Photo") + " — image unavailable";
  t.src = "assets/img-unavailable.svg";
}, true);

export function copyText(text) {
  function done() { showToast("Copied " + text); }
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done).catch(fallback);
    return;
  }
  fallback();
  function fallback() {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-999px";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); done(); } catch (e) { showToast("Couldn’t copy"); }
    ta.remove();
  }
}
export function shareLink() {
  var url = location.href;
  if (navigator.share) {
    navigator.share({ title: document.title, url: url }).catch(function (e) {
      if (e && e.name === "AbortError") return;
      copyText(url);
    });
    return;
  }
  copyText(url);
}


/* ---------- router ---------- */
export function replaceHash(hash) {
  var cur = location.hash || "#/";
  if (cur === hash) return;
  try { history.replaceState(history.state, "", hash); } catch (e) {}
}
export function route() {
  if (state.saveRun) cancelSave(true);
  var parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  wakeSync(parts[0] === "b" && parts.length >= 4);
  closeLightbox(true);
  closeSearch();
  /* A query typed before navigating (e.g. then pressing Back) is stale. */
  if (searchInput.value) { searchInput.value = ""; searchField.classList.remove("has-value"); }
  var knownTop = !parts.length || parts[0] === "b" || parts[0] === "chip";
  var home = !parts.length || !knownTop || (parts[0] === "b" && !findBrand(parts[1]));
  document.documentElement.classList.toggle("is-home", home);
  if (!home) placeSearch(false);
  var key = parts.slice(0, 4).join("/");
  /* Switching photo tabs on the same model keeps the scroll position. */
  if (!(parts.length >= 4 && parts[0] === "b" && key === state.lastModelKey)) window.scrollTo(0, 0);
  state.lastModelKey = parts.length >= 4 && parts[0] === "b" ? key : "";
  state.routeNotice = "";
  if (!parts.length) return renderHome();
  if (parts[0] === "chip") {
    if (!state.CHIPS) {
      state.routeNotice = "Chipset data isn\u2019t available \u2014 showing Home";
      replaceHash("#/");
      document.documentElement.classList.add("is-home");
      return renderHome();
    }
    var fam = familyById(parts[1]);
    if (!fam) {
      state.routeNotice = "We couldn\u2019t find \u2018" + (parts[1] || "that chipset") + "\u2019 \u2014 showing Home";
      replaceHash("#/");
      document.documentElement.classList.add("is-home");
      return renderHome();
    }
    if (parts.length === 2) return renderChipFamily(fam.id);
    var chipBrand = findBrand(parts[2]);
    if (!chipBrand) {
      state.routeNotice = "We couldn\u2019t find \u2018" + parts[2] + "\u2019 \u2014 showing " + fam.name;
      replaceHash("#/chip/" + fam.id);
      return renderChipFamily(fam.id);
    }
    if (state.FAILED_BRANDS[chipBrand.id]) return renderBrandError(chipBrand);
    if (!state.BRAND_FILES[chipBrand.id]) { loadBrandData(chipBrand.id, route); return; }
    if (parts.length > 3) {
      state.routeNotice = "We couldn\u2019t find \u2018" + parts.slice(3).join("/") + "\u2019 \u2014 showing " + chipBrand.name;
      replaceHash("#/chip/" + fam.id + "/" + chipBrand.id);
    }
    return renderChipBrand(fam.id, chipBrand);
  }
  if (parts[0] !== "b") {
    state.routeNotice = "We couldn\u2019t find that page \u2014 showing Home";
    replaceHash("#/");
    document.documentElement.classList.add("is-home");
    return renderHome();
  }
  var brand = findBrand(parts[1]);
  if (!brand) {
    state.routeNotice = "We couldn\u2019t find \u2018" + parts[1] + "\u2019 \u2014 showing Home";
    replaceHash("#/");
    document.documentElement.classList.add("is-home");
    return renderHome();
  }
  if (state.FAILED_BRANDS[brand.id]) return renderBrandError(brand);
  if (!state.BRAND_FILES[brand.id]) { loadBrandData(brand.id, route); return; }
  if (parts.length === 2) return renderBrand(brand);
  var series = findSeries(brand, parts[2]);
  if (!series) {
    state.routeNotice = "We couldn\u2019t find \u2018" + parts[2] + "\u2019 \u2014 showing " + brand.name;
    replaceHash("#/b/" + brand.id);
    return renderBrand(brand);
  }
  if (parts.length === 3) return renderSeries(brand, series, brand.series.length === 1);
  var model = findModel(series, parts[3]);
  if (!model) {
    state.routeNotice = "We couldn\u2019t find \u2018" + parts[3] + "\u2019 \u2014 showing " + (brand.series.length === 1 ? brand.name : series.name);
    replaceHash("#/b/" + brand.id + "/" + series.id);
    return renderSeries(brand, series, brand.series.length === 1);
  }
  var modelHash = "#/b/" + brand.id + "/" + series.id + "/" + model.id;
  if (parts.length === 4) return renderModel(brand, series, model, null);
  if (parts[4] === "v" && parts.length >= 6) {
    var raw = parts[5];
    try { raw = decodeURIComponent(raw); } catch (e) {}
    var code = knownCode(brand.id, model.id, raw);
    if (code) {
      if (parts.length > 6) replaceHash(modelHash + "/v/" + encodeURIComponent(code));
      return renderVariant(brand, series, model, code);
    }
    state.routeNotice = "We couldn\u2019t find \u2018" + raw + "\u2019 \u2014 showing " + model.name;
    replaceHash(modelHash);
    return renderModel(brand, series, model, null);
  }
  var cat = findCategory(parts[4]);
  if (!cat) {
    state.routeNotice = "We couldn\u2019t find \u2018" + parts[4] + "\u2019 \u2014 showing " + model.name;
    replaceHash(modelHash);
    return renderModel(brand, series, model, null);
  }
  if (parts.length > 5) {
    state.routeNotice = "We couldn\u2019t find \u2018" + parts.slice(5).join("/") + "\u2019 \u2014 showing " + model.name;
    replaceHash(modelHash + "/" + cat.id);
  }
  return renderModel(brand, series, model, cat.id);
}
window.addEventListener("hashchange", route);

/* ---------- search ---------- */
var searchWrap = document.getElementById("searchWrap");
var searchField = document.getElementById("searchField");
var searchInput = document.getElementById("searchInput");
var searchResults = document.getElementById("searchResults");
var searchClear = document.getElementById("searchClear");
var hdrSearch = document.getElementById("hdrSearch");
/* One search component: the home hero hosts it large, every other view
   keeps it in the header. */
hooks.placeSearch = placeSearch;

export function placeSearch(home) {
  var slot = home ? document.getElementById("heroSearch") : hdrSearch;
  if (!slot) return;
  searchWrap.classList.toggle("lg", !!home);
  searchInput.placeholder = home ? "Model or code \u2014 A12, SM-A057F" : "Search models or codes";
  if (searchWrap.parentNode !== slot) slot.appendChild(searchWrap);
}
var searchHits = [], searchActive = -1;
export function closeSearch() {
  searchResults.hidden = true; searchResults.innerHTML = "";
  searchHits = []; searchActive = -1;
  searchInput.setAttribute("aria-expanded", "false");
  searchInput.removeAttribute("aria-activedescendant");
}
export function openResults(html) {
  searchResults.innerHTML = html;
  searchResults.hidden = false;
  searchInput.setAttribute("aria-expanded", "true");
}
export function setSearchActive(i) {
  searchActive = i;
  searchResults.querySelectorAll("a[data-hit]").forEach(function (a, j) {
    a.classList.toggle("active", j === i);
    a.setAttribute("aria-selected", j === i ? "true" : "false");
  });
  if (i >= 0) {
    searchInput.setAttribute("aria-activedescendant", "sr-" + i);
    var el = document.getElementById("sr-" + i);
    if (el) el.scrollIntoView({ block: "nearest" });
  } else searchInput.removeAttribute("aria-activedescendant");
}
export function loadSearchData(cb) {
  if (state.searchState === 2) { if (cb) cb(); return; }
  if (cb) state.searchWaiters.push(cb);
  if (state.searchState === 1) return;
  state.searchState = 1;
  Promise.all([
    fetch("data/search.json").then(function (r) { return r.json(); }),
    fetch("data/routes-lite.json").then(function (r) { return r.json(); }).catch(function () { return {}; }),
    fetch("data/photos-lite.json").then(function (r) { return r.json(); }).catch(function () { return {}; })
  ]).then(function (res) {
    state.ALL_MODELS = (res[0].models || []).map(function (e) {
      return prepModel({ brand: { id: e.b, name: e.bn }, series: { id: e.s, name: e.sn }, model: { id: e.m, name: e.mn }, codes: e.c || [] });
    });
    state.LITE = res[1] || {};
    state.PLITE = res[2] || {};
    state.COUNT_BY = {};
    state.COUNT_TOTAL = 0;
    state.ALL_MODELS.forEach(function (e) {
      state.COUNT_BY[e.brand.id] = (state.COUNT_BY[e.brand.id] || 0) + 1;
      state.COUNT_TOTAL++;
    });
    state.searchState = 2;
    applyLiveCounts();
    computeNew();
    var w = state.searchWaiters; state.searchWaiters = [];
    w.forEach(function (f) { f(); });
  }).catch(function () {
    state.searchState = 0;
    var w = state.searchWaiters; state.searchWaiters = [];
    w.forEach(function (f) { f(true); });
  });
}
export function hitHtml(h, i) {
  var e = h.e, n = state.PLITE[e.brand.id + "/" + e.model.id] || 0;
  var meta = esc(e.brand.name) + (e.series.name && e.series.name !== "All Models" ? " \u00b7 " + esc(e.series.name) : "") +
    (h.matchedCode ? ' \u00b7 <span class="mono">' + esc(h.matchedCode) + "</span>" : "");
  return '<a class="hit" href="' + hashFor("b", e.brand.id, e.series.id, e.model.id) + '" role="option" id="sr-' + i + '" data-hit="' + i + '" aria-selected="false">' +
    '<span class="hit-main"><span class="hit-name">' + esc(e.model.name) + newBadge(e.brand.id, e.model.id) + '</span><span class="hit-meta">' + meta + "</span></span>" +
    (n ? '<span class="pc" aria-label="Has photos">' + ic(I.image, "sm") + "</span>" : "") + '<span class="chev">' + ic(I.chevR, "sm") + "</span></a>";
}
export function runSearch() {
  var raw = searchInput.value, q = raw.trim();
  searchField.classList.toggle("has-value", raw.length > 0);
  if (!q) { closeSearch(); return; }
  if (state.searchState !== 2) {
    if (q.length >= 2) openResults('<div class="results-note">Loading search\u2026</div>');
    loadSearchData(function (failed) {
      if (failed) openResults('<div class="results-note">Search couldn\u2019t load. Check your connection.</div>');
      else runSearch();
    });
    return;
  }
  if (q.length === 1) { searchHits = []; searchActive = -1; openResults('<div class="results-note">Type 2 or more characters</div>'); return; }
  var all = searchModels(raw);
  searchHits = all.slice(0, 8);
  searchActive = -1;
  searchInput.removeAttribute("aria-activedescendant");
  if (!all.length) {
    openResults('<div class="results-note">No model matches \u2018' + esc(q) + "\u2019. Try the code (for example SM-A057F) or fewer characters.</div>");
    return;
  }
  openResults(searchHits.map(hitHtml).join("") + (all.length > 8 ? '<div class="results-more">Showing 8 of ' + all.length + " \u2014 keep typing</div>" : ""));
}
searchInput.addEventListener("focus", function () { loadSearchData(null); });
searchInput.addEventListener("input", runSearch);
searchClear.addEventListener("click", function (e) {
  e.preventDefault();
  searchInput.value = ""; runSearch(); searchInput.focus();
});
searchInput.addEventListener("keydown", function (e) {
  var open = !searchResults.hidden && searchHits.length;
  if (e.key === "ArrowDown" && open) { e.preventDefault(); setSearchActive((searchActive + 1) % searchHits.length); }
  else if (e.key === "ArrowUp" && open) { e.preventDefault(); setSearchActive((searchActive - 1 + searchHits.length) % searchHits.length); }
  else if (e.key === "Enter") {
    var a = searchResults.querySelector("a[data-hit='" + (searchActive >= 0 ? searchActive : 0) + "']");
    if (open && a) { e.preventDefault(); a.click(); }
  } else if (e.key === "Escape") {
    if (!searchResults.hidden) closeSearch(); else { searchInput.value = ""; runSearch(); }
  }
});
searchResults.addEventListener("click", function (e) {
  if (e.target.closest("a[data-hit]")) {
    searchInput.value = ""; searchField.classList.remove("has-value");
    closeSearch(); searchInput.blur();
  }
});
document.addEventListener("click", function (e) { if (!searchWrap.contains(e.target)) closeSearch(); });

/* Skip link: move focus to the content without touching location.hash
   (a "#view" hash would be read by the router as a route change). */
document.querySelector(".skip-link").addEventListener("click", function (e) {
  e.preventDefault();
  view.focus();
});

/* Delegated handlers for re-rendered view markup. */
view.addEventListener("click", function (e) {
  var t = e.target;
  var lb = t.closest("[data-lb]");
  if (lb) { openLightbox(state.stage.items, state.stage.index); return; }
  var st = t.closest("[data-stage]");
  if (st) { setStage(parseInt(st.getAttribute("data-stage"), 10)); return; }
  var more = t.closest("[data-codes-more]");
  if (more) {
    var rest = more.parentNode.querySelector(".codes-rest");
    if (rest) { rest.hidden = false; rest.style.display = "contents"; }
    more.remove();
    return;
  }
  if (t.closest("[data-clear-recent]")) { lsSet("ispg.recent", []); renderHome(); return; }
  var copyBtn = t.closest("[data-copy]");
  if (copyBtn) { copyText(copyBtn.getAttribute("data-copy")); return; }
  var favBtn = t.closest("[data-fav]");
  if (favBtn) { toggleFav(favBtn); return; }
  if (t.closest("[data-wake]")) { toggleWake(); return; }
  if (t.closest("[data-new-hide]")) { ssSet("ispg.newhide", "1"); refreshNew(); return; }
  if (t.closest("[data-share]")) { shareLink(); return; }
  if (t.closest("[data-save-start]")) { beginSave(t.closest(".savebox")); return; }
  if (t.closest("[data-save-go]")) { confirmSave(); return; }
  if (t.closest("[data-save-cancel]")) { cancelSave(true); refreshSaveBox(); return; }
  if (t.closest("[data-save-remove]")) { removeSaved(t.closest(".savebox")); return; }
  var close = t.closest("[data-notice-close]");
  if (close) { var n = close.closest(".notice"); if (n) n.remove(); return; }
  var retry = t.closest("[data-retry-brand]");
  if (retry) {
    delete state.FAILED_BRANDS[retry.getAttribute("data-retry-brand")];
    route();
  }
});

/* ---------- install hint ---------- */
var installVisits = (function () {
  if (ssGet("ispg.sess")) return +lsGet("ispg.visits", 1) || 1;
  ssSet("ispg.sess", "1");
  var n = (+lsGet("ispg.visits", 0) || 0) + 1;
  lsSet("ispg.visits", n);
  return n;
})();
export function isStandalone() {
  return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
}
export function isIosSafari() {
  var ua = navigator.userAgent || "";
  var ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA/.test(ua);
}
var installTimer = null;
export function syncInstall() {
  var el = document.getElementById("installHint");
  if (!el) return;
  var mode = state.installEvt ? "prompt" : (isIosSafari() ? "ios" : "");
  var ok = mode && !isStandalone() && !lsGet("ispg.install", "") &&
    document.documentElement.classList.contains("is-home") &&
    (installVisits >= 2 || getRecents().length > 0);
  clearTimeout(installTimer);
  if (!ok) { el.hidden = true; return; }
  if (!el.hidden && el.getAttribute("data-mode") === mode) return;
  installTimer = setTimeout(function () {
    document.getElementById("installText").textContent = mode === "prompt"
      ? "Add it to your home screen for one-tap access and offline use."
      : "Tap Share, then Add to Home Screen.";
    document.getElementById("installGo").hidden = mode !== "prompt";
    el.setAttribute("data-mode", mode);
    el.hidden = false;
  }, 1200);
}
window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); state.installEvt = e; syncInstall(); });
window.addEventListener("appinstalled", function () { state.installEvt = null; lsSet("ispg.install", "done"); syncInstall(); });
window.addEventListener("hashchange", syncInstall);
document.getElementById("installX").addEventListener("click", function () { lsSet("ispg.install", "dismissed"); syncInstall(); });
document.getElementById("installGo").addEventListener("click", function () {
  var ev = state.installEvt;
  if (!ev) return;
  state.installEvt = null;
  try {
    ev.prompt();
    ev.userChoice.then(function (c) { lsSet("ispg.install", c && c.outcome === "accepted" ? "done" : "dismissed"); syncInstall(); }).catch(function () { syncInstall(); });
  } catch (e) { syncInstall(); }
});

/* ---------- boot ---------- */
/* Chipset data is started from <head> so it overlaps the shell. Home and
   #/chip wait for it (the row is part of the first paint). A model URL
   does not: the brand file was prefetched, and the badge is filled in
   when the index arrives without moving the photo. */
export function onChips(d) {
  state.CHIPS = d || { families: [], models: {}, names: {}, codes: {} };
  if (!state.booted) return;
  if (state.waitForChips) {
    state.waitForChips = false;
    route();
    setTimeout(function () { loadSearchData(null); }, 1500);
    return;
  }
  hydrateChipBadge();
  if (state.saveRun) return;
  if (document.getElementById("modelList") && !view.querySelector("[data-chip-filter]")) {
    var parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    if (parts[0] === "b" || parts[0] === "chip") route();
  }
}
(window.__chipsPrefetch || Promise.resolve(null)).then(onChips).catch(function () { onChips(null); });
Promise.all([
  fetch("data/index.json").then(function (r) { return r.json(); }),
  fetch("data/duplicates.json").then(function (r) { return r.json(); }).catch(function () { return {}; })
]).then(function (res) {
  var idx = res[0];
  (res[1].dupes || []).forEach(function (k) { state.DUPES.add(k); });
  state.CATALOG = (idx.brands || []).map(function (b) {
    state.TOTAL_MODELS += b.models || 0;
    return { id: b.id, name: b.name, series: [], _meta: { series: b.series, models: b.models, hasTool: b.hasTool, hasIsp: b.hasIsp } };
  });
  state.booted = true;
  var parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if ((!parts.length || parts[0] === "chip") && !state.CHIPS) { state.waitForChips = true; return; }
  route();
  hydrateChipBadge();
  syncInstall();
  /* Warm the search data in the background so search feels instant. */
  setTimeout(function () { loadSearchData(null); }, 1500);
}).catch(function (e) {
  console.error("Gallery data failed to load", e);
  view.innerHTML = '<div class="empty" role="alert" style="margin-top:24px">' + ic(I.wifi) + "<strong>Couldn\u2019t load the gallery</strong>Check your connection and reload.</div>";
});

/* Service worker + offline indicator. */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js").catch(function (e) { console.warn("Service worker registration failed", e); });
  });
}
var offlineBar = document.getElementById("offlineBar");
export function syncOnline() { offlineBar.hidden = navigator.onLine; }
window.addEventListener("online", syncOnline);
window.addEventListener("offline", syncOnline);
syncOnline();

