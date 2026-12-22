/* Photo stage on model pages, plus the zoomable lightbox. */
import { state } from "./state.js";
import { ic, I, esc } from "./util.js";
import { thumbOf, midOf, variantOf } from "./data.js";
import { lsGet, lsSet } from "./storage.js";

/* Photo stage: one large photo (mid-size file, thumb as placeholder),
   caption with code + source credit, thumbnail strip to switch. The full
   file loads only in the viewer. */
export function stageHtml(items) {
  state.stage.items = items; state.stage.index = 0;
  var p = items[0].p;
  var touch = window.matchMedia("(pointer: coarse)").matches;
  var h = '<div class="shot"><button type="button" class="frame" data-lb style="background-image:url(\'' + thumbOf(p.src) + '\')">' +
    '<img class="photo-img" id="stageImg" src="' + midOf(p.src) + '" data-full="' + esc(p.src) + '" alt="' + esc(items[0].title) + '" width="800" height="600" fetchpriority="high" decoding="async">' +
    '<span class="zoomhint">' + ic(I.zoom, "sm") + (touch ? "Tap to zoom" : "Click to zoom") + "</span></button></div>" +
    '<div class="cap" id="stageCap">' + capHtml(0) + "</div>";
  if (items.length > 1) {
    h += '<div class="strip" role="group" aria-label="Photos">' + items.map(function (it, i) {
      return '<button type="button" data-stage="' + i + '" aria-label="Photo ' + (i + 1) + " of " + items.length + '" aria-current="' + (i === 0) + '">' +
        '<img class="photo-img" src="' + thumbOf(it.p.src) + '" data-full="' + esc(it.p.src) + '" alt="" width="76" height="57" loading="lazy" decoding="async"></button>';
    }).join("") + "</div>";
  }
  return h;
}
export function capHtml(i) {
  var it = state.stage.items[i], v = variantOf(it.p), n = state.stage.items.length;
  return '<span class="cap-l"><b>' + esc(it.cat.name) + "</b>" + (n > 1 ? ' <span class="num">\u00b7 ' + (i + 1) + " of " + n + "</span>" : "") +
    '</span><span class="cap-r">Source: ' + esc(it.p.source) + "</span>" + (v ? '<span class="cap-codes">' + esc(v) + "</span>" : "");
}
export function setStage(i) {
  state.stage.index = i;
  var it = state.stage.items[i], img = document.getElementById("stageImg");
  if (!img) return;
  img.removeAttribute("data-fb"); img.removeAttribute("data-fb-full"); img.classList.remove("img-broken");
  img.parentNode.style.backgroundImage = "url('" + thumbOf(it.p.src) + "')";
  img.src = midOf(it.p.src); img.setAttribute("data-full", it.p.src); img.alt = it.title;
  document.getElementById("stageCap").innerHTML = capHtml(i);
  document.getElementById("view").querySelectorAll("[data-stage]").forEach(function (b, j) { b.setAttribute("aria-current", j === i ? "true" : "false"); });
}

/* ---------- viewer: pinch / pan / double-tap / wheel / swipe / Back ---------- */
var lbList = [], lbIndex = 0;
var lbOverlay = document.getElementById("lightbox");
var lbStage = document.getElementById("lbStage");
var lbSpin = document.getElementById("lbSpin");
var lbCaption = document.getElementById("lbCaption");
var lbSource = document.getElementById("lbSource");
var lbCounter = document.getElementById("lbCounter");
var lbOpenFull = document.getElementById("lbOpenFull");
var lbPrev = document.getElementById("lbPrev");
var lbNext = document.getElementById("lbNext");
var lbCloseBtn = document.getElementById("lbClose");
var lbImg = null, lbReturnFocus = null, lbPushed = false;
var lbZ = { scale: 1, tx: 0, ty: 0 };
var MAX_ZOOM = 6;

export function lbApply() {
  if (lbImg) lbImg.style.transform = "translate3d(" + lbZ.tx + "px," + lbZ.ty + "px,0) scale(" + lbZ.scale + ")";
  lbOverlay.classList.toggle("is-zoomed", lbZ.scale > 1.01);
}
/* Size the image to fit the whole screen at 1x; zoom is a transform. */
export function lbFit() {
  if (!lbImg) return;
  var nw = lbImg.naturalWidth || 4, nh = lbImg.naturalHeight || 3;
  var sw = lbStage.clientWidth, sh = lbStage.clientHeight;
  var k = Math.min(sw / nw, sh / nh);
  lbImg.style.width = Math.round(nw * k) + "px";
  lbImg.style.height = Math.round(nh * k) + "px";
  lbClampPan(); lbApply();
}
export function lbClampPan() {
  if (!lbImg) return;
  var mx = Math.max(0, (lbImg.offsetWidth * lbZ.scale - lbStage.clientWidth) / 2);
  var my = Math.max(0, (lbImg.offsetHeight * lbZ.scale - lbStage.clientHeight) / 2);
  lbZ.tx = Math.min(mx, Math.max(-mx, lbZ.tx));
  lbZ.ty = Math.min(my, Math.max(-my, lbZ.ty));
}
export function lbResetZoom() { lbZ = { scale: 1, tx: 0, ty: 0 }; lbApply(); }
export function lbZoomAt(ns, cx, cy) {
  if (!lbImg) return;
  ns = Math.min(MAX_ZOOM, Math.max(1, ns));
  var sr = lbStage.getBoundingClientRect();
  var px = cx - (sr.left + sr.width / 2), py = cy - (sr.top + sr.height / 2);
  var k = ns / lbZ.scale;
  lbZ.tx = px - (px - lbZ.tx) * k;
  lbZ.ty = py - (py - lbZ.ty) * k;
  lbZ.scale = ns;
  if (ns === 1) { lbZ.tx = 0; lbZ.ty = 0; }
  lbClampPan(); lbApply();
}
export function lbZoomCenter(f) { var r = lbStage.getBoundingClientRect(); lbZoomAt(lbZ.scale * f, r.left + r.width / 2, r.top + r.height / 2); }
export function showLbPhoto() {
  var it = lbList[lbIndex];
  if (!it) return;
  if (lbImg) lbImg.remove();
  lbImg = document.createElement("img");
  lbImg.className = "lb-img loading";
  lbImg.decoding = "async";
  lbImg.draggable = false;
  lbImg.alt = it.title;
  lbImg.addEventListener("load", lbFit);
  lbStage.insertBefore(lbImg, lbSpin);
  lbResetZoom();
  lbCaption.textContent = it.title;
  lbSource.textContent = "Source: " + it.p.source;
  lbCounter.textContent = lbList.length > 1 ? (lbIndex + 1) + " / " + lbList.length : "";
  lbOpenFull.href = it.p.src;
  lbPrev.hidden = lbNext.hidden = lbList.length < 2;
  /* Mid-size image first (usually cached from the page), full file
     swapped in once decoded. */
  lbSpin.classList.add("on");
  var img = lbImg;
  img.src = midOf(it.p.src);
  var full = new Image();
  full.onload = full.onerror = function () {
    if (lbImg !== img) return;
    if (full.naturalWidth) img.src = it.p.src;
    else { img.dataset.full = it.p.src; img.src = it.p.src; }
    img.classList.remove("loading"); lbSpin.classList.remove("on");
  };
  full.src = it.p.src;
}
export function lbStep(d) { if (lbList.length < 2) return; lbIndex = (lbIndex + d + lbList.length) % lbList.length; showLbPhoto(); }
export function openLightbox(items, i) {
  lbList = items; lbIndex = i;
  lbReturnFocus = document.activeElement;
  lbOverlay.classList.add("open");
  lbOverlay.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  showLbPhoto();
  if (!lbPushed) { try { history.pushState({ lb: 1 }, ""); lbPushed = true; } catch (e) {} }
  setTimeout(function () { if (lbOverlay.classList.contains("open")) lbCloseBtn.focus(); }, 0);
}
export function closeLightbox(fromPop) {
  if (!lbOverlay.classList.contains("open")) return;
  if (!fromPop && lbPushed) { lbPushed = false; history.back(); }
  lbPushed = false;
  lbOverlay.classList.remove("open", "is-zoomed");
  lbOverlay.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
  lbSpin.classList.remove("on");
  if (lbImg) { lbImg.remove(); lbImg = null; }
  if (lbReturnFocus && document.contains(lbReturnFocus)) lbReturnFocus.focus({ preventScroll: true });
  lbReturnFocus = null;
}
window.addEventListener("popstate", function () { if (lbPushed) { lbPushed = false; closeLightbox(true); } });
window.addEventListener("resize", function () { if (lbImg) lbFit(); });
lbPrev.addEventListener("click", function () { lbStep(-1); });
lbNext.addEventListener("click", function () { lbStep(1); });
lbCloseBtn.addEventListener("click", function () { closeLightbox(false); });
var lbEnhanceBtn = document.getElementById("lbEnhance");
export function setEnhance(on, save) {
  lbOverlay.classList.toggle("enhance", on);
  lbEnhanceBtn.setAttribute("aria-pressed", on ? "true" : "false");
  if (save) lsSet("ispg.enhance", on ? 1 : 0);
}
setEnhance(lsGet("ispg.enhance", 0) === 1, false);
lbEnhanceBtn.addEventListener("click", function () { setEnhance(lbEnhanceBtn.getAttribute("aria-pressed") !== "true", true); });
document.getElementById("lbZoomIn").addEventListener("click", function () { lbZoomCenter(1.6); });
document.getElementById("lbZoomOut").addEventListener("click", function () { lbZoomCenter(1 / 1.6); });

/* Gestures: 1 pointer = pan (zoomed) or swipe (1x); 2 pointers = pinch;
   a quick double tap toggles 1x / 2.5x at the tap point; a single tap
   on the black area (not the photo) closes. */
var lbPointers = new Map(), lbDrag = null, lbPinch = null, lbSwipe = null, lbLastTap = 0, lbMoved = false, lbTapTimer = null;
export function lbPts() { return Array.from(lbPointers.values()); }
lbStage.addEventListener("pointerdown", function (e) {
  if (e.button && e.button !== 0) return;
  try { lbStage.setPointerCapture(e.pointerId); } catch (err) {}
  lbPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (lbPointers.size === 2) {
    var pts = lbPts();
    lbPinch = { d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2 };
    lbDrag = null; lbSwipe = null; lbMoved = true;
  } else if (lbPointers.size === 1) {
    lbMoved = false;
    lbSwipe = { x: e.clientX, y: e.clientY, t: Date.now() };
    if (lbZ.scale > 1) lbDrag = { x: e.clientX, y: e.clientY, tx: lbZ.tx, ty: lbZ.ty };
  }
});
lbStage.addEventListener("pointermove", function (e) {
  if (!lbPointers.has(e.pointerId)) return;
  lbPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (lbSwipe && Math.hypot(e.clientX - lbSwipe.x, e.clientY - lbSwipe.y) > 8) lbMoved = true;
  if (lbPinch && lbPointers.size === 2) {
    var pts = lbPts();
    var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    var mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
    lbZ.tx += mx - lbPinch.mx; lbZ.ty += my - lbPinch.my;
    if (lbPinch.d > 0) lbZoomAt(lbZ.scale * (d / lbPinch.d), mx, my);
    lbClampPan(); lbApply();
    lbPinch = { d: d, mx: mx, my: my };
  } else if (lbDrag) {
    lbZ.tx = lbDrag.tx + (e.clientX - lbDrag.x);
    lbZ.ty = lbDrag.ty + (e.clientY - lbDrag.y);
    lbClampPan(); lbApply();
  }
});
export function lbPointerEnd(e) {
  if (!lbPointers.has(e.pointerId)) return;
  var single = lbPointers.size === 1 && lbSwipe;
  var dx = single ? e.clientX - lbSwipe.x : 0, dy = single ? e.clientY - lbSwipe.y : 0;
  lbPointers.delete(e.pointerId);
  if (lbPointers.size < 2) lbPinch = null;
  if (lbPointers.size === 1 && lbZ.scale > 1) { var p0 = lbPts()[0]; lbDrag = { x: p0.x, y: p0.y, tx: lbZ.tx, ty: lbZ.ty }; }
  if (lbPointers.size) return;
  lbDrag = null;
  if (single && lbZ.scale === 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) { lbSwipe = null; lbStep(dx < 0 ? 1 : -1); return; }
  if (single && lbZ.scale === 1 && dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.3) { lbSwipe = null; closeLightbox(false); return; }
  if (single && !lbMoved && e.type === "pointerup") {
    var now = Date.now(), x = e.clientX, y = e.clientY;
    if (now - lbLastTap < 300) {
      clearTimeout(lbTapTimer); lbLastTap = 0;
      if (lbZ.scale > 1) lbResetZoom(); else lbZoomAt(2.5, x, y);
    } else {
      lbLastTap = now;
      var onImg = false;
      if (lbImg) { var r = lbImg.getBoundingClientRect(); onImg = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }
      if (!onImg && lbZ.scale === 1) lbTapTimer = setTimeout(function () { closeLightbox(false); }, 300);
    }
  }
  lbSwipe = null;
}
lbStage.addEventListener("pointerup", lbPointerEnd);
lbStage.addEventListener("pointercancel", lbPointerEnd);
lbStage.addEventListener("wheel", function (e) {
  e.preventDefault();
  var dy = Math.max(-100, Math.min(100, e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY));
  lbZoomAt(lbZ.scale * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.004)), e.clientX, e.clientY);
}, { passive: false });
document.addEventListener("keydown", function (e) {
  if (!lbOverlay.classList.contains("open")) return;
  var pan = function (x, y) { lbZ.tx += x; lbZ.ty += y; lbClampPan(); lbApply(); };
  if (e.key === "ArrowLeft") { e.preventDefault(); if (lbZ.scale > 1) pan(60, 0); else lbStep(-1); }
  else if (e.key === "ArrowRight") { e.preventDefault(); if (lbZ.scale > 1) pan(-60, 0); else lbStep(1); }
  else if (e.key === "ArrowUp" && lbZ.scale > 1) { e.preventDefault(); pan(0, 60); }
  else if (e.key === "ArrowDown" && lbZ.scale > 1) { e.preventDefault(); pan(0, -60); }
  else if (e.key === "+" || e.key === "=") lbZoomCenter(1.5);
  else if (e.key === "-" || e.key === "_") lbZoomCenter(1 / 1.5);
  else if (e.key === "0") lbResetZoom();
  else if (e.key === "e" || e.key === "E") setEnhance(lbEnhanceBtn.getAttribute("aria-pressed") !== "true", true);
  else if (e.key === "Escape") closeLightbox(false);
  else if (e.key === "Tab") {
    var f = Array.prototype.filter.call(lbOverlay.querySelectorAll("button, a[href]"), function (el) { return !el.hidden && el.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (f.indexOf(document.activeElement) === -1) { e.preventDefault(); first.focus(); }
  }
});

