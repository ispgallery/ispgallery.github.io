/* Tool-route ranking, door groups, and route/bootloader cards. */
import { state } from "./state.js";
import { ic, I, esc, plural } from "./util.js";

/* ---------- routes ---------- */
export function routeOf(brandId, modelId) { return state.ROUTES[brandId + "/" + modelId] || null; }
export function liteOf(modelId, brandId) {
  if (brandId && state.LITE[brandId + "/" + modelId]) return state.LITE[brandId + "/" + modelId];
  return null;
}
var TOOL_ORDER = ["Chimera", "UnlockTool", "TSM PRO", "Pandora"];
export function routeAlts(brandId, modelId) {
  var r = routeOf(brandId, modelId);
  if (!r || r.r !== "tool") return [];
  var alts = (r.alts && r.alts.length) ? r.alts.slice() : [{ mode: r.mode || null, tool: r.tool || "" }];
  alts.sort(function (a, b) {
    var ia = TOOL_ORDER.indexOf(a.tool), ib = TOOL_ORDER.indexOf(b.tool);
    if (ia === -1) ia = 99; if (ib === -1) ib = 99;
    return ia - ib;
  });
  return alts;
}
export function bitRuns(bits) {
  var runs = [], start = bits[0], prev = bits[0];
  for (var i = 1; i < bits.length; i++) {
    if (bits[i] === prev + 1) { prev = bits[i]; continue; }
    runs.push(start === prev ? String(start) : start + "\u2013" + prev);
    start = prev = bits[i];
  }
  runs.push(start === prev ? String(start) : start + "\u2013" + prev);
  return runs.join(", ");
}
var DOOR_PRIORITY = { "download mode": 0, "edl": 1, "eub": 2, "brom": 3, "brom test point": 3, "preloader": 4, "mtk": 5, "unisoc": 6, "adb": 7, "mtp": 8, "test point": 9, "diag": 10 };
/* Routes grouped by door (mode); the group with the strongest, newest
   proof sorts first and is marked "Start here". */
export function doorGroups(brandId, modelId) {
  var groups = [], byDoor = {};
  routeAlts(brandId, modelId).forEach(function (a) {
    var door = a.mode || "Cable route";
    if (!byDoor[door]) { byDoor[door] = { door: door, alts: [] }; groups.push(byDoor[door]); }
    byDoor[door].alts.push(a);
  });
  function gscore(g) {
    var cls = 0, patch = "";
    g.alts.forEach(function (a) {
      if (a.patch) { if (cls < 2 || a.patch > patch) { cls = 2; patch = a.patch; } }
      else if ((a.bit !== undefined && a.bit !== null) || (a.bits && a.bits.length)) { if (cls < 1) cls = 1; }
    });
    return [cls, patch];
  }
  groups.sort(function (g1, g2) {
    var s1 = gscore(g1), s2 = gscore(g2);
    if (s1[0] !== s2[0]) return s2[0] - s1[0];
    if (s1[1] !== s2[1]) return s1[1] < s2[1] ? 1 : -1;
    var p1 = DOOR_PRIORITY[g1.door.split("/")[0].trim().toLowerCase()];
    var p2 = DOOR_PRIORITY[g2.door.split("/")[0].trim().toLowerCase()];
    if (p1 === undefined) p1 = 50;
    if (p2 === undefined) p2 = 50;
    if (p1 !== p2) return p1 - p2;
    return g1.door < g2.door ? -1 : 1;
  });
  return groups;
}
export function hasBit(a) { return a.bit !== undefined && a.bit !== null; }
export function altHasProof(a) { return !!(a.patch || (a.bits && a.bits.length) || hasBit(a)); }
export function tsmOnly(brandId, modelId) {
  var tools = {};
  routeAlts(brandId, modelId).forEach(function (a) { tools[a.tool] = true; });
  return !!(tools["TSM PRO"] && !tools["Chimera"]);
}
/* One-line route summary for list rows and search hits. */
export function routeSummary(brandId, modelId) {
  var r = routeOf(brandId, modelId);
  if (r) {
    if (r.r === "isp") return { cls: "isp", text: "ISP only" };
    if (r.r === "auth") return { cls: "isp", text: "Auth only" };
    var g = doorGroups(brandId, modelId);
    if (!g.length) return null;
    var tools = [];
    g[0].alts.forEach(function (a) { if (tools.indexOf(a.tool) === -1) tools.push(a.tool); });
    return { cls: g[0].alts.some(altHasProof) ? "ok" : "", text: g[0].door + " \u00b7 " + tools.join(", ") + (g.length > 1 ? " +" + (g.length - 1) : "") };
  }
  var L = liteOf(modelId, brandId);
  if (!L) return null;
  if (L[0] === 2) return { cls: "isp", text: "ISP only" };
  if (L[0] === 3) return { cls: "isp", text: "Auth only" };
  return { cls: (L[3] || L[4] !== null && L[4] !== undefined || L[5]) ? "ok" : "", text: L[1] + (L[2] ? " \u00b7 " + L[2] : "") };
}


export function toolLogo(tool) {
  var src = { "Chimera": "assets/logo-chimera.png", "UnlockTool": "assets/logo-unlocktool.png", "TSM PRO": "assets/logo-tsm.png" }[tool];
  return '<span class="tool-logo' + (tool === "Chimera" ? " fill" : "") + '" aria-hidden="true">' + (src ? '<img src="' + src + '" alt="" width="22" height="22" loading="lazy" decoding="async">' : esc((tool || "?").charAt(0))) + "</span>";
}
export function proofHtml(a) {
  if (a.unconfirmed) return '<div class="tool-proof"><span class="warn">Unconfirmed \u00b7 not in Chimera catalogue for this code</span></div>';
  var out = [];
  if (a.patch) out.push('<span class="ok">' + ic(I.check, "sm") + "Patch " + esc(a.patch) + "</span>");
  if (a.bits && a.bits.length > 1) out.push('<span class="num">Bits ' + esc(bitRuns(a.bits)) + "</span>");
  else if (hasBit(a)) out.push('<span class="num">Bit ' + esc(String(a.bit)) + "</span>");
  [["Base", a.base], ["Loader", a.loader], ["Menu", a.menu], ["Port", a.port], ["Android", a.android], ["Build", a.build]].forEach(function (f) {
    if (f[1]) out.push("<span>" + f[0] + " " + esc(f[1]) + "</span>");
  });
  if (!a.patch && out.length) out.unshift('<span class="ok">' + ic(I.check, "sm") + "Proven</span>");
  if (!out.length) out.push("<span>Listed \u00b7 no patch or bit proof</span>");
  return '<div class="tool-proof">' + out.join("") + "</div>";
}
export function toolHtml(tool, modeText, proof) {
  return '<div class="tool">' + toolLogo(tool) + '<div class="tool-main"><div class="tool-name">' + esc(tool) +
    (modeText ? ' <span class="mode">\u00b7 ' + modeText + "</span>" : "") + "</div>" + proof + "</div></div>";
}
export function doorsHtml(groups, firstNote, markFirst) {
  return groups.map(function (g, gi) {
    var lead = markFirst && gi === 0;
    return '<div class="door"><div class="door-head">' + esc(g.door) + (lead ? '<span class="tag ok">Start here</span>' : "") + "</div>" +
      (lead && firstNote ? '<div class="door-note">No soldering, no drill</div>' : "") +
      g.alts.map(function (a) { return toolHtml(a.tool, "", proofHtml(a)); }).join("") + "</div>";
  }).join("");
}
/* Legend. Mode names follow their standard meanings (Qualcomm EDL,
   MediaTek BROM, Samsung Odin download mode). Patch/Bits follow how
   Chimera and TSM PRO list support ("up to <date> security patch",
   "BIT" = Samsung bootloader binary, 5th character from the right of
   the firmware version). */

var KEY = [
  ["Start here", "The route with the strongest and newest proof on record. Try it first."],
  ["Proven", "On record with bit numbers for this tool, but no patch date."],
  ["Listed", "The tool lists this model, but no patch or bit proof is on record."],
  ["Unconfirmed", "Badge kept from older listing; Chimera's current catalogue has no FRP procedure for this exact code. Try only if the phone is already on the bench."],
  ["TSM only", "Only TSM PRO lists this model; Chimera does not."],
  ["Auth only", "No free route in the lab tools (TSM PRO, UnlockTool, Chimera, DFT Pro, MDM Fix Tool). FRP/Mi Account needs sideload or EDL auth credits, temp-root credits, a paid server service, or F64 ISP/chip-off."],
  ["EUB bootloader", "Chimera lists Unlock / Relock Bootloader in EUB mode for this exact Exynos code. EUB works at chip level, so it does not need Settings or the OEM-unlock switch and can run while the phone is stuck in FRP. Unlocking wipes the phone and trips Knox."],
  ["EDL", "Qualcomm Emergency Download mode (USB 9008). A low-level mode that tools use for flashing and FRP work; if the phone can't boot, it is entered by shorting a test point on the board."],
  ["BROM", "MediaTek Boot ROM mode. The chip's built-in first-stage mode, which runs before anything on the phone's storage."],
  ["Download Mode", "Samsung's firmware download mode (Odin mode), where the phone accepts firmware from a PC tool such as Odin."],
  ["MTK", "MediaTek. A route listed only as \"MTK\" does not say which MediaTek mode (such as BROM or Preloader) it uses."],
  ["Patch", "The newest security-patch level the tool lists support for on this model. Later patches may not be supported."],
  ["Bits", "Samsung bootloader binary (the 5th character from the right in the firmware version). The bit numbers listed are the ones the tool supports."]
];
export function keyHtml() {
  return '<details class="key"><summary>' + ic(I.info, "sm") + "What do these labels mean?" + ic(I.chevR, "sm chev") + "</summary><dl>" +
    KEY.map(function (k) {
      return "<dt>" + esc(k[0]) + "</dt>" + (k[1] ? "<dd>" + esc(k[1]) + "</dd>" : '<dd class="todo">Definition coming soon</dd>');
    }).join("") + "</dl></details>";
}
export function routesCardHtml(brand, model, opts) {
  opts = opts || {};
  var rt = routeOf(brand.id, model.id);
  var all = (rt && rt.r === "tool") ? doorGroups(brand.id, model.id) : [];
  var groups = all;
  if (opts.part === "best") groups = all.slice(0, 1);
  else if (opts.part === "rest") groups = all.slice(1);
  if (groups.length) {
    var title = opts.title || (opts.part === "best" ? "" : (opts.part === "rest" ? "Other routes" : "Tool routes"));
    var head = title ? '<div class="sec"><h2>' + title + "</h2></div>" : "";
    var legend = opts.part === "rest" ? "" : keyHtml();
    var tsm = (opts.part !== "rest" && tsmOnly(brand.id, model.id))
      ? '<div class="note warn">' + ic(I.alert) + "<span><b>TSM only</b> \u2014 Chimera has no route for this model.</span></div>" : "";
    var more = (opts.part === "best" && all.length > 1)
      ? '<div class="note"><span>' + (all.length - 1) + " more " + (all.length - 1 === 1 ? "route" : "routes") + " below</span></div>" : "";
    return head + (opts.lead ? '<p class="sub" style="margin:-4px 0 10px">' + opts.lead + "</p>" : "") +
      '<div class="card' + (opts.part === "best" ? " answer" : "") + '">' +
      doorsHtml(groups, !opts.family && opts.part !== "rest", opts.part !== "rest") + more + tsm + legend + "</div>";
  }
  if (opts.part === "rest") return "";
  if (rt && rt.r === "isp") {
    return '<div class="card answer"><div class="note isp" style="border-top:0">' + ic(I.chip) +
      "<span><b>ISP only</b> \u2014 no tool route known.</span></div></div>";
  }
  if (rt && rt.r === "auth") {
    return '<div class="card answer"><div class="note isp" style="border-top:0">' + ic(I.chip) +
      "<span><b>Auth only</b> \u2014 no free tool route in TSM PRO, UnlockTool, Chimera, DFT Pro or MDM Fix Tool. Doors: sideload/auth credits, temp-root credits, server Mi Account, or F64 ISP/chip-off." +
      (rt.note ? " " + esc(rt.note) : "") + "</span></div>" + keyHtml() + "</div>";
  }
  return "";
}
/* Chimera EUB bootloader unlock (Exynos): per-code stamp in vdetail.
   Model page shows the badge card; the exact code page shows the tool row. */
export function eubCodes(brandId, modelId) {
  var vd = state.VDETAIL[brandId + "/" + modelId] || {};
  return Object.keys(vd).filter(function (c) { return vd[c] && vd[c].eub; }).sort();
}
export function bootloaderCardHtml(brand, model) {
  var codes = eubCodes(brand.id, model.id);
  if (!codes.length) return "";
  return '<div class="sec"><h2>Bootloader unlock</h2></div><div class="card"><div class="door">' +
    '<div class="door-head">EUB<span class="tag ok">Exynos</span></div>' +
    '<div class="door-note">Works at chip level \u2014 no Settings or OEM-unlock switch needed, even in FRP. Wipes the phone, trips Knox.</div>' +
    toolHtml("Chimera", "Unlock / Relock Bootloader",
      '<div class="tool-proof"><span class="ok">' + ic(I.check, "sm") + "Listed for " + plural(codes.length, "code") + "</span><span>Pick your exact code under Variants</span></div>") +
    "</div></div>";
}
