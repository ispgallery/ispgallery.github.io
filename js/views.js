/* Page chrome, home/brand/series/model/chip views, list filters. */
import { state } from "./state.js";
import { hooks } from "./hooks.js";
import { ic, I, esc, hashFor, plural, CATEGORIES, TAB_ORDER, normCode, showToast } from "./util.js";
import { lsGet, lsSet, getRecents, getFavs, isFav, pushRecent, ssGet, ssSet, fnv } from "./storage.js";
import {
  findCategory, photosOf, modelPhotoCount, brandModelCount,
  chipFamily, chipLabel, familyName, modelsForFamily, familyById,
  modelCodes, photosForCode, photoTitle, modelCrumbs, modelSub
} from "./data.js";
import { sq, searchWords, nameSuffixes } from "./search.js";
import { routeOf, routeSummary, keyHtml, routesCardHtml, bootloaderCardHtml, toolHtml, proofHtml } from "./routes.js";
import { stageHtml } from "./lightbox.js";
import { saveBoxHtml } from "./offline.js";

export function titleActs(brand, series, model, code) {
  var on = isFav(brand.id, model.id);
  var h = '<div class="title-acts">';
  if (code) h += '<button type="button" class="iconbtn" data-copy="' + esc(code) + '" aria-label="Copy ' + esc(code) + '">' + ic(I.copy) + "</button>";
  h += '<button type="button" class="iconbtn" data-fav data-b="' + esc(brand.id) + '" data-s="' + esc(series.id) + '" data-m="' + esc(model.id) + '" data-n="' + esc(model.name) + '" data-bn="' + esc(brand.name) + '" aria-pressed="' + (on ? "true" : "false") + '" aria-label="' + (on ? "Unpin " : "Pin ") + esc(model.name) + '">' + ic(I.star, "star") + "</button>";
  if (wakeSupported()) h += '<button type="button" class="iconbtn" data-wake aria-pressed="' + (state.wakeWanted ? "true" : "false") + '" aria-label="Keep screen awake">' + ic(I.sun) + "</button>";
  h += '<button type="button" class="iconbtn" data-share aria-label="Share link">' + ic(I.share) + "</button></div>";
  return h;
}
export function answerChipsHtml(brandId, modelId, code) {
  var bits = [];
  if (!state.CHIPS) {
    bits.push('<a class="chip" id="chipSlot" hidden data-b="' + esc(brandId) + '" data-m="' + esc(modelId) + '"' + (code ? ' data-c="' + esc(code) + '"' : "") + "></a>");
  } else {
    var f = chipFamily(brandId, modelId, code);
    var label = chipLabel(brandId, modelId, code);
    if (f && label) bits.push('<a class="chip" href="' + hashFor("chip", f) + '">' + esc(label) + "</a>");
  }
  if (!code) {
    modelCodes(brandId, modelId).forEach(function (c) {
      bits.push('<button type="button" class="chip mono" data-copy="' + esc(c) + '" aria-label="Copy ' + esc(c) + '">' + esc(c) + "</button>");
    });
  }
  if (!bits.length) return "";
  if (bits.length === 1 && bits[0].indexOf("hidden") !== -1) return '<div class="chips soc">' + bits[0] + "</div>";
  return '<div class="chips soc">' + bits.join("") + "</div>";
}
export function hydrateChipBadge() {
  var slot = document.getElementById("chipSlot");
  if (!slot || !state.CHIPS) return;
  var label = chipLabel(slot.getAttribute("data-b"), slot.getAttribute("data-m"), slot.getAttribute("data-c"));
  var f = chipFamily(slot.getAttribute("data-b"), slot.getAttribute("data-m"), slot.getAttribute("data-c"));
  if (!f || !label) { slot.remove(); return; }
  var a = document.createElement("a");
  a.className = "chip";
  a.href = hashFor("chip", f);
  a.textContent = label;
  slot.replaceWith(a);
}

/* ---------- page chrome ---------- */
export var view = document.getElementById("view");
export function noticeHtml() {
  if (!state.routeNotice) return "";
  var h = '<div class="notice" role="status">' + ic(I.info) + "<span>" + esc(state.routeNotice) +
    '</span><button type="button" data-notice-close aria-label="Dismiss">' + ic(I.x) + "</button></div>";
  state.routeNotice = "";
  return h;
}
/* Breadcrumb + title. On phones only the parent shows, as a back link;
   from 768px the full trail shows. */
export function headHtml(crumbs, titleHtml, sub, opts) {
  opts = opts || {};
  var c = "";
  if (crumbs && crumbs.length) {
    c = '<nav class="crumbs" aria-label="Breadcrumb"><ol>' + crumbs.map(function (it, i) {
      var last = i === crumbs.length - 1, parent = i === crumbs.length - 2;
      if (last) return '<li><span aria-current="page">' + esc(it.label) + "</span></li>";
      return '<li' + (parent ? ' class="parent"' : "") + '><a href="' + it.href + '"' + (parent ? ' class="back"' : "") + ">" +
        (parent ? ic(I.chevL, "sm") : "") + esc(it.label) + "</a></li>";
    }).join("") + "</ol></nav>";
  }
  return noticeHtml() + c + '<div class="page-head"><div class="title-row"><h1 class="title">' + titleHtml + "</h1>" + (opts.actions || "") + "</div>" +
    (sub ? '<p class="sub">' + sub + "</p>" : "") + (opts.below || "") + "</div>";
}
export function setTitle(t) { document.title = t ? t + " - ISP Gallery" : "Test Point / ISP Pinout Gallery"; }

/* ---------- Home ---------- */
export function shownModelCount(b) {
  if (state.BRAND_FILES[b.id]) return brandModelCount(b);
  if (state.COUNT_BY && state.COUNT_BY[b.id] != null) return state.COUNT_BY[b.id];
  return b._meta ? b._meta.models : 0;
}
export function shownTotal() {
  if (state.COUNT_TOTAL) return state.COUNT_TOTAL;
  return state.TOTAL_MODELS;
}
export function brandTileHtml(b) {
  var n = shownModelCount(b);
  return '<a class="tile" href="' + hashFor("b", b.id) + '"><span class="tile-name">' + esc(b.name) +
    '</span><span class="tile-count" data-brand-count="' + esc(b.id) + '">' + n.toLocaleString("en-US") + "</span></a>";
}
export function chipsetRowHtml() {
  if (!state.CHIPS || !state.CHIPS.families || !state.CHIPS.families.length) return "";
  var chips = state.CHIPS.families.map(function (f) {
    var n = modelsForFamily(f.id).length;
    if (!n) return "";
    return '<a class="chip" href="' + hashFor("chip", f.id) + '">' + esc(f.name) + '<small class="num">' + n.toLocaleString("en-US") + "</small></a>";
  }).join("");
  if (!chips) return "";
  return '<div class="sec"><h2>Browse by chipset</h2></div><div class="chips wrap">' + chips + "</div>";
}
export function favChipsHtml() {
  var favs = getFavs();
  if (!favs.length) return "";
  return '<div class="sec"><h2>Favourites</h2></div><div class="chips">' + favs.map(function (x) {
    return '<a class="chip" href="' + hashFor("b", x.b, x.s, x.m) + '">' + esc(x.n) + "<small>" + esc(x.bn) + "</small></a>";
  }).join("") + "</div>";
}
export function renderHome() {
  setTitle("");
  var brands = state.CATALOG.filter(function (b) { return shownModelCount(b) > 0; });
  var html = noticeHtml() + '<section class="hero"><h1>Every board, mapped.</h1>' +
    '<p>Board photos and tool routes for <span id="modelTotal">' + shownTotal().toLocaleString("en-US") + "</span> models. Search by name or model code.</p>" +
    '<div class="hero-search" id="heroSearch"></div></section>';
  html += favChipsHtml();
  var recents = getRecents();
  if (recents.length) {
    html += '<div class="sec"><h2>Recent</h2><button type="button" class="linkbtn" data-clear-recent>Clear</button></div>' +
      '<div class="chips">' + recents.map(function (x) {
        return '<a class="chip" href="' + hashFor("b", x.b, x.s, x.m) + '">' + esc(x.n) + "<small>" + esc(x.bn) + "</small></a>";
      }).join("") + "</div>";
  }
  html += '<div id="newWrap">' + newRowHtml() + "</div>";
  html += chipsetRowHtml();
  html += saveBoxHtml("all", "");
  html += '<div class="sec"><h2>Popular brands</h2></div><div class="grid">' + brands.slice(0, 12).map(brandTileHtml).join("") + "</div>";
  var sorted = brands.slice().sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
  html += '<div class="sec"><h2>All brands</h2><span class="aside num">' + sorted.length + '</span></div><div class="grid">' + sorted.map(brandTileHtml).join("") + "</div>";
  view.innerHTML = html;
  hooks.placeSearch(true);
}

/* ---------- Brand / series lists ---------- */
export function crumbsBrand(brand) { return [{ label: "Home", href: "#/" }, { label: brand.name }]; }
export function renderBrand(brand) {
  /* Single-series brands (129 of 159) skip the dead tier: the brand page
     is the model list. The series URL resolves to the same list. */
  if (brand.series.length === 1) { renderSeries(brand, brand.series[0], true); return; }
  setTitle(brand.name);
  var total = brandModelCount(brand);
  var rows = brand.series.map(function (s) {
    var withPhotos = s.models.filter(function (m) { return modelPhotoCount(brand.id, m.id) > 0; }).length;
    return '<a class="row" href="' + hashFor("b", brand.id, s.id) + '"><span class="row-main"><span class="row-title">' + esc(s.name) +
      '</span><span class="row-sub">' + plural(s.models.length, "model") + (withPhotos ? " \u00b7 " + withPhotos + " with photos" : "") + "</span></span>" +
      '<span class="row-end">' + ic(I.chevR, "sm") + "</span></a>";
  }).join("");
  view.innerHTML = headHtml(crumbsBrand(brand), esc(brand.name), plural(brand.series.length, "series", "series") + " \u00b7 " + plural(total, "model")) +
    saveBoxHtml("brand", brand.id) +
    '<div class="list">' + rows + "</div>";
}
export function modelRowHtml(brand, series, m) {
  var n = modelPhotoCount(brand.id, m.id);
  var codes = state.CODES[brand.id + "/" + m.id] || [];
  var rs = routeSummary(brand.id, m.id);
  var sub = rs ? '<span class="' + rs.cls + '">' + esc(rs.text) + "</span>"
    : (codes.length ? '<span class="mono">' + esc(codes.slice(0, 3).join("  ")) + "</span>" : "");
  var hasTool = !!(rs && rs.cls !== "isp");
  var chip = chipFamily(brand.id, m.id);
  return '<a class="row" href="' + hashFor("b", brand.id, series.id, m.id) + '" data-name="' + esc((brand.name + " " + series.name + " " + m.name).toLowerCase()) +
    '" data-codes="' + esc(codes.map(normCode).join(" ")) + '" data-photos="' + (n > 0 ? 1 : 0) + '" data-tool="' + (hasTool ? 1 : 0) + '" data-chip="' + esc(chip) + '">' +
    '<span class="row-main"><span class="row-title">' + esc(m.name) + newBadge(brand.id, m.id) + "</span>" + (sub ? '<span class="row-sub">' + sub + "</span>" : "") + "</span>" +
    '<span class="row-end">' + (n ? '<span class="pc" aria-label="' + plural(n, "photo") + '">' + ic(I.image, "sm") + n + "</span>" : "") + ic(I.chevR, "sm") + "</span></a>";
}
export function renderSeries(brand, series, asBrand) {
  var crumbs, title, sub;
  var total = series.models.length;
  if (asBrand) {
    setTitle(brand.name);
    crumbs = crumbsBrand(brand); title = esc(brand.name); sub = plural(total, "model");
  } else {
    setTitle(series.name + " \u00b7 " + brand.name);
    crumbs = [{ label: "Home", href: "#/" }, { label: brand.name, href: hashFor("b", brand.id) }, { label: series.name }];
    title = esc(series.name); sub = esc(brand.name) + " \u00b7 " + plural(total, "model");
  }
  var fkey = brand.id + "/" + series.id;
  var rows = series.models.map(function (m) { return { series: series, model: m }; });
  view.innerHTML = headHtml(crumbs, title, sub) +
    saveBoxHtml("brand", brand.id) +
    listToolsHtml(fkey, chipIdsIn(brand.id, series.models)) +
    '<div class="list" id="modelList">' + rows.map(function (it) { return modelRowHtml(brand, it.series, it.model); }).join("") + "</div>" +
    '<div class="empty" id="listEmpty" hidden>' + ic(I.search) + "<strong>No models match</strong>Try fewer characters or another filter.</div>";
  mountList(fkey);
}
export function chipIdsIn(brandId, models) {
  if (!state.CHIPS || !state.CHIPS.families) return [];
  var seen = {};
  models.forEach(function (m) {
    var f = chipFamily(brandId, m.id);
    if (f) seen[f] = 1;
  });
  return state.CHIPS.families.map(function (f) { return f.id; }).filter(function (id) { return seen[id]; });
}
export function listToolsHtml(fkey, chipIds) {
  var seg = function (val, label) {
    return '<button type="button" data-list-filter="' + val + '" aria-pressed="' + (state.listFilter === val) + '"><span>' + label + "</span></button>";
  };
  var activeChip = chipIds.indexOf(state.chipFilter) !== -1 ? state.chipFilter : "";
  var chips = chipIds.map(function (id) {
    return '<button type="button" class="chip" data-chip-filter="' + id + '" aria-pressed="' + (activeChip === id) + '">' + esc(familyName(id)) + "</button>";
  }).join("");
  return '<div class="toolbar"><label class="field">' + ic(I.search) +
    '<input type="search" id="modelFilter" placeholder="Filter by name or code" aria-label="Filter models by name or code" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" value="' + esc(state.modelFilters[fkey] || "") + '"></label>' +
    '<div class="seg" role="group" aria-label="Show">' + seg("all", "All") + seg("photos", "With photos") + seg("tool", "Tool route") + "</div>" +
    (chips ? '<div class="chips chipf" role="group" aria-label="Chipset">' + chips + "</div>" : "") +
    "</div>" +
    '<div class="card list-key">' + keyHtml() + "</div>" +
    '<p class="list-status" id="listStatus" aria-live="polite"></p>';
}
export function mountList(fkey) {
  var mf = document.getElementById("modelFilter");
  if (!mf) return;
  mf.addEventListener("input", function () { state.modelFilters[fkey] = mf.value; applyListFilter(); });
  view.querySelectorAll("[data-list-filter]").forEach(function (b) {
    b.addEventListener("click", function () {
      state.listFilter = b.getAttribute("data-list-filter");
      try { sessionStorage.setItem("ispg.filter", state.listFilter); } catch (e) {}
      view.querySelectorAll("[data-list-filter]").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
      applyListFilter();
    });
  });
  view.querySelectorAll("[data-chip-filter]").forEach(function (b) {
    b.addEventListener("click", function () {
      var id = b.getAttribute("data-chip-filter");
      state.chipFilter = state.chipFilter === id ? "" : id;
      try { sessionStorage.setItem("ispg.chip", state.chipFilter); } catch (e) {}
      view.querySelectorAll("[data-chip-filter]").forEach(function (x) {
        x.setAttribute("aria-pressed", x.getAttribute("data-chip-filter") === state.chipFilter ? "true" : "false");
      });
      applyListFilter();
    });
  });
  applyListFilter();
}
export function rowMatchesText(row, raw) {
  var q = raw.trim().toLowerCase();
  if (!q) return true;
  var tokens = searchWords(raw);
  var words = searchWords(row.getAttribute("data-name"));
  if (tokens.length && tokens.every(function (t) { return words.some(function (w) { return w.indexOf(t) === 0; }); })) return true;
  var qs = sq(raw);
  if (qs.length >= 2 && nameSuffixes(row.getAttribute("data-name")).some(function (x) { return x.indexOf(qs) === 0; })) return true;
  var qc = raw.toUpperCase().replace(/[^A-Z0-9]+/g, "");
  return qc.length >= 2 && row.getAttribute("data-codes").split(" ").some(function (c) { return c.indexOf(qc) === 0; });
}
export function applyListFilter() {
  var mf = document.getElementById("modelFilter");
  if (!mf) return;
  var rows = view.querySelectorAll("#modelList .row"), vis = 0;
  var chipOn = "";
  view.querySelectorAll("[data-chip-filter][aria-pressed='true']").forEach(function (b) { chipOn = b.getAttribute("data-chip-filter"); });
  rows.forEach(function (r) {
    var ok = rowMatchesText(r, mf.value) &&
      (state.listFilter === "all" || (state.listFilter === "photos" ? r.getAttribute("data-photos") === "1" : r.getAttribute("data-tool") === "1")) &&
      (!chipOn || r.getAttribute("data-chip") === chipOn);
    r.hidden = !ok;
    if (ok) vis++;
  });
  var filtered = vis !== rows.length;
  document.getElementById("listStatus").textContent = filtered && vis ? "Showing " + vis + " of " + rows.length : "";
  document.getElementById("listEmpty").hidden = vis > 0;
  document.getElementById("modelList").hidden = vis === 0;
}

export function variantsHtml(brand, series, model) {
  var vd = state.VDETAIL[brand.id + "/" + model.id];
  if (vd && Object.keys(vd).length) {
    var codes = Object.keys(vd).sort();
    return '<div class="sec"><h2>Variants</h2><span class="aside">Pick your exact code</span></div><div class="list">' + codes.map(function (code) {
      var d = vd[code] || {}, bits = [];
      if (d.chimera) bits.push(d.chimera.frp ? (d.chimera.unconfirmed ? '<span class="warn">Chimera unconfirmed</span>' : '<span class="ok">Chimera</span>' + (d.chimera.modes && d.chimera.modes.length ? " " + esc(d.chimera.modes.join(" / ")) : "")) : "No Chimera");
      if (d.tsm) bits.push("TSM" + (d.tsm.patch ? " " + esc(d.tsm.patch.slice(0, 7)) : ""));
      if (d.tsm && !(d.chimera && d.chimera.frp)) bits.push('<span class="warn">TSM only</span>');
      if (d.isp) bits.push('<span class="isp">ISP only</span>');
      if (d.eub) bits.push('<span class="ok">EUB bootloader</span>');
      var n = photosForCode(brand.id, model.id, code).length;
      return '<div class="row row-split"><a class="row-hit" href="' + hashFor("b", brand.id, series.id, model.id, "v", encodeURIComponent(code)) + '">' +
        '<span class="row-main"><span class="row-title mono">' + esc(code) + '</span><span class="row-sub">' + (bits.join(" \u00b7 ") || "Details") + "</span></span>" +
        '<span class="row-end">' + (n ? '<span class="pc" aria-label="' + plural(n, "photo") + '">' + ic(I.image, "sm") + n + "</span>" : "") + ic(I.chevR, "sm") + "</span></a>" +
        '<button type="button" class="iconbtn" data-copy="' + esc(code) + '" aria-label="Copy ' + esc(code) + '">' + ic(I.copy) + "</button></div>";
    }).join("") + "</div>";
  }
  var rows = state.VSPLIT[brand.id + "/" + model.id];
  if (rows && rows.length) {
    return '<div class="sec"><h2>Variants differ</h2><span class="aside">Chimera result per code</span></div><div class="list">' + rows.map(function (r) {
      var code = r.code.toUpperCase();
      return '<div class="row row-split"><span class="row-hit"><span class="row-main"><span class="row-title mono">' + esc(code) + '</span><span class="row-sub">' +
        (r.frp ? '<span class="ok">FRP</span>' + (r.modes && r.modes.length ? " \u00b7 " + esc(r.modes.join(" / ")) : "") : '<span class="warn">No FRP</span>') + "</span></span></span>" +
        '<button type="button" class="iconbtn" data-copy="' + esc(code) + '" aria-label="Copy ' + esc(code) + '">' + ic(I.copy) + "</button></div>";
    }).join("") + "</div>";
  }
  return "";
}
export function renderModel(brand, series, model, activeCat) {
  pushRecent(brand, series, model);
  var cat0 = activeCat ? findCategory(activeCat) : null;
  setTitle(brand.name + " " + model.name + (cat0 ? " " + cat0.name : ""));
  var counts = {};
  TAB_ORDER.forEach(function (id) { counts[id] = photosOf(brand.id, model.id, id).length; });
  var total = counts["test-point"] + counts["isp-pinout"] + counts["ufs-isp-pinout"];
  var active = cat0 ? cat0.id : (TAB_ORDER.filter(function (id) { return counts[id] > 0; })[0] || null);
  var head = headHtml(cat0 ? modelCrumbs(brand, series, model, { label: cat0.name }) : modelCrumbs(brand, series, model),
    esc(model.name), modelSub(brand, series), {
      actions: titleActs(brand, series, model),
      below: answerChipsHtml(brand.id, model.id)
    });
  /* Answer first: chip badge and the single best method, then the photo,
     then variants. Other doors stay below so the first screen is the method. */
  var main = routesCardHtml(brand, model, { part: "best" });
  var rt = routeOf(brand.id, model.id);
  if (!total && !cat0) {
    main += rt && rt.routeOnly
      ? '<div class="empty compact">' + ic(I.check) + "<div><strong>No photos needed</strong>This model has a software route. If an ISP fallback photo is published, it will appear here.</div></div>"
      : '<div class="empty compact">' + ic(I.image) + "<div><strong>No photos yet</strong>Nothing has been published for " + esc(model.name) + " so far.</div></div>";
  } else {
    /* Tabs only when there is a choice: categories with photos, plus an
       empty one when its URL was opened directly. */
    var tabs = TAB_ORDER.filter(function (id) { return counts[id] > 0 || id === active; });
    if (tabs.length > 1) {
      main += '<nav class="tabs" aria-label="Photo type">' + tabs.map(function (id) {
        var c = findCategory(id);
        return '<a class="tab" href="' + hashFor("b", brand.id, series.id, model.id, id) + '"' + (id === active ? ' aria-current="page"' : "") +
          ">" + esc(c.name) + ' <span class="n">' + counts[id] + "</span></a>";
      }).join("") + "</nav>";
    }
    var cat = findCategory(active), photos = photosOf(brand.id, model.id, active);
    if (photos.length) {
      main += stageHtml(photos.map(function (p) { return { p: p, cat: cat, title: photoTitle(p, model.name, cat.name) }; }));
    } else {
      var firstFull = TAB_ORDER.filter(function (id) { return counts[id] > 0; })[0];
      main += '<div class="empty">' + ic(I.image) + "<strong>No " + esc(cat.name) + " photos yet</strong>" +
        (firstFull ? '<a href="' + hashFor("b", brand.id, series.id, model.id, firstFull) + '">See ' + esc(findCategory(firstFull).name) + " photos</a>" :
          "Nothing has been published for " + esc(model.name) + " so far.") + "</div>";
    }
  }
  main += variantsHtml(brand, series, model);
  var side = bootloaderCardHtml(brand, model) + routesCardHtml(brand, model, { part: "rest" });
  view.innerHTML = head + '<div class="model-grid"><div class="main-col">' + main + "</div>" + (side ? '<aside class="side">' + side + "</aside>" : "") + "</div>";
}

export function renderVariant(brand, series, model, code) {
  pushRecent(brand, series, model);
  setTitle(brand.name + " " + model.name + " (" + code + ")");
  var head = headHtml(modelCrumbs(brand, series, model, { label: code }),
    esc(model.name) + ' <span class="code">' + esc(code) + "</span>", modelSub(brand, series) + " \u00b7 exact code", {
      actions: titleActs(brand, series, model, code),
      below: answerChipsHtml(brand.id, model.id, code)
    });
  var vphotos = photosForCode(brand.id, model.id, code);
  var main = "";
  if (vphotos.length) {
    main += stageHtml(vphotos.map(function (x) { return { p: x.p, cat: x.cat, title: photoTitle(x.p, model.name, x.cat.name) }; }));
  } else {
    /* No photo tagged with this exact code: show the model's photos
       rather than a dead end, and say so. */
    var fam = [];
    CATEGORIES.forEach(function (c) { photosOf(brand.id, model.id, c.id).forEach(function (p) { fam.push({ p: p, cat: c, title: photoTitle(p, model.name, c.name) }); }); });
    main = fam.length
      ? '<p class="shot-note">' + ic(I.info, "sm") + "No photo tagged " + esc(code) + " \u2014 showing all " + esc(model.name) + " photos</p>" + stageHtml(fam)
      : '<div class="empty">' + ic(I.image) + "<strong>No photos yet</strong>Nothing has been published for " + esc(model.name) + " so far.</div>";
  }
  var d = (state.VDETAIL[brand.id + "/" + model.id] || {})[code] || {};
  var res = "";
  if (d.chimera) {
    if (d.chimera.frp) {
      var ch = { patch: null, unconfirmed: !!d.chimera.unconfirmed };
      if (d.chimera.bits && d.chimera.bits.length) { ch.bits = d.chimera.bits; ch.bit = Math.max.apply(null, d.chimera.bits); }
      res += toolHtml("Chimera", "FRP" + (d.chimera.modes && d.chimera.modes.length ? " \u00b7 " + esc(d.chimera.modes.join(" / ")) : ""), proofHtml(ch));
    } else {
      res += toolHtml("Chimera", "", '<div class="tool-proof"><span class="bad">No FRP for this code</span></div>');
    }
  }
  if (d.tsm) {
    res += toolHtml("TSM PRO", esc(d.tsm.mode || "FRP"), proofHtml({ patch: d.tsm.patch || null, bit: d.tsm.bit === undefined ? null : d.tsm.bit, base: d.tsm.base, loader: d.tsm.loader, menu: d.tsm.menu, port: d.tsm.port, android: d.tsm.android, build: d.tsm.build }));
  }
  if (d.eub) {
    res += toolHtml("Chimera", "Bootloader unlock \u00b7 EUB",
      '<div class="tool-proof"><span class="ok">' + ic(I.check, "sm") + "Listed for this code</span><span>Exynos \u00b7 works even in FRP \u00b7 wipes phone, trips Knox</span></div>");
  }
  (d.comm || []).forEach(function (cm) {
    res += toolHtml(cm.tool, "FRP" + (cm.mode ? " \u00b7 " + esc(cm.mode) : "") + (cm.build ? " \u00b7 build " + esc(cm.build) : ""),
      proofHtml({ patch: cm.patch || null, bit: cm.bit === undefined ? null : cm.bit }).replace("</div>", '<span>' + esc(cm.tag || "Community report") + "</span></div>"));
  });
  var notes = "";
  if (d.tsm && !(d.chimera && d.chimera.frp)) notes += '<div class="note warn">' + ic(I.alert) + "<span><b>TSM only</b> \u2014 no Chimera support for " + esc(code) + ".</span></div>";
  if (d.isp) notes += '<div class="note isp">' + ic(I.chip) + "<span><b>ISP only</b> on this code \u2014 no software FRP route proven in any tool" +
    (d.isp.tool ? " \u00b7 ISP job proven by " + esc(d.isp.tool) : "") + (d.isp.patch ? " \u00b7 patch " + esc(d.isp.patch) : "") + ".</span></div>";
  var answer = '<div class="card answer">';
  if (res || notes) {
    answer += '<div class="door"><div class="door-head">Result for <span class="mono">' + esc(code) + '</span><span class="tag ok">This code</span></div>' +
      (res ? res.replace('class="tool"', 'class="tool" style="margin-top:12px"') : "") + "</div>" +
      (res ? notes : notes.replace('class="note', 'style="border-top:0" class="note'));
  } else {
    answer += '<div class="note" style="border-top:0"><span>No per-code result recorded yet. The family routes cover this model.</span></div>';
  }
  answer += "</div>";
  main = answer + main;
  var side = routesCardHtml(brand, model, { title: "Family routes", lead: "Cover every code of this model. For this phone, trust the result above.", family: true });
  view.innerHTML = head + '<div class="model-grid"><div class="main-col">' + main + "</div>" + (side ? '<aside class="side">' + side + "</aside>" : "") + "</div>";
}

export function renderBrandError(brand) {
  setTitle(brand.name);
  view.innerHTML = headHtml(crumbsBrand(brand), esc(brand.name), "") +
    '<div class="empty" role="alert">' + ic(I.wifi) + "<strong>Couldn\u2019t load " + esc(brand.name) + "</strong>Check your connection and try again." +
    '<br><button type="button" class="btn" data-retry-brand="' + esc(brand.id) + '">Retry</button></div>';
}

/* ---------- chipset views ---------- */
export function renderChipFamily(fid) {
  var fam = familyById(fid);
  var name = fam.name;
  setTitle(name);
  var keys = modelsForFamily(fid);
  var byBrand = {};
  keys.forEach(function (k) {
    var b = k.split("/")[0];
    byBrand[b] = (byBrand[b] || 0) + 1;
  });
  var brands = state.CATALOG.filter(function (b) { return byBrand[b.id]; }).sort(function (a, b) {
    return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
  });
  var rows = brands.map(function (b) {
    return '<a class="row" href="' + hashFor("chip", fid, b.id) + '"><span class="row-main"><span class="row-title">' + esc(b.name) +
      '</span><span class="row-sub">' + plural(byBrand[b.id], "model") + "</span></span><span class=\"row-end\">" + ic(I.chevR, "sm") + "</span></a>";
  }).join("");
  view.innerHTML = headHtml([{ label: "Home", href: "#/" }, { label: name }], esc(name),
    plural(keys.length, "model") + " \u00b7 " + plural(brands.length, "brand")) +
    (rows ? '<div class="list">' + rows + "</div>" : '<div class="empty">' + ic(I.chip) + "<strong>No models</strong>Nothing in the data maps to " + esc(name) + ".</div>");
}
export function renderChipBrand(fid, brand) {
  var name = familyName(fid);
  setTitle(brand.name + " \u00b7 " + name);
  var items = [];
  brand.series.forEach(function (s) {
    s.models.forEach(function (m) {
      if (chipFamily(brand.id, m.id) === fid) items.push({ series: s, model: m });
    });
  });
  var others = chipIdsIn(brand.id, brand.series.reduce(function (a, s) { return a.concat(s.models); }, []));
  var switcher = others.length > 1 ? '<div class="chips chipf" style="margin:0 0 12px">' + others.map(function (id) {
    return '<a class="chip" href="' + hashFor("chip", id, brand.id) + '"' + (id === fid ? ' aria-current="page"' : "") + ">" + esc(familyName(id)) + "</a>";
  }).join("") + "</div>" : "";
  var fkey = "chip/" + fid + "/" + brand.id;
  view.innerHTML = headHtml(
    [{ label: "Home", href: "#/" }, { label: name, href: hashFor("chip", fid) }, { label: brand.name }],
    esc(brand.name), name + " \u00b7 " + plural(items.length, "model")) +
    switcher +
    listToolsHtml(fkey, []) +
    '<div class="list" id="modelList">' + items.map(function (it) { return modelRowHtml(brand, it.series, it.model); }).join("") + "</div>" +
    '<div class="empty" id="listEmpty" hidden>' + ic(I.search) + "<strong>No models match</strong>Try fewer characters or another filter.</div>";
  mountList(fkey);
}



export function applyLiveCounts() {
  var el = document.getElementById("modelTotal");
  if (el && state.COUNT_TOTAL) el.textContent = state.COUNT_TOTAL.toLocaleString("en-US");
  if (!state.COUNT_BY) return;
  view.querySelectorAll("[data-brand-count]").forEach(function (n) {
    var id = n.getAttribute("data-brand-count");
    if (state.COUNT_BY[id] != null && !state.BRAND_FILES[id]) n.textContent = state.COUNT_BY[id].toLocaleString("en-US");
  });
}

/* ---------- keep screen awake (Screen Wake Lock) ---------- */
export function wakeSupported() { return "wakeLock" in navigator && !!navigator.wakeLock && typeof navigator.wakeLock.request === "function"; }
export function wakeButtons() {
  view.querySelectorAll("[data-wake]").forEach(function (b) { b.setAttribute("aria-pressed", state.wakeWanted ? "true" : "false"); });
}
export function wakeAcquire() {
  if (!state.wakeWanted || state.wakeSentinel || !wakeSupported() || document.visibilityState !== "visible") return;
  try {
    navigator.wakeLock.request("screen").then(function (s) {
      if (!state.wakeWanted || state.wakeSentinel) { s.release().catch(function () {}); return; }
      state.wakeSentinel = s;
      s.addEventListener("release", function () { if (state.wakeSentinel === s) state.wakeSentinel = null; });
    }).catch(function () {});
  } catch (e) {}
}
export function wakeRelease() {
  var s = state.wakeSentinel;
  state.wakeSentinel = null;
  if (s) { try { s.release().catch(function () {}); } catch (e) {} }
}
/* Called by route(): on a model page keep the screen on (unless switched
   off, remembered in localStorage); anywhere else let it sleep. */
export function wakeSync(onModelPage) {
  state.wakeWanted = !!onModelPage && wakeSupported() && lsGet("ispg.wake", 1) !== 0;
  if (state.wakeWanted) wakeAcquire(); else wakeRelease();
}
export function toggleWake() {
  var on = lsGet("ispg.wake", 1) === 0;
  lsSet("ispg.wake", on ? 1 : 0);
  state.wakeWanted = on;
  if (on) wakeAcquire(); else wakeRelease();
  wakeButtons();
  showToast(on ? "Screen stays on" : "Screen can sleep");
}
document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") wakeAcquire(); });

/* ---------- "New since your last visit" (client side) ----------
   The model list comes from data/search.json, which the external builder
   rewrites. Each visit stores a short hash of every model id in
   localStorage (ispg.seen). A model not in that set was added since the
   previous visit. The result is frozen in sessionStorage so the row and
   badges stay for the whole visit, then the stored set is refreshed.
   First visit: nothing is new. More than NEW_MAX new ids at once means a
   rebuild or an id change, not real additions, so nothing is flagged. */
export function newBadge(b, m) { return state.NEW[b + "/" + m] ? '<span class="new-badge">New</span>' : ""; }
export function computeNew() {
  if (state.NEW_READY || !state.ALL_MODELS.length) return;
  state.NEW_READY = true;
  var ids = state.ALL_MODELS.map(function (e) { return e.brand.id + "/" + e.model.id; });
  var snap = ssGet("ispg.newsnap");
  var fresh = [];
  if (snap !== null) {
    fresh = snap ? snap.split(",") : [];
  } else {
    var base = null;
    try { base = localStorage.getItem("ispg.seen"); } catch (e) {}
    if (base) {
      var have = {};
      base.split(",").forEach(function (h) { have[h] = 1; });
      ids.forEach(function (id) { if (!have[fnv(id)]) fresh.push(id); });
      if (fresh.length > state.NEW_MAX) fresh = [];
    }
    ssSet("ispg.newsnap", fresh.join(","));
    try { localStorage.setItem("ispg.seen", ids.map(fnv).join(",")); } catch (e) {}
  }
  var byId = {};
  state.ALL_MODELS.forEach(function (e) { byId[e.brand.id + "/" + e.model.id] = e; });
  fresh.forEach(function (id) { if (byId[id]) { state.NEW[id] = 1; state.NEW_LIST.push(byId[id]); } });
  view.querySelectorAll("a.row[href^='#/b/']").forEach(function (a) {
    var p = a.getAttribute("href").split("/");
    var t = a.querySelector(".row-title");
    if (t && p.length >= 5 && state.NEW[p[2] + "/" + p[4]] && !t.querySelector(".new-badge")) t.insertAdjacentHTML("beforeend", '<span class="new-badge">New</span>');
  });
  refreshNew();
}
export function newRowHtml() {
  if (!state.NEW_LIST.length || ssGet("ispg.newhide") === "1") return "";
  var rows = state.NEW_LIST.slice(0, state.NEW_SHOW).map(function (e) {
    return '<a class="row" href="' + hashFor("b", e.brand.id, e.series.id, e.model.id) + '"><span class="row-main"><span class="row-title">' + esc(e.model.name) +
      '<span class="new-badge">New</span></span><span class="row-sub">' + esc(e.brand.name) + (e.series.name && e.series.name !== "All Models" ? " \u00b7 " + esc(e.series.name) : "") +
      '</span></span><span class="row-end">' + ic(I.chevR, "sm") + "</span></a>";
  }).join("");
  var more = state.NEW_LIST.length > state.NEW_SHOW ? '<p class="aside" style="margin-top:8px">+ ' + (state.NEW_LIST.length - state.NEW_SHOW).toLocaleString("en-US") + " more. Search any model to find it.</p>" : "";
  return '<div class="sec"><h2>New since your last visit</h2><button type="button" class="linkbtn" data-new-hide>Hide</button></div><div class="list">' + rows + "</div>" + more;
}
export function refreshNew() {
  var w = document.getElementById("newWrap");
  if (w) w.innerHTML = newRowHtml();
}

