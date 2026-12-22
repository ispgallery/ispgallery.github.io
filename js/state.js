/* Shared mutable gallery state. Objects are mutated in place; fields that
   the original shell reassigned (CATALOG, CHIPS, ALL_MODELS, …) live here
   so every module sees the same values. Storage keys stay ispg.*. */

export const state = {
  CATALOG: [],
  PHOTOS: {},
  VARIANTS: {},
  ROUTES: {},
  CODES: {},
  VSPLIT: {},
  VDETAIL: {},
  BRAND_FILES: {},
  FAILED_BRANDS: {},
  brandLoading: {},
  DUPES: new Set(),
  LITE: {},
  PLITE: {},
  TOTAL_MODELS: 0,
  /* data/chips.json from scripts/build_chips.py. Null until it loads. */
  CHIPS: null,
  COUNT_BY: null,
  COUNT_TOTAL: 0,
  ALL_MODELS: [],
  listFilter: "all",
  chipFilter: "",
  modelFilters: {},
  stage: { items: [], index: 0 },
  saveRun: null,
  NEW: {},
  NEW_LIST: [],
  NEW_READY: false,
  NEW_MAX: 1500,
  NEW_SHOW: 8,
  routeNotice: "",
  lastModelKey: "",
  booted: false,
  waitForChips: false,
  searchState: 0,
  searchWaiters: [],
  wakeSentinel: null,
  wakeWanted: false,
  installEvt: null
};

try {
  var sf = sessionStorage.getItem("ispg.filter");
  if (["all", "photos", "tool"].indexOf(sf) !== -1) state.listFilter = sf;
} catch (e) {}
try { state.chipFilter = sessionStorage.getItem("ispg.chip") || ""; } catch (e) {}
