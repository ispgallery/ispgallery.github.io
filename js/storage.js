/* localStorage / sessionStorage helpers. Keys stay ispg.*. */
import { showToast } from "./util.js";

export function lsGet(key, dflt) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : dflt; } catch (e) { return dflt; } }
export function lsSet(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }

/* ---------- recents (localStorage ispg.recent, last 8) ---------- */
export function getRecents() { var r = lsGet("ispg.recent", []); return Array.isArray(r) ? r : []; }
export function pushRecent(brand, series, model) {
  var item = { b: brand.id, s: series.id, m: model.id, n: model.name, bn: brand.name };
  var list = getRecents().filter(function (x) { return !(x.b === item.b && x.m === item.m); });
  list.unshift(item);
  lsSet("ispg.recent", list.slice(0, 8));
}

/* ---------- favourites (localStorage ispg.fav) ---------- */
export function getFavs() { var r = lsGet("ispg.fav", []); return Array.isArray(r) ? r : []; }
export function isFav(brandId, modelId) {
  return getFavs().some(function (x) { return x.b === brandId && x.m === modelId; });
}
export function toggleFav(btn) {
  var item = { b: btn.getAttribute("data-b"), s: btn.getAttribute("data-s"), m: btn.getAttribute("data-m"), n: btn.getAttribute("data-n"), bn: btn.getAttribute("data-bn") };
  var list = getFavs().filter(function (x) { return !(x.b === item.b && x.m === item.m); });
  var on = btn.getAttribute("aria-pressed") !== "true";
  if (on) list.unshift(item);
  lsSet("ispg.fav", list.slice(0, 24));
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  btn.setAttribute("aria-label", (on ? "Unpin " : "Pin ") + item.n);
  showToast(on ? "Pinned " + item.n : "Unpinned " + item.n);
}

export function fnv(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); }
export function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
export function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }

