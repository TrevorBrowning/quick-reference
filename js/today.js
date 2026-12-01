import { h, todayStr, fmtDate, ago, plural, buzz, stop } from "./util.js";
import { icon } from "./icons.js";
import { S, hooks } from "./state.js";
import { settings, saveSettings } from "./store.js";
import { patchPog } from "./data.js";
import { setCount } from "./ui.js";
import { stateOf, STATES, LABEL, NEEDS, numOf, computeStats, weekBuckets, streakOf, histText, statusText, isUpcoming, daysUntil } from "./pogcore.js";
import { openPog } from "./detail.js";
import { openHealth, healthIssues } from "./health.js";
import { openPlanBuilder } from "./pogs.js";
import { setPogQuery } from "./pogs.js";

const CHART = { rev: "var(--s-rev)", red: "var(--s-red)", never: "var(--s-never)", yellow: "var(--s-yellow)", green: "var(--s-green)", snoozed: "var(--s-snoozed)" };
const AGE_LABELS = ["0-30d", "31-60d", "61-90d", "91-180d", "181-365d", "1y+", "Never"];

const card = (title, ...kids) => h("section", { class: "panel" }, h("h3", null, title), ...kids);

function setGoal(v) {
  settings.goal = Math.min(200, Math.max(1, v));
  saveSettings();
  hooks.render();
}

function goalCard() {
  const buckets = weekBuckets(S.pogs, 12);
  const done = buckets[buckets.length - 1].ids.size;
  const streak = streakOf(buckets, settings.goal);
  const max = Math.max(settings.goal, ...buckets.slice(-8).map((b) => b.ids.size), 1);
  const pct = Math.min(100, Math.round((done / settings.goal) * 100));
  const chart = h("div", { class: "weekchart", role: "img", "aria-label": "POGs updated in each of the last 8 weeks" }, buckets.slice(-8).map((b, i, a) => h("div", { class: "wk" + (i === a.length - 1 ? " now" : "") + (b.ids.size >= settings.goal ? " hit" : "") }, h("i", { style: { height: Math.max(3, (b.ids.size / max) * 100) + "%" }, title: `${b.ids.size} week of ${fmtDate(b.start, false)}` }), h("small", null, b.ids.size))));
  return card(
    "Weekly goal",
    h("div", { class: "goal-main" }, h("div", null, h("b", { class: "bignum" }, done), h("span", { class: "muted" }, ` of ${settings.goal} POGs this week`)), h("div", { class: "steps" }, h("button", { class: "icon-btn", type: "button", "aria-label": "Lower weekly goal", onclick: () => setGoal(settings.goal - 1) }, icon("minus", 16)), h("button", { class: "icon-btn", type: "button", "aria-label": "Raise weekly goal", onclick: () => setGoal(settings.goal + 1) }, icon("plus", 16)))),
    h("div", { class: "bar" }, h("i", { style: { width: pct + "%" } })),
    h("p", { class: "muted small" }, done >= settings.goal ? "Goal reached." : `${settings.goal - done} to go.`, streak ? ` ${plural(streak, "week")} in a row at this goal.` : ""),
    chart,
  );
}

function statusCard(st) {
  const total = st.total || 1;
  const bar = h("div", { class: "stackbar", role: "img", "aria-label": "POG status breakdown" }, STATES.filter((k) => st.c[k]).map((k) => h("i", { style: { width: (st.c[k] / total) * 100 + "%", background: CHART[k] }, title: `${LABEL[k]} ${st.c[k]}` })));
  const legend = h("div", { class: "legend" }, STATES.map((k) => h("button", { class: "lg", type: "button", onclick: () => { setPogQuery("", k); hooks.go("pogs"); } }, h("span", { class: "dot", style: { background: CHART[k] } }), LABEL[k], h("b", null, st.c[k]))));
  return card("Status", h("div", { class: "compliance" }, h("b", { class: "bignum" }, st.compliance + "%"), h("span", { class: "muted" }, ` current of ${st.active} active POGs`)), bar, legend);
}

function tiles(st) {
  const t = (label, value, sub) => h("div", { class: "tile" }, h("small", null, label), h("b", null, value), sub ? h("small", { class: "muted" }, sub) : null);
  return h(
    "div",
    { class: "tiles" },
    t("Linear feet needing work", `${st.ft} ft`, `of ${st.ftAll} ft total`),
    t("Oldest update", st.oldest ? `${st.oldest.days}d` : "None", st.oldest ? `POG ${numOf(st.oldest.p)}` : "No dated POGs yet"),
    t("Average age", st.avg === null ? "None" : `${st.avg}d`, "since last update"),
    t("Never updated", String(st.c.never), "no update on record"),
  );
}

function rowFor(p, extra) {
  const done = p.lastUpdated === todayStr();
  return h("li", { class: "li-row", onclick: () => openPog(p.id) }, h("span", { class: "num" }, numOf(p)), h("span", { class: "li-text" }, h("b", null, p.pogName), h("small", null, extra || statusText(p))), done ? null : h("button", { class: "btn small", type: "button", onclick: stop(() => { buzz(); patchPog(p, { lastUpdated: todayStr() }, { action: "done", msg: `POG ${numOf(p)} updated today` }); }) }, "Update"));
}

function attentionCard() {
  const rank = { rev: 0, never: 1, red: 2 };
  const list = S.pogs.filter((p) => NEEDS.has(stateOf(p))).sort((a, b) => rank[stateOf(a)] - rank[stateOf(b)] || (a.lastUpdated || "").localeCompare(b.lastUpdated || ""));
  return card(
    "Needs attention",
    list.length ? h("ul", { class: "li" }, list.slice(0, 6).map((p) => rowFor(p))) : h("p", { class: "muted" }, "Nothing is overdue, revised or waiting for a first update."),
    list.length > 6 ? h("button", { class: "btn small", type: "button", onclick: () => { setPogQuery("", "needs"); hooks.go("pogs"); } }, `See all ${list.length}`) : null,
  );
}

function upcomingCard() {
  const list = S.pogs.filter(isUpcoming).sort((a, b) => a.revisionDate.localeCompare(b.revisionDate));
  return card(
    "Upcoming revisions",
    list.length ? h("ul", { class: "li" }, list.slice(0, 6).map((p) => rowFor(p, `Revision ${fmtDate(p.revisionDate, false)}, in ${plural(daysUntil(p.revisionDate), "day")}`))) : h("p", { class: "muted" }, "No revisions land in the next 30 days."),
  );
}

function planCard() {
  const items = settings.plan.map((id) => S.pogs.find((p) => p.id === id)).filter(Boolean);
  const left = items.filter((p) => p.lastUpdated !== todayStr());
  return card(
    "Week plan",
    items.length ? h("p", null, h("b", { class: "bignum" }, left.length), h("span", { class: "muted" }, ` of ${items.length} left in your plan`)) : h("p", { class: "muted" }, "Build a plan to line up this week's POGs in walking order."),
    h("div", { class: "row wrap start" }, items.length ? h("button", { class: "btn primary small", type: "button", onclick: () => { setPogQuery("", "plan"); hooks.go("pogs"); } }, "Open plan") : null, h("button", { class: "btn small", type: "button", onclick: openPlanBuilder }, items.length ? "Rebuild" : "Build plan")),
  );
}

function ageCard(st) {
  const max = Math.max(...st.ages, 1);
  return card("Age of last update", h("div", { class: "agebars" }, st.ages.map((n, i) => h("div", { class: "ab" }, h("span", { class: "abl" }, AGE_LABELS[i]), h("div", { class: "abt" }, h("i", { style: { width: (n / max) * 100 + "%", background: i === 6 ? "var(--s-never)" : i < 1 ? "var(--s-green)" : i < 2 ? "var(--s-yellow)" : "var(--s-red)" } })), h("b", null, n)))));
}

function pinnedCard() {
  const list = S.pogs.filter((p) => p.pinned).sort((a, b) => numOf(a).localeCompare(numOf(b), undefined, { numeric: true }));
  if (!list.length) return null;
  return card("Pinned", h("ul", { class: "li" }, list.slice(0, 8).map((p) => rowFor(p))));
}

function activityCard() {
  const feed = [];
  S.pogs.forEach((p) => (p.history || []).forEach((e) => feed.push({ e, p })));
  feed.sort((a, b) => b.e.t - a.e.t);
  return card(
    "Recent activity",
    feed.length
      ? h("ul", { class: "li" }, feed.slice(0, 10).map(({ e, p }) => h("li", { class: "li-row", onclick: () => openPog(p.id) }, h("span", { class: "num" }, numOf(p)), h("span", { class: "li-text" }, h("b", null, histText(e)), h("small", null, `#${e.by} · ${ago(e.t)}`)))))
      : h("p", { class: "muted" }, "Updates, clears and snoozes from anyone show up here."),
  );
}

function healthCard() {
  const issues = healthIssues().filter((c) => !c.skip && !c.info && c.items.length);
  return card("Data health", h("p", { class: issues.length ? "" : "muted" }, issues.length ? `${plural(issues.length, "check")} to look at.` : "No problems found."), h("button", { class: "btn small", type: "button", onclick: openHealth }, icon("health", 14), "Run check"));
}

export function renderToday(view) {
  const st = computeStats(S.pogs);
  setCount(`${st.total} POGs`);
  const cols = h("div", { class: "dash" });
  if (!S.loaded) {
    view.replaceChildren(h("div", { class: "empty" }, h("b", null, "Loading"), h("p", null, "Connecting to the shared POG list.")));
    return;
  }
  cols.append(goalCard(), statusCard(st), tiles(st), attentionCard(), planCard(), upcomingCard(), ageCard(st), pinnedCard(), activityCard(), healthCard());
  view.replaceChildren(cols);
}
