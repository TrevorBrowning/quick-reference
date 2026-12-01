export const S = {
  emp: "",
  tab: "today",
  pogs: [],
  loaded: false,
  pending: false,
  offline: typeof navigator !== "undefined" ? !navigator.onLine : false,
  mpp: [],
  inv: [],
  pog: { q: "", sel: new Set(), selecting: false },
  ref: { mpp: { q: "", filter: "all" }, inv: { q: "", filter: "all" } },
  map: { status: "idle", data: null, extras: [], marks: [], base: 0, byNum: new Map(), err: "" },
  detailId: null,
  unsub: null,
};

export const hooks = {
  render() {},
  go() {},
  lock() {},
  placeOnMap() {},
  idle() {},
};
