/* Search ranking engine. Pure aside from location.hash and state.ALL_MODELS.
   Safe to import from Node (scripts/test_search.js). */
import { state } from "./state.js";

/* Ranking: code exact (0) > name exact (1) > code prefix (2) > name
   prefix (3) > word prefix (4) > code contains (5) > name contains (6).
   Names match on word prefixes ("a12" matches "A12", not "Nova 12").
   Contains-tier hits (5, 6) are only used when nothing better matched,
   so "a12" no longer returns htc_a12ul or Nokia 2.4. On a brand page,
   a same-brand hit at word-prefix or better outranks other brands, so
   "a05s" on Samsung lists Galaxy A05s above itel's exact "A05s". */
export function currentBrandId() {
  var hash = (typeof location !== "undefined" && location.hash) ? location.hash : "";
  var segs = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (segs[0] === "b") return segs[1] || "";
  if (segs[0] === "chip") return segs[2] || "";
  return "";
}
/* Forgiving match: case, spaces, hyphens, dots and other punctuation are
   ignored. Names are squashed to one string, plus one suffix per word
   start, so "a 12" / "a-12" / "A12" all hit "Galaxy A12" and "a12"
   does not hit "Nova 12". Codes are squashed too ("sm a057" = SM-A057F).
   Ranks: 0 code exact, 1 name exact, 2 code prefix, 3 name prefix,
   4 word prefix, 5 code contains, 6 name contains, 7 one typo (only
   when nothing else matched). Everything is precomputed once. */
export function sq(s) { return String(s || "").toLowerCase().replace(/\+/g, "plus").replace(/[^a-z0-9]+/g, ""); }
export function searchWords(s) { return String(s || "").toLowerCase().replace(/\+/g, " plus ").split(/[^a-z0-9]+/).filter(Boolean); }
export function nameSuffixes(name) {
  var w = searchWords(name), out = [];
  for (var i = 0; i < w.length; i++) out.push(w.slice(i).join(""));
  return out;
}
export function within1(a, b) {
  var la = a.length, lb = b.length;
  if (la - lb > 1 || lb - la > 1) return false;
  var i = 0;
  while (i < la && i < lb && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  if (i === la && i === lb) return true;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return i + 1 < la && a.charAt(i) === b.charAt(i + 1) && a.charAt(i + 1) === b.charAt(i) && a.slice(i + 2) === b.slice(i + 2);
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
}
export function prepModel(e) {
  var suf = nameSuffixes(e.model.name);
  e.nm = suf[0] || "";
  e.suf = suf.slice(1);
  /* Brand/series are searchable too: "Samsung A12" and
     "Redmi Note 13 Pro 5G" must hit even when the brand is not
     repeated in the model name. */
  e.alt = [sq(e.brand.name + " " + e.model.name), sq(e.series.name + " " + e.model.name)];
  e.words = searchWords(e.brand.name + " " + e.series.name + " " + e.model.name);
  e.sc = e.codes.map(sq);
  return e;
}
export function searchModels(raw) {
  var qs = sq(raw);
  var tokens = searchWords(raw);
  var curBrand = currentBrandId();
  var out = [];
  if (!qs) return out;
  var codeOk = qs.length >= 3;
  state.ALL_MODELS.forEach(function (e) {
    var rank = -1, matchedCode = null, i, c;
    if (codeOk) {
      for (i = 0; i < e.sc.length; i++) {
        c = e.sc[i];
        if (c === qs) { rank = 0; matchedCode = e.codes[i]; break; }
        var at = c.indexOf(qs);
        if (at === 0) { if (rank < 0 || rank > 2) { rank = 2; matchedCode = e.codes[i]; } }
        else if (at > 0 && rank < 0) { rank = 5; matchedCode = e.codes[i]; }
      }
    }
    var nameRank = -1;
    if (e.nm === qs || e.alt.indexOf(qs) !== -1) nameRank = 1;
    else if (e.nm.indexOf(qs) === 0 || e.alt.some(function (x) { return x.indexOf(qs) === 0; })) nameRank = 3;
    else {
      for (i = 0; i < e.suf.length; i++) if (e.suf[i].indexOf(qs) === 0) { nameRank = 4; break; }
      if (nameRank < 0 && tokens.length > 1 && tokens.every(function (t) { return e.words.some(function (w) { return w.indexOf(t) === 0; }); })) nameRank = 4.5;
      if (nameRank < 0 && qs.length >= 2 && e.nm.indexOf(qs) !== -1) nameRank = 6;
    }
    if (nameRank >= 0 && (rank < 0 || nameRank < rank)) { rank = nameRank; matchedCode = null; }
    if (rank >= 0) out.push({ e: e, rank: rank, matchedCode: matchedCode });
  });
  if (out.some(function (h) { return h.rank < 5; })) out = out.filter(function (h) { return h.rank < 5; });
  if (!out.length && qs.length >= 4) {
    var L = qs.length, qDigits = qs.replace(/[^0-9]/g, "");
    var digitOk = function (x) { return !qDigits || x.replace(/[^0-9]/g, "").indexOf(qDigits) !== -1; };
    state.ALL_MODELS.forEach(function (e) {
      var hit = digitOk(e.nm) && (within1(qs, e.nm.slice(0, L)) || within1(qs, e.nm.slice(0, L + 1)) || within1(qs, e.nm.slice(0, L - 1))), mc = null, i;
      for (i = 0; !hit && i < e.suf.length; i++) hit = digitOk(e.suf[i]) && (within1(qs, e.suf[i].slice(0, L)) || within1(qs, e.suf[i].slice(0, L + 1)));
      for (i = 0; !hit && i < e.sc.length; i++) {
        if (digitOk(e.sc[i]) && (within1(qs, e.sc[i].slice(0, L)) || within1(qs, e.sc[i].slice(0, L + 1)))) { hit = true; mc = e.codes[i]; }
      }
      if (hit) out.push({ e: e, rank: 7, matchedCode: mc });
    });
  }
  out.sort(function (a, b) {
    var aBoost = curBrand && a.e.brand.id === curBrand && a.rank <= 4 ? 0 : 1;
    var bBoost = curBrand && b.e.brand.id === curBrand && b.rank <= 4 ? 0 : 1;
    if (aBoost !== bBoost) return aBoost - bBoost;
    if (a.rank !== b.rank) return a.rank - b.rank;
    var ab = a.e.brand.id === curBrand ? 0 : 1, bb = b.e.brand.id === curBrand ? 0 : 1;
    if (ab !== bb) return ab - bb;
    return a.e.model.name < b.e.model.name ? -1 : a.e.model.name > b.e.model.name ? 1 : 0;
  });
  return out;
}

