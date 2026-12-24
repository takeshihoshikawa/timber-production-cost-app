// 状態は保存データ（saved）と、画面だけの状態（開いている欄・前→後の値など）に分ける。

import { addWorker, applyCrewType, calcVersion, chooseMachine, orderWorkers, removeWorker, toggleWorker, treeVolume } from "../src/model/index.js";
import { annualPanel, changedConditions, compareHead, comparisonTable, costBreakdown, memo, planPicker, profitChain } from "./answers.js";
import { compute, snapshot } from "./compute.js";
import { detailWindow, figuresView, resultHead, viewTabs } from "./figures.js";
import { businessInput, districtInput } from "./inputs.js";
import { plansOverlay, sourcesPage } from "./sources.js";
import {
  blankSaved, clearShown, duplicatePlan, editableDistrict, editablePlan, exportFile, findPlan, full, importFile, isExampleDistrict,
  isExamplePlan, load, loadsOld, newPlanFromType, removePlan, save, shownPlans,
} from "./store.js";
import { esc, setOtherName, t } from "./text.js";

const app = document.querySelector("#app");
// 説明を出すか（上部の「説明」。既定は出す）。画面だけの好みなので、保存データ・設定ファイルには入れない。
// 保存できないブラウザでも、切り替えはその場では効く
// 保存先を書き換える前に調べる
const upgraded = loadsOld();
const state = {
  // 左の欄は区分で切り替えるので、中の欄は初めから開いておく
  upgraded, saved: load(), open: { conditions: true, crew: true, sales: true, "d-fell": true }, costView: "stage", openCost: null, before: null, pending: null,
  view: "figures", bizView: "input", left: "district", detail: null, refs: {}, query: "", route: "district", section: null, back: "district", saveOk: true, importMessage: null, menuOpen: false,
  // ファイルに保存・開くの選び方は画面だけの状態で、保存データに入れない
  exportBusiness: true, importBusiness: false,
  treeVolume: (s, tree) => treeVolume(s, tree),
};

// 狭い画面では答えの欄を畳む（answers.js の fold）
const narrowQuery = globalThis.matchMedia?.("(max-width: 919.98px)");
state.narrow = narrowQuery?.matches ?? false;
narrowQuery?.addEventListener?.("change", (e) => { state.narrow = e.matches; render(); });

const setPath = (object, path, value) => {
  const keys = path.split(".");
  let o = object;
  keys.slice(0, -1).forEach((k, i) => {
    if (o[k] === undefined || o[k] === null) o[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    o = o[k];
  });
  if (value === null) delete o[keys.at(-1)];
  else o[keys.at(-1)] = value;
};

const readValue = (el) => {
  if (el.dataset.type === "bool") return el.checked;
  if (el.dataset.type === "text" || el.tagName === "SELECT" || el.type === "text") return el.value;
  if (el.value.trim() === "") return null;
  const n = Number(el.value);
  if (!Number.isFinite(n)) return null;
  // 計算は円で受け取るので、千円で入れる欄も円に直して保存する（data-scale）
  return el.dataset.scale ? Math.round(n * Number(el.dataset.scale)) : n;
};

const curPlan = () => editablePlan(state.saved, state.saved.selection.planId);

function applyInput(el) {
  const [scope, path] = el.dataset.path.split(/:(.*)/s);
  const value = readValue(el);
  if (scope === "d" && path === "hinokiShare") setPath(editableDistrict(state.saved), "sugiShare", typeof value === "number" ? Math.round((100 - value) * 1e6) / 1e6 : value);
  else if (scope === "d") {
    const district = editableDistrict(state.saved);
    setPath(district, path, value);
    // 林齢を入れ直したら、前の保存データの齢級は使わない
    if (path === "subsidy.standAge") delete district.subsidy.age;
  }
  else if (scope === "b") {
    setPath(state.saved.business, path, value);
    // 樹種比率はヒノキと3つ目を入れ、スギは残り。前の保存データのスギの値は消す
    if (path.startsWith("mix.")) delete state.saved.business.mix?.sugi;
  } else if (scope === "p") {
    const plan = curPlan();
    if (path === "crewTypeId") applyCrewType(plan, value);
    else setPath(plan, path, value ?? "");
  } else if (scope === "m") chooseMachine(curPlan(), path, value);
  else if (scope === "k") setPath(state.saved.adjustments.k, path, value);
}

function commit() {
  state.saveOk = save(state.saved);
  render();
}

const routes = ["district", "business", "system", "sources", "plans"];
function readHash() {
  const [route, section] = location.hash.replace(/^#/, "").split("/");
  if (!routes.includes(route)) return { route: "district", section: null };
  return { route, section: section ?? null };
}

const caretIcon = `<svg class="icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;
const gearIcon = `<svg class="icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`;

function header() {
  const r = state.route === "plans" ? state.back : state.route;
  const left = r === "business" ? "business" : "district";
  return `<header class="masthead"><div class="wrap masthead-inner">
    <div><h1>${t("app.title")} <small class="ver">ver. ${calcVersion}</small></h1></div>
    <nav class="switch" aria-label="${t("nav.inputs")}"><a href="#district" aria-current="${left === "district" && r !== "sources"}">${t("nav.district")}</a>
      <a href="#business" aria-current="${left === "business"}">${t("nav.business")}</a></nav>
    <div class="tools">
      <div class="menu-wrap">
        <button type="button" class="menu-btn" data-action="toggle-menu" aria-expanded="${state.menuOpen}" aria-controls="app-menu" aria-label="${t("nav.menu")}">${gearIcon}${caretIcon}</button>
        ${state.menuOpen ? `<div class="menu" id="app-menu">
          <label class="menu-item file-open">${t("nav.openFile")}<input type="file" accept=".json,application/json" data-action="import"></label>
          <button type="button" class="menu-item" data-action="export">${t("nav.saveFile")}</button>
          <small role="status" class="menu-status ${state.importMessage?.error || !state.saveOk ? "err" : ""}">${state.importMessage ? esc(state.importMessage.text) : state.saveOk ? t("app.saved") : t("app.saveFailed")}</small>
          <button type="button" class="menu-item" data-action="clear-all">${t("nav.clearAll")}</button>
          <a href="#plans" class="menu-item" aria-current="${state.route === "plans"}">${t("nav.plans")}</a>
          <a href="#sources" class="menu-item" aria-current="${r === "sources"}">${t("nav.sources")}</a>
        </div>` : ""}
      </div>
    </div>
  </div></header>`;
}

// 経営体の画面は、結果を見ながら入力するものではないので、入力と年間の結果を分けて幅いっぱいに出す
function businessPage() {
  const tabs = ["input", "result"].map((id) => `<button type="button" data-action="biz-view" data-view="${id}" aria-pressed="${state.bizView === id}">${t(`biz.${id}`)}</button>`).join("");
  // 計算できないときは、理由を比較表で出す
  const result = state.bizView === "result";
  const failed = !state.cur?.result || (result && state.base && !state.base.result);
  const errors = failed ? comparisonTable(state) : "";
  const body = result ? annualPanel(state) : `<div class="business-inputs">${businessInput(state)}</div>`;
  return `<main class="wrap business"><div class="biz-bar"><div class="tabs" role="group">${tabs}</div>${result ? "" : planPicker(state)}</div>${result ? compareHead(state, { plansOnly: true }) : ""}${errors}${body}</main>`;
}

function answersColumn() {
  const body = state.view === "tables" ? [comparisonTable(state), profitChain(state), costBreakdown(state), changedConditions(state), memo(state)]
    // 計算できないときは、比較表に理由が出る
    : !state.cur?.result || (state.base && !state.base.result) ? [comparisonTable(state)]
      : [figuresView(state)];
  return [compareHead(state), resultHead(state), viewTabs(state), ...body].join("");
}

function focusKey(el) {
  if (!el || el === document.body) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  for (const a of ["data-path", "data-action"]) {
    if (el.hasAttribute(a)) {
      const extra = ["data-row", "data-worker", "data-id", "data-view", "data-type", "data-kind"].filter((x) => el.hasAttribute(x)).map((x) => `[${x}="${CSS.escape(el.getAttribute(x))}"]`).join("");
      return `[${a}="${CSS.escape(el.getAttribute(a))}"]${extra}`;
    }
  }
  return null;
}

function render() {
  setOtherName(state.saved.business?.otherName);
  const key = focusKey(document.activeElement);
  const scrollY = window.scrollY;
  // 幅の広い画面では左右の欄が別々にスクロールするので、描き直しの前後で欄ごとの位置も保つ
  const colScroll = [...app.querySelectorAll(".layout > .col")].map((c) => c.scrollTop);
  const { planId, baseId } = state.saved.selection;
  if (!findPlan(state.saved, planId)) state.saved.selection.planId = "example-mechanical";
  if (baseId && (!findPlan(state.saved, baseId) || baseId === state.saved.selection.planId)) state.saved.selection.baseId = null;
  state.cur = compute(state.saved, state.saved.selection.planId);
  state.base = compute(state.saved, state.saved.selection.baseId);
  const route = state.route === "plans" ? state.back : state.route;
  let main;
  if (route === "sources") main = `<main class="wrap single">${sourcesPage(state)}</main>`;
  else if (route === "business") main = businessPage();
  else {
    const left = districtInput(state);
    main = `<main class="wrap layout"><div class="col order-input" aria-label="${t("layout.input")}">${left}</div>
      <div class="col answers" aria-label="${t("layout.answers")}" aria-live="polite">${answersColumn()}</div></main>`;
  }
  app.innerHTML = header() + (state.upgraded ? `<div class="wrap"><div class="banner">${t("upgraded.notice")} <button type="button" data-action="close-upgraded">${t("upgraded.close")}</button></div></div>` : "") + main + (route === "district" ? detailWindow(state) : "") + (state.route === "plans" ? plansOverlay(state) : "");
  app.querySelectorAll(".layout > .col").forEach((c, i) => { c.scrollTop = colScroll[i] ?? 0; });
  if (state.route === "sources" && state.query) filterSources(state.query);
  const target = key && app.querySelector(key);
  if (target) { target.focus({ preventScroll: true }); window.scrollTo(0, scrollY); }
}

function go() {
  let { route, section } = readHash();
  const toDetail = route === "system";
  // 作業システムの詳細は、団地の画面の左の区分の1つ
  if (route === "system") {
    if (section) state.open[section] = true;
    state.left = "detail";
    route = "district";
    history.replaceState(null, "", "#district");
  }
  if (route !== "plans") state.back = route;
  state.route = route;
  state.section = section;
  if (route === "business" && section) state.bizView = "input";
  if (route === "district" && section && !toDetail) {
    state.open[section] = true;
    state.left = section === "crew" ? "crew" : section === "conditions" ? "district" : "sales";
  }
  if (route === "sources" && section && section !== "business") state.open.allSources = true;
  render();
  const anchor = section && (app.querySelector(`[data-open="${section}"]`) ?? document.getElementById(`${route}-${section}`) ?? document.getElementById(`sources-${section}`));
  if (anchor) { anchor.scrollIntoView({ block: "start" }); anchor.classList.add("flash"); }
  else if (route !== "plans") { window.scrollTo(0, 0); app.querySelectorAll(".layout > .col").forEach((c) => { c.scrollTop = 0; }); }
  if (route === "plans") app.querySelector(".overlay button, .overlay input")?.focus();
}

function filterSources(query) {
  const q = query.trim().toLowerCase();
  for (const el of app.querySelectorAll("[data-search]")) el.hidden = Boolean(q) && !el.dataset.search.toLowerCase().includes(q);
}

app.addEventListener("focusin", (e) => {
  if (e.target.closest(".order-input") && (e.target.dataset.path || e.target.dataset.action)) state.pending = snapshot(state.saved);
});

// 班の表を操作したあと、表の外を操作したら作業者を工程順に並べ直す。
// 印を付けているあいだは列を動かさない。focusin や pointerdown で描き直すとクリックが失われるので、change・click・hashchange で行う。
const inCrew = (el) => Boolean(el?.closest?.('[data-open="crew"]'));
function settleCrew(el) {
  if (!state.crewDirty || inCrew(el)) return;
  state.crewDirty = false;
  const plan = findPlan(state.saved, state.saved.selection.planId);
  if (plan && orderWorkers(plan)) { state.saveOk = save(state.saved); render(); }
}

app.addEventListener("change", (e) => {
  const el = e.target;
  const action = el.dataset.action;
  settleCrew(el);
  // 開いた結果の知らせは、次に何かを変えるまで上部に出す
  if (action !== "import") state.importMessage = null;
  if (action === "opt-export-business") { state.exportBusiness = el.checked; return undefined; }
  if (action === "opt-import-business") { state.importBusiness = el.checked; return undefined; }
  if (el.dataset.path) {
    const before = state.pending ?? snapshot(state.saved);
    applyInput(el);
    state.before = before;
    state.pending = snapshot(state.saved);
    return commit();
  }
  if (action === "owned-mode") {
    // 手持ちを入れるに切り替えたら、その時点のこのシナリオの班を初期値にする（答えは変わらない）。シナリオの班に合わせるなら消す。
    state.before = state.pending ?? snapshot(state.saved);
    const owned = state.cur?.result?.district?.owned;
    if (el.checked) {
      state.saved.business.owned = owned ? { workers: owned.workers, machines: { ...owned.machines } } : { workers: 1, machines: {} };
    } else delete state.saved.business.owned;
    state.pending = snapshot(state.saved);
    return commit();
  }
  if (action === "toggle-worker") {
    state.crewDirty = true;
    state.before = state.pending ?? snapshot(state.saved);
    toggleWorker(curPlan(), el.dataset.row, el.dataset.worker);
    state.pending = snapshot(state.saved);
    return commit();
  }
  if (action === "select-plan" || action === "select-base") {
    const sel = state.saved.selection;
    // 経営体の画面では B を選んでいるシナリオも選べる。そのときは A と B を入れ替える
    if (action === "select-plan" && el.value === sel.baseId) sel.baseId = sel.planId;
    sel[action === "select-plan" ? "planId" : "baseId"] = el.value || null;
    state.before = null;
    return commit();
  }
  if (action === "rename-plan") {
    const item = state.saved.plans.find((x) => x.id === el.dataset.id);
    if (item && el.value.trim()) item.name = el.value.trim();
    return commit();
  }
  if (action === "all-sources") { state.open.allSources = el.checked; return render(); }
  if (action === "import") {
    const file = el.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      let parsed;
      try { parsed = JSON.parse(text); } catch { state.importMessage = { error: true, text: t("error.notSavedData") }; return render(); }
      const useBusiness = state.importBusiness;
      const { errors, calcVersionDiffers } = importFile(state.saved, parsed, { useBusiness });
      state.importMessage = errors.length
        ? { error: true, text: errors.map((x) => t(`error.${x.id}`, x.values ?? {})).join(" ") }
        : { error: false, text: `${t("import.done")}${calcVersionDiffers ? t("import.calcVersionDiffers") : ""}` };
      commit();
    });
  }
});

app.addEventListener("input", (e) => {
  if (e.target.dataset.action === "search-sources") { state.query = e.target.value; filterSources(state.query); }
});

app.addEventListener("toggle", (e) => {
  const el = e.target;
  if (el.dataset?.open) state.open[el.dataset.open] = el.open;
  else if (el.id?.startsWith("cost-")) state.openCost = el.open ? el.id.slice(5) : state.openCost === el.id.slice(5) ? null : state.openCost;
}, true);

// 閉じたら、内訳を開いた行へフォーカスを戻す
function closeDetail() {
  const { kind, id } = state.detail ?? {};
  state.detail = null;
  render();
  app.querySelector(`[data-action="detail"][data-kind="${kind}"][data-id="${id}"]`)?.focus({ preventScroll: true });
}

app.addEventListener("click", (e) => {
  if (e.target.closest('a[href="#changes"]')) {
    e.preventDefault();
    state.view = "tables";
    state.open.changes = true;
    render();
    app.querySelector(".order-changes")?.scrollIntoView({ block: "center" });
    return;
  }
  const link = e.target.closest('a[href^="#cost-"], a[href^="#ref-"]');
  if (link) {
    e.preventDefault();
    const id = link.getAttribute("href").slice(1);
    if (id.startsWith("cost-")) { state.openCost = id.slice(5); state.open.cost = true; state.view = "tables"; render(); }
    const el = document.getElementById(id);
    el?.scrollIntoView({ block: "center" });
    el?.classList.add("flash");
    return;
  }
  // 歯車のメニューは、メニューの外を押すと閉じる。中のリンク（設定・値と出典）は移った先で閉じる
  if (state.menuOpen && !e.target.closest(".menu-wrap")) { state.menuOpen = false; render(); }
  const menuLink = e.target.closest(".menu a");
  if (menuLink) {
    state.menuOpen = false;
    if (menuLink.getAttribute("href") === location.hash) render();
    return;
  }
  if (e.target.classList.contains("detail-overlay")) return closeDetail();
  const el = e.target.closest("button[data-action]");
  settleCrew(e.target);
  if (!el) return;
  const s = state.saved;
  const id = el.dataset.id;
  switch (el.dataset.action) {
    case "duplicate": {
      const old = s.selection.planId;
      const copy = duplicatePlan(s, old);
      s.selection = { baseId: old, planId: copy.id }; // 今のシナリオがシナリオBになる
      state.before = null;
      return commit();
    }
    case "swap": {
      s.selection = { planId: s.selection.baseId, baseId: s.selection.planId };
      state.before = null;
      return commit();
    }
    case "biz-view": state.bizView = el.dataset.view; window.scrollTo(0, 0); return render();
    case "view": state.view = el.dataset.view; return render();
    case "left": state.left = el.dataset.view; return render();
    case "detail": {
      state.detail = { kind: el.dataset.kind, id: el.dataset.id };
      render();
      return app.querySelector('[data-action="close-detail"]')?.focus();
    }
    case "detail-pick": state.detail = { kind: el.dataset.kind, id: el.dataset.id }; return render();
    case "close-detail": return closeDetail();
    case "close-upgraded": state.upgraded = false; return render();
    case "add-worker": addWorker(curPlan()); state.crewDirty = true; return commit();
    case "remove-worker": {
      const plan = curPlan();
      state.before = snapshot(s);
      removeWorker(plan, el.dataset.worker);
      state.crewDirty = true;
      state.pending = snapshot(s);
      return commit();
    }
    case "cost-view": state.costView = el.dataset.view; return render();
    case "toggle-menu": state.menuOpen = !state.menuOpen; return render();
    case "open-plan": s.selection.planId = id; if (s.selection.baseId === id) s.selection.baseId = null; state.before = null; location.hash = state.back; return commit();
    case "duplicate-plan": duplicatePlan(s, id); return commit();
    case "remove-plan": {
      const plan = s.plans.find((p) => p.id === id);
      if (plan && confirm(t("confirm.removePlan", { name: plan.name }))) removePlan(s, id);
      return commit();
    }
    case "clear-shown":
    case "clear-all": {
      const all = el.dataset.action === "clear-all";
      const names = shownPlans(s).map((p) => t("confirm.planName", { name: p.name })).join("");
      state.menuOpen = false;
      // 例を見ているだけなら消すものがないので、確かめずに最初の選び方へ戻す
      if ((all || names) && !confirm(all ? t("confirm.clearAll") : t("confirm.clearShown", { names }))) return render();
      if (all) state.saved = blankSaved();
      else clearShown(s);
      Object.assign(state, { before: null, pending: null, openCost: null, importMessage: null, crewDirty: false });
      return commit();
    }
    case "new-plan": {
      const districtId = findPlan(s, s.selection.planId)?.districtId ?? "example";
      const plan = newPlanFromType(s, el.dataset.type, districtId);
      s.selection.planId = plan.id;
      location.hash = state.back;
      return commit();
    }
    case "export": {
      const withBusiness = state.exportBusiness;
      const blob = new Blob([JSON.stringify(exportFile(s, { business: withBusiness }), null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "timber-production-cost.json";
      a.click();
      URL.revokeObjectURL(a.href);
      state.menuOpen = false;
      return render();
    }
    default: return undefined;
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.menuOpen) { state.menuOpen = false; render(); app.querySelector(".menu-btn")?.focus(); return; }
  if (e.key === "Escape" && state.route === "plans") location.hash = state.back;
  else if (e.key === "Escape" && state.detail) closeDetail();
});

window.addEventListener("hashchange", () => { settleCrew(null); state.menuOpen = false; go(); });
fetch("refs.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((refs) => { state.refs = refs; if (state.route === "sources") render(); });
go();

// 確かめ用（ブラウザの開発者ツールから）
globalThis.timberApp = { state, full: () => full(state.saved), isExamplePlan, isExampleDistrict, esc };
