#!/usr/bin/env node
/* Regression tests for the shell search. Imports the real search ES
   module (js/search.js) and runs it against data/search.json.
   No framework, no build step. */
const fs = require("fs"), path = require("path");
const { pathToFileURL } = require("url");
const root = path.join(__dirname, "..");

(async function () {
  /* currentBrandId() reads location.hash; Node has no location. */
  globalThis.location = { hash: "" };
  const { state } = await import(pathToFileURL(path.join(root, "js/state.js")).href);
  const { prepModel, searchModels } = await import(pathToFileURL(path.join(root, "js/search.js")).href);
  const data = JSON.parse(fs.readFileSync(path.join(root, "data/search.json"), "utf8"));
  state.ALL_MODELS = data.models.map(e => prepModel({
    brand: { id: e.b, name: e.bn }, series: { id: e.s, name: e.sn },
    model: { id: e.m, name: e.mn }, codes: e.c || []
  }));
  const cases = [
    ["Samsung A12", "samsung/galaxy-a12"],
    ["A12", "samsung/galaxy-a12"],
    ["Galaxy A12", "samsung/galaxy-a12"],
    ["SM-A125F", "samsung/galaxy-a12"],
    ["Galaxy A05s", "samsung/galaxy-a05s"],
    ["SM-A057F", "samsung/galaxy-a05s"],
    ["Redmi Note 13 Pro 5G", "redmi/redmi-note-13-pro-5g"],
    ["Redmi Note 13 Pro+", null], // model absent: must not claim non-plus as exact
  ];
  let fail = 0;
  for (const [q, want] of cases) {
    const hits = searchModels(q);
    const top = hits[0] ? hits[0].e.brand.id + "/" + hits[0].e.model.id : "(none)";
    const ok = want ? top === want : !(hits[0] && hits[0].rank <= 1);
    console.log((ok ? "PASS" : "FAIL") + "  " + q + " -> " + top + " (" + hits.length + " hits)");
    if (!ok) fail++;
  }
  // Typo fallback must not change generation digits.
  const typo = searchModels("Note 13 Pro Plus");
  const bad = typo.filter(h => /Note 1[12] Pro/.test(h.e.model.name));
  console.log((bad.length ? "FAIL" : "PASS") + "  Note 13 Pro Plus typo guard -> " +
    typo.slice(0, 3).map(h => h.e.model.name).join(", "));
  if (bad.length) fail++;
  process.exit(fail ? 1 : 0);
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
