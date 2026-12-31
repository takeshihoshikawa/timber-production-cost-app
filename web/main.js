// 画面の状態と操作。状態は保存データ（saved）と、画面だけの状態（開いている欄・変更前の値など）に分ける。

import { addWorker, chooseMachine, orderWorkers, removeWorker, setSystem, toggleWorker, treeVolume } from "../src/model/index.js";
import { annualPanel, changedConditions, comparisonTable, costBreakdown } from "./answers.js";
import { compute, computeRefs, refsWith, snapshot } from "./compute.js";
import { conditionBanner, figuresView, resultHead, viewTabs } from "./figures.js";
import { businessInput, crewInput, districtInput, systemInput } from "./inputs.js";
import { backLink, collection, navigation, noScenario, notices, resultBand, shownHead, singleHead, templatePrefix } from "./lists.js";
import {
  align, chooseRef, create, createScenario, duplicate, edit, editMethod, find, kinds, makeScenario, refKey, remove, rename, show, shown, split, usersOf,
} from "./objects.js";
import { sourcesPage } from "./sources.js";
import { blankSaved, exportFile, importFile, includedIn, load, loadsOld, loadsRoadDropped, save } from "./store.js";
import { commas, crewTypeName, dots, esc, setOtherName, t } from "./text.js";
import { appVersion } from "./version.js";

const app = document.querySelector("#app");
const historyLimit = 100;
// 保存先を書き換える前に調べる
const upgraded = loadsOld();
const droppedRoad = loadsRoadDropped();
const state = {
  // 左の欄は種類で切り替えるので、中の欄は初めから開いておく
  upgraded, saved: load(), open: { conditions: true, crew: true, sales: true, detail: true }, costView: "stage", before: null,
  // kind：左で選んだ種類。page：狭い画面で出す所（list 一覧、open 中身、result 結果）。right：経営体を選んだときの右の欄（year は1年間、site はこの施業）。
  kind: "scenario", page: "list", right: "site", view: "figures", detail: null, removing: null, openMachine: null,
  newOpen: false, // 新規のメニュー
  // 左で中身を開くもの。右に出すシナリオ（saved.selection）とは別に持つ。opened は種類ごとに最後に開いたものの id。
  opened: { scenario: null, district: null, crew: null, business: null }, isOpen: { scenario: false, district: false, crew: false, business: false },
  // notice：2つ以上のシナリオが変わったという知らせ。toast：そのほかの知らせ。
  undo: [], redo: [], notice: null, toast: droppedRoad ? { text: t("import.roadDropped") } : null,
  refs: {}, query: "", route: "scenario", back: "#scenario", saveOk: true, menuOpen: false, scroll: {}, pageScroll: {},
  treeVolume: (s, tree) => treeVolume(s, tree),
};

// 狭い画面では、一覧・中身・結果を1つずつ出し、答えの欄を畳む（answers.js の fold）
const narrowQuery = globalThis.matchMedia?.("(max-width: 919.98px)");
state.narrow = narrowQuery?.matches ?? false;
narrowQuery?.addEventListener?.("change", () => render());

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
  // 計算は円で受け取るので、千円や万円で入れる欄も円に直して保存する（data-scale）
  return el.dataset.scale ? Math.round(n * Number(el.dataset.scale)) : n;
};

const labelOf = (el) => el.getAttribute("aria-label") || el.closest("label")?.textContent.trim() || "";

// ---- 保存データの変更と、元に戻す ----

function commit() {
  const ok = save(state.saved);
  if (!ok && state.saveOk) state.toast = { text: t("app.saveFailed"), error: true };
  state.saveOk = ok;
  render();
}

// 開いているものがなくなったら、前に開いていたもの（entry）か、一覧だけに戻す
function tidy(entry = null) {
  for (const kind of ["scenario", ...kinds]) {
    if (state.opened[kind] === null || find(state.saved, kind, state.opened[kind])) continue;
    const before = entry?.opened[kind] ?? null;
    state.opened[kind] = before && find(state.saved, kind, before) ? before : null;
    if (state.opened[kind]) continue;
    state.isOpen[kind] = false;
    if (kind === state.kind && state.page === "open") { state.page = "list"; history.replaceState(null, "", `#${kind}`); }
  }
}

const entryOf = (label) => ({ label, saved: structuredClone(state.saved), notice: state.notice, opened: { ...state.opened } });

// 保存データを変える操作は、すべてここを通す。変える前の保存データと知らせを、元に戻すために取っておく。
function change(label, act) {
  const entry = entryOf(label);
  state.undo = [...state.undo, entry].slice(-historyLimit);
  state.redo = [];
  state.toast = null;
  act(entry.saved);
  tidy();
}

// 値の変更。変更前の値は、書き換える直前に取る。前に取った値を使い回すと、シナリオを切り替えたあとに別のシナリオの値が出る
function editValue(label, act) {
  state.before = snapshot(state.saved);
  change(label, (base) => noteUsers(act(), base));
  return commit();
}

// 左で開いているものの値を書き換える
const editOpened = (kind, act) => () => edit(state.saved, kind, state.opened[kind], act);
const editOpenedMethod = (act) => () => editMethod(state.saved, state.opened.scenario, act);

// 同じ対象を続けて変えるあいだは、知らせが出る直前の保存データ（base）を持ち続ける。別の対象に移ったら、前の知らせは終わる。
function noteUsers({ kind, id, users }, base) {
  const n = state.notice;
  if (n && n.kind === kind && n.id === id) state.notice = { ...n, users: [...new Set([...n.users, ...users])] };
  else state.notice = users.length > 1 ? { kind, id, users, base } : null;
}

// 値の変更ではない操作（複製・削除・選び替えなど）
function operate(label, act, toast = null) {
  change(label, () => act(state.saved));
  Object.assign(state, { notice: null, before: null, removing: null, toast });
  return commit();
}

// どれを表示するかを選ぶだけの操作は、元に戻す回数に入れない
function look(act) {
  act(state.saved);
  Object.assign(state, { notice: null, before: null, removing: null, toast: null });
  return commit();
}

function travel(from, to) {
  const entry = state[from].pop();
  if (!entry) return;
  state[to].push(entryOf(entry.label));
  Object.assign(state, { saved: entry.saved, notice: entry.notice, before: null, removing: null, crewDirty: false,
    toast: { text: t(`history.${from}Done`, { label: entry.label }) } });
  tidy(entry);
  commit();
}

function applyInput(el) {
  const [scope, path] = el.dataset.path.split(/:(.*)/s);
  const value = readValue(el);
  const label = labelOf(el);
  const acts = {
    d: editOpened("district", (d) => (path === "hinokiShare" ? setPath(d, "sugiShare", typeof value === "number" ? Math.round((100 - value) * 1e6) / 1e6 : value) : setPath(d, path, value))),
    w: editOpenedMethod((f) => setPath(f, path, value)),
    m: editOpened("crew", (c) => chooseMachine(c, path, value)),
    a: editOpened("business", (b) => setPath(b.adjustments, path, value)),
    b: editOpened("business", (b) => {
      setPath(b.values, path, value);
      // 樹種比率はヒノキと3つ目を入れ、スギは残り。前の保存データのスギの値は消す
      if (path.startsWith("mix.")) delete b.values.mix?.sugi;
    }),
  };
  return editValue(label, acts[scope]);
}

// ---- 行き先 ----

const routes = ["scenario", "district", "crew", "business", "sources"];
// 前の版の行き先。ブックマークから来たときに読み替える
const oldHashes = {
  system: "scenario/method", plans: "scenario", "district/crew": "crew/open", "district/detail": "scenario/method", "crew/detail": "scenario/method", "crew/method": "scenario/method",
  "business/owned": "business/machines",
};
function readHash() {
  const hash = location.hash.replace(/^#/, "");
  const [route, section] = (oldHashes[hash] ?? hash).split("/");
  return routes.includes(route) ? { route, section: section ?? null } : { route: "scenario", section: null };
}

const caretIcon = `<svg class="icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;
const gearIcon = `<svg class="icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`;

function header() {
  return `<header class="masthead"><div class="wrap masthead-inner">
    <div><h1>${t("app.title")} <small class="ver">ver. ${appVersion}</small></h1></div>
    <div class="tools">
      <div class="menu-wrap">
        <button type="button" class="menu-btn" data-action="toggle-menu" aria-expanded="${state.menuOpen}" aria-controls="app-menu" aria-label="${t("nav.menu")}">${gearIcon}${caretIcon}</button>
        ${state.menuOpen ? `<div class="menu" id="app-menu">
          <small class="menu-status ${state.saveOk ? "" : "err"}">${state.saveOk ? t("app.saved") : t("app.saveFailed")}</small>
          <button type="button" class="menu-item" data-action="export-all">${t("nav.exportAll")}</button>
          <button type="button" class="menu-item" data-action="clear-all">${t("nav.clearAll")}</button>
          <a href="#sources" class="menu-item" aria-current="${state.route === "sources"}">${t("nav.sources")}</a>
        </div>` : ""}
      </div>
    </div>
  </div></header>${navigation(state)}`;
}

// 左の欄が見る組み合わせ。開いているものを使う表示中のシナリオ（2つなら A）、なければ A の1つを開いているものに替えたもの。
// シナリオが無ければ、残りは初めの中身で計算する。
function leftState() {
  const { kind, saved } = state;
  const id = state.opened[kind];
  const cols = [state.cur, state.base].filter(Boolean);
  if (kind === "scenario") return { ...state, cur: cols.find((c) => c.refs.id === id) ?? computeRefs(saved, find(saved, kind, id)), base: null };
  const key = refKey[kind];
  const mine = cols.find((c) => c.refs[key] === id);
  const other = (mine && cols.find((c) => c.refs[key] !== id)) ?? null;
  return { ...state, cur: mine ?? computeRefs(saved, refsWith(saved, { [key]: id })), base: other, otherSide: other === state.cur ? "a" : "b" };
}

function inputColumn() {
  const { kind, narrow, page } = state;
  if (narrow && page === "result") return "";
  const list = narrow && page === "open" ? "" : collection(state);
  if (!state.isOpen[kind] || (narrow && page === "list")) return list;
  const left = leftState();
  state.left = left.cur;
  setOtherName(left.cur.saved.business.otherName?.trim() || t("species.other"));
  const inputs = { scenario: systemInput, district: districtInput, crew: crewInput, business: businessInput };
  return list + singleHead(left) + inputs[kind](left);
}

// 狭い画面で結果を出す所。シナリオは中身が短いので、続けて出す
const showsAnswers = () => !state.narrow || state.page === "result" || (state.kind === "scenario" && state.page === "open");

function answersColumn() {
  if (!state.cur) return `<section class="panel">${noScenario()}</section>`;
  // 計算できないときは、理由を比較表で出す
  const failed = !state.cur.result || (state.base && !state.base.result);
  const year = state.kind === "business" && state.right === "year";
  const range = state.kind !== "business" ? "" : `<div class="seg right-seg order-tabs" role="group" aria-label="${t("right.label")}">${["year", "site"].map((id) => `<button type="button" data-action="right" data-view="${id}" aria-pressed="${state.right === id}">${t(`right.${id}`)}</button>`).join("")}</div>`;
  if (year) return [shownHead(state), range, failed ? comparisonTable(state) : `<div class="result-head">${conditionBanner(state)}</div>${annualPanel(state)}`].join("");
  const body = state.view === "tables" ? [comparisonTable(state), costBreakdown(state), changedConditions(state)]
    : failed ? [comparisonTable(state)] : [figuresView(state)];
  return [shownHead(state), range, resultHead(state), viewTabs(state), ...body].join("");
}

// ---- 描画 ----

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

const columns = () => [...app.querySelectorAll(".layout > .col")];
// 答えの欄のスクロール位置。狭い画面では、ページ全体が1つの欄になる
const answersScroll = {
  get: () => (state.narrow ? window.scrollY : columns()[1]?.scrollTop ?? 0),
  set: (y) => { if (state.narrow) window.scrollTo(0, y); else if (columns()[1]) columns()[1].scrollTop = y; },
};

// マウスで押してから放すまでは描き直さない。値を打ってすぐほかのボタンや欄を押すと、値の確定（change）は押した瞬間に起きる。
// そこで描き直すと、押している途中のものが置き換わって、押したことにならない。
let pressed = null;
let waiting = false;
// 選択欄は、放した後も一覧が開いている。選び終わる（change）か、離れる（blur）まで待つ
const isChoosing = () => pressed?.nodeName === "SELECT";
function letGo() {
  pressed = null;
  if (waiting) render();
}
// 押し終わった操作を扱う前に、待たせていた変更の計算だけを済ませる
function settlePress() {
  pressed = null;
  if (waiting) calculateBoth();
}
function calculateBoth() {
  state.cur = compute(state.saved, "a");
  state.base = compute(state.saved, "b");
}
const showsOpen = globalThis.CSS?.supports?.("selector(:open)") ?? false;
document.addEventListener("mousedown", (e) => { pressed = e.button === 0 ? e.target : null; }, true);
document.addEventListener("click", () => { if (!isChoosing()) settlePress(); }, true);
document.addEventListener("change", (e) => { if (e.target === pressed) settlePress(); }, true);
// click は mouseup の直後に続くので、その後に描き直す
document.addEventListener("mouseup", () => { setTimeout(() => { if (!isChoosing()) letGo(); }); }, true);
document.addEventListener("blur", (e) => { if (isChoosing() && e.target === pressed) setTimeout(() => { if (isChoosing()) letGo(); }); }, true);
// 画面の外で放したときと、選ばずに一覧を閉じたときは、次に動いたときに気づく
document.addEventListener("mousemove", (e) => {
  if (pressed && e.buttons === 0 && (!isChoosing() || (showsOpen && !pressed.matches(":open")))) letGo();
}, true);

function render() {
  if (pressed) { waiting = true; return; }
  waiting = false;
  state.narrow = narrowQuery?.matches ?? false;
  const focused = document.activeElement;
  const key = focusKey(focused);
  const selection = focused?.matches?.('input[type="text"], input:not([type])') ? [focused.selectionStart, focused.selectionEnd] : null;
  const scrollY = window.scrollY;
  // 幅の広い画面では左右の欄が別々にスクロールするので、描き直しの前後で欄ごとの位置も保つ
  const colScroll = columns().map((c) => c.scrollTop);
  const listScroll = app.querySelector(".object-list")?.scrollTop ?? 0;
  calculateBoth();
  // 3つ目の樹種の名前は経営体ごとに付ける。左は開いているものを使う組み合わせの経営体、右は A と B で違えば両方を書く
  const names = [state.cur, state.base].filter(Boolean).map((c) => c.saved.business.otherName?.trim() || t("species.other"));
  setOtherName(names[0]);
  let main;
  let band = "";
  if (state.route === "sources") main = `<main class="wrap single">${sourcesPage({ ...state, cur: state.cur ?? computeRefs(state.saved, refsWith(state.saved)) })}</main>`;
  else {
    const left = inputColumn();
    setOtherName([...new Set(names)].join(t("list.slash")));
    const answers = showsAnswers();
    main = `${state.narrow ? `<div class="wrap">${backLink(state)}</div>` : ""}<main class="wrap layout"><div class="col order-input" aria-label="${t("layout.input")}">${left}</div>
      <div class="col answers" aria-label="${t("layout.answers")}">${answers ? answersColumn() : ""}</div></main>`;
    band = answers ? "" : resultBand(state);
  }
  app.innerHTML = header() + (state.upgraded ? `<div class="wrap"><div class="banner">${t("upgraded.notice")} <button type="button" data-action="close-upgraded">${t("upgraded.close")}</button></div></div>` : "") + main + notices(state) + band;
  columns().forEach((c, i) => { c.scrollTop = colScroll[i] ?? 0; });
  showRow(listScroll);
  if (state.route === "sources" && state.query) filterSources(state.query);
  const target = key && app.querySelector(key);
  if (target) {
    target.focus({ preventScroll: true });
    // 数の欄はカーソルの位置を読めないので、続けて打てば置き換わるように全部を選ぶ
    if (selection) target.setSelectionRange(...selection);
    else if (target.matches('input[type="number"]')) target.select();
  }
  window.scrollTo(0, scrollY);
}

// 一覧の中だけのスクロール。開いた行、削除を確かめている行、新しく表示中にしたシナリオの行が見えるようにする。
// それ以外の描き直しでは、人がスクロールした位置を動かさない。
let shownRow = null;
let shownMarks = [];
function showRow(scrollTop) {
  const list = app.querySelector(".object-list");
  if (!list) { shownRow = null; return; }
  list.scrollTop = scrollTop;
  const reveal = (row) => {
    const [box, r] = [list, row].map((x) => x.getBoundingClientRect());
    if (r.top < box.top) list.scrollTop -= box.top - r.top;
    else if (r.bottom > box.bottom) list.scrollTop += r.bottom - box.bottom;
  };
  const row = list.querySelector(".removing")?.closest("li") ?? list.querySelector('[aria-current="true"]');
  const key = row && `${state.kind}/${row.querySelector(".pick").dataset.id}/${Boolean(state.removing)}`;
  if (row && key !== shownRow) reveal(row);
  shownRow = key;
  if (state.kind !== "scenario") return;
  // 作業班などの画面で作ったシナリオは、次にシナリオの一覧を出したときに見せる
  const marks = shown(state.saved).map((s) => s.id);
  for (const id of marks.filter((x) => !shownMarks.includes(x))) reveal(list.querySelector(`.pick[data-id="${CSS.escape(id)}"]`).closest("li"));
  shownMarks = marks;
}

// リンクの先の欄を開き、その要素を返す
function openSection(route, section) {
  if (route === "business") {
    const machine = section.startsWith("machine-") ? section.slice(8) : null;
    if (machine) state.openMachine = machine;
    state.open[`b-${machine ? "machines" : section}`] = true; // 狭い画面では閉じているので、リンクの先は開く
  } else state.open[section === "method" ? "detail" : section] = true;
  if (route === "sources" && section !== "business") state.open.allSources = true;
}

// リンクから欄を指して来たときに開くもの：表示中のシナリオ（2つなら A）が使っているもの。シナリオが無ければ、一覧だけにする
const shownId = (kind) => { const [x] = shown(state.saved); return (kind === "scenario" ? x?.id : x?.[refKey[kind]]) ?? null; };

function goTo(hash) {
  if (location.hash === hash) go();
  else location.hash = hash;
}

function openObject(kind, id) {
  state.opened[kind] = id;
  state.isOpen[kind] = true;
  delete state.pageScroll[`${kind}/open`];
  if (kind === "scenario" && !shown(state.saved).some((x) => x.id === id)) look((saved) => show(saved, [id]));
  goTo(`#${kind}/open`);
}

function go() {
  const { route, section } = readHash();
  const from = state.route;
  const { right } = state;
  if (from !== "sources") state.pageScroll[`${state.kind}/${state.page}`] = window.scrollY;
  if (from !== "sources" && route === "sources") state.sourcesFrom = { right: answersScroll.get(), left: columns()[0]?.scrollTop ?? 0, hash: state.back };
  const back = from === "sources" && state.sourcesFrom?.hash === (location.hash || "#scenario");
  state.route = route;
  state.removing = null;
  state.newOpen = false;
  if (route !== "sources") {
    state.back = location.hash || "#scenario";
    let page = section === null ? "list" : section === "result" ? "result" : "open";
    if (page === "open") state.opened[route] ??= shownId(route);
    if ((page === "open" && !state.opened[route]) || (page === "result" && !shown(state.saved).length)) page = "list";
    if (page !== "result") state.isOpen[route] = page === "open";
    const field = page === "open" && section !== "open";
    // 内訳などのリンクから欄を直しに来たときは、見ていた結果をそのまま出しておく。値と出典から戻るときも変えない
    if (!back && route !== "business") state.right = "site";
    else if (!back && !field && (route !== state.kind || !state.started)) state.right = "year";
    Object.assign(state, { kind: route, page });
    if (field) openSection(route, section);
  } else if (section) openSection(route, section);
  state.started = true;
  render();
  if (back) {
    if (columns()[0]) columns()[0].scrollTop = state.sourcesFrom.left;
    return answersScroll.set(state.sourcesFrom.right);
  }
  const anchor = section && !["open", "result"].includes(section) && (document.getElementById(`${route}-${section}`) ?? app.querySelector(`[data-open="${section}"]`));
  if (anchor) { anchor.scrollIntoView({ block: "start" }); anchor.classList.add("flash"); return undefined; }
  // 狭い画面では、一覧・中身・結果のそれぞれの位置を保つ
  window.scrollTo(0, state.narrow && route !== "sources" ? state.pageScroll[`${route}/${state.page}`] ?? 0 : 0);
  if (columns()[0]) columns()[0].scrollTop = 0;
  if (right !== state.right && columns()[1]) columns()[1].scrollTop = 0;
  return undefined;
}

function filterSources(query) {
  const q = query.trim().toLowerCase();
  for (const el of app.querySelectorAll("[data-search]")) el.hidden = Boolean(q) && !el.dataset.search.toLowerCase().includes(q);
}

// 班の表を操作したあと、表の外を操作したら作業者を工程順に並べ直す。直前の操作の続きなので、元に戻す回数には入れない。
// 印を付けているあいだは列を動かさない。focusin や pointerdown で描き直すとクリックが失われるので、change・click・hashchange で行う。
const inCrew = (el) => Boolean(el?.closest?.('[data-open="crew"]'));
function settleCrew(el) {
  if (!state.crewDirty || inCrew(el)) return;
  state.crewDirty = false;
  const id = state.opened.crew;
  if (id && find(state.saved, "crew", id) && orderWorkers(find(state.saved, "crew", id))) commit();
}

// 押した行の画面での位置を変えずに描き直す
function keepPlace(el, act) {
  const key = focusKey(el);
  const row = el.isConnected ? el : app.querySelector(key); // 作業者を並べ直した直後は、描き直しで外れている
  const top = row?.getBoundingClientRect().top ?? 0;
  act();
  render();
  const moved = key && app.querySelector(key);
  if (moved) answersScroll.set(answersScroll.get() + moved.getBoundingClientRect().top - top);
}

const isDetail = (kind, id) => state.detail?.kind === kind && state.detail.id === id;

function showView(view) {
  state.scroll[state.view] = answersScroll.get();
  state.view = view;
  render();
}

function importText(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  const draft = structuredClone(state.saved);
  const { errors, calcVersionDiffers, usedBusiness, roadDropped, counts } = parsed === null ? { errors: [{ id: "notSavedData", values: {} }] } : importFile(draft, parsed);
  if (errors.length) {
    state.toast = { error: true, text: errors.map((x) => t(`error.${x.id}`, x.values ?? {})).join(" ") };
    return render();
  }
  const added = Object.entries(counts).filter(([, n]) => n > 0).map(([kind, n]) => t("import.count", { kind: t(`object.${kind}`), n }));
  if (!added.length) { state.toast = { text: t("import.nothing") }; return render(); }
  return operate(t("list.import"), () => { state.saved = draft; },
    { undo: true, text: `${t("import.done", { list: commas(added) })}${calcVersionDiffers ? t("import.calcVersionDiffers") : ""}${usedBusiness ? t("import.usedBusiness", { name: usedBusiness }) : ""}${roadDropped ? t("import.roadDropped") : ""}` });
}

// target を省くと全部。渡した中身に会社の値が入っていることに気づけるように、一緒に入れたものの名前を知らせる。
function download(target = null) {
  const name = target && find(state.saved, target.kind, target.id).name;
  const blob = new Blob([JSON.stringify(exportFile(state.saved, target), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${name?.replace(/[\\/:*?"<>|]/g, "_") ?? "timber-production-cost"}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  state.menuOpen = false;
  const included = target ? includedIn(state.saved, target).map(({ item }) => item.name) : [];
  state.toast = { text: `${name ? t("export.done", { name }) : t("export.allDone")}${included.length ? t("export.includes", { names: dots(included) }) : ""}` };
  return render();
}

// ---- 出来事 ----

app.addEventListener("change", (e) => {
  const el = e.target;
  const { action } = el.dataset;
  settleCrew(el);
  if (el.dataset.path) return applyInput(el);
  if (action === "owned-mode") {
    // 初めて指定するときは、いまの班を初めの値にする（答えは変わらない）。外しても、入れた値は次に指定するときのために残す
    const owned = state.left?.result?.annual.owned;
    const { checked } = el;
    return editValue(t("business.ownedMode"), editOpened("business", (b) => {
      if (checked) b.values.owned = b.ownedOff ?? (owned ? { workers: owned.workers, machines: { ...owned.machines } } : { workers: 1, machines: {} });
      else { b.ownedOff = b.values.owned; delete b.values.owned; }
      if (checked) delete b.ownedOff;
    }));
  }
  if (action === "toggle-worker") {
    state.crewDirty = true;
    return editValue(labelOf(el), editOpened("crew", (c) => toggleWorker(c, el.dataset.row, el.dataset.worker)));
  }
  if (action === "show") {
    const ids = shown(state.saved).map((x) => x.id);
    return look((saved) => show(saved, el.checked ? [...ids, el.dataset.id] : ids.filter((id) => id !== el.dataset.id)));
  }
  if (action === "choose-ref") {
    const { kind } = el.dataset;
    const template = el.value.startsWith(templatePrefix) ? el.value.slice(templatePrefix.length) : null;
    return operate(t("list.chooseOf", { name: template ? crewTypeName(template) : find(state.saved, kind, el.value).name }),
      (saved) => chooseRef(saved, state.opened.scenario, kind, template ? create(saved, "crew", template) : el.value));
  }
  if (action === "rename") {
    const name = el.value.trim();
    if (!name) return render();
    const { before } = state; // 名前は結果を変えないので、変更前の値の表示は残す
    operate(t("list.name"), (saved) => rename(saved, state.kind, state.opened[state.kind], name));
    state.before = before;
    return render();
  }
  if (action === "all-sources") { state.open.allSources = el.checked; return render(); }
  if (action === "import" && el.files?.[0]) {
    return el.files[0].text().then(importText);
  }
  return undefined;
});

app.addEventListener("input", (e) => {
  if (e.target.dataset.action === "search-sources") { state.query = e.target.value; filterSources(state.query); }
});

app.addEventListener("toggle", (e) => {
  const el = e.target;
  if (el.dataset?.open) state.open[el.dataset.open] = el.open;
}, true);

app.addEventListener("click", (e) => {
  if (e.target.closest('a[href="#changes"]')) {
    e.preventDefault();
    if (state.kind === "business") state.right = "site";
    state.open.changes = true;
    showView("tables");
    app.querySelector(".order-changes")?.scrollIntoView({ block: "center" });
    return undefined;
  }
  const link = e.target.closest('a[href^="#ref-"]');
  if (link) {
    e.preventDefault();
    const el = document.getElementById(link.getAttribute("href").slice(1));
    el?.scrollIntoView({ block: "center" });
    el?.classList.add("flash");
    return undefined;
  }
  // 歯車のメニューは、メニューの外を押すと閉じる。中のリンクは移った先で閉じる
  if (state.menuOpen && !e.target.closest(".menu-wrap")) { state.menuOpen = false; render(); }
  if (state.newOpen && !e.target.closest(".new-wrap")) { state.newOpen = false; render(); }
  const menuLink = e.target.closest(".menu a");
  if (menuLink) {
    state.menuOpen = false;
    if (menuLink.getAttribute("href") === location.hash) render();
    return undefined;
  }
  // 結果や値と出典から欄を直しに行くときは、表示中のシナリオが使っているものを開く
  const jump = e.target.closest(".answers a, .sources-page a")?.getAttribute("href").match(/^#(scenario|district|crew|business)\/(\w+)/);
  if (jump && jump[2] !== "result" && !e.target.closest(".back-to")) state.opened[jump[1]] = shownId(jump[1]);
  // いまの行き先と同じリンクを押しても hashchange は起きないので、ここで移る
  const sameLink = e.target.closest('a[href^="#"]');
  if (sameLink && sameLink.getAttribute("href") === location.hash) {
    e.preventDefault();
    settleCrew(e.target);
    return go();
  }
  const el = e.target.closest("button[data-action]");
  settleCrew(e.target);
  if (!el) return undefined;
  const { action, id, kind, view } = el.dataset;
  const nameOf = () => find(state.saved, kind, id).name;
  switch (action) {
    case "undo": return travel("undo", "redo");
    case "redo": return travel("redo", "undo");
    case "close-toast": state.toast = null; return render();
    case "close-notice": state.notice = null; return render();
    case "split": {
      const n = state.notice;
      change(el.textContent, () => {
        const out = split(state.saved, { ...n, scenarioId: id });
        state.saved = out.saved;
        if (state.opened[n.kind] === n.id) state.opened[n.kind] = out.id; // 直していた値を持つ写しを、続けて直せるようにする
      });
      Object.assign(state, { notice: null, before: null });
      return commit();
    }
    case "align": {
      const label = el.getAttribute("aria-label");
      state.before = null;
      change(label, (base) => { state.notice = null; noteUsers(align(state.saved, id), base); });
      return commit();
    }
    case "open-object": return openObject(kind, id);
    case "toggle-new": {
      state.newOpen = !state.newOpen;
      render();
      if (state.newOpen) app.querySelector(".new-menu").scrollIntoView({ block: "nearest" });
      return undefined;
    }
    case "create-object": {
      // 作業班は、一覧のもの（id）か、テンプレート（空なら担当のいない班）から
      const { template } = el.dataset;
      state.newOpen = false;
      operate(t("list.new", { kind: t(`object.${kind}`) }), (saved) => {
        state.opened[kind] = kind === "scenario" ? createScenario(saved, id ?? create(saved, "crew", template)) : create(saved, kind, template);
        state.isOpen[kind] = true;
      });
      goTo(`#${kind}/open`);
      // そのまま打てば名前になる。狭い画面ではキーボードが出て隠れるので選ばない
      const name = app.querySelector("#object-name");
      if (!state.narrow) { name.focus(); name.select(); }
      return undefined;
    }
    case "duplicate-object": {
      operate(el.getAttribute("aria-label"), (saved) => { state.opened[kind] = duplicate(saved, kind, id); state.isOpen[kind] = true; });
      return goTo(`#${kind}/open`);
    }
    case "make-scenario": {
      let made;
      operate(el.textContent, (saved) => { made = makeScenario(saved, el.dataset.base, kind, id); });
      const [base] = shown(state.saved).filter((x) => x.id !== made);
      state.toast = { undo: true, text: t("list.made", { name: find(state.saved, "scenario", made).name, base: base.name }) };
      render();
      return state.narrow ? goTo(`#${kind}/result`) : undefined;
    }
    case "remove-object": {
      if (usersOf(state.saved, kind, id).length) {
        state.removing = state.removing?.id === id ? null : { kind, id };
        return render();
      }
      return operate(el.getAttribute("aria-label"), (saved) => remove(saved, kind, id), { undo: true, text: t("list.removed", { name: nameOf() }) });
    }
    case "remove-users": return operate(t("list.removeOf", { name: nameOf() }), (saved) => remove(saved, kind, id),
      { undo: true, text: t("list.removedWith", { name: nameOf(), n: usersOf(state.saved, kind, id).length }) });
    case "right": state.right = view; render(); return answersScroll.set(0);
    case "view": {
      if (view === state.view) return undefined;
      showView(view);
      return answersScroll.set(state.scroll[view] ?? (state.narrow ? window.scrollY : 0));
    }
    case "detail": return keepPlace(el, () => { state.detail = isDetail(kind, id) ? null : { kind, id }; });
    case "fig-detail": {
      state.detail = { kind, id };
      // 売上・補助金・所有者返却金は比較表に、ほかは費用の内訳に行がある
      if (!["sales", "subsidy", "owner"].includes(id)) { state.costView = kind === "stage" ? "stage" : "category"; state.open.cost = true; }
      showView("tables");
      const row = app.querySelector(`.answers [data-action="detail"][data-kind="${kind}"][data-id="${id}"]`);
      row?.closest("tr").scrollIntoView({ block: "start" });
      return row?.focus({ preventScroll: true });
    }
    case "cost-view": return keepPlace(el, () => { state.costView = view; });
    case "open-machine": state.openMachine = state.openMachine === id ? null : id; return render();
    case "close-upgraded": state.upgraded = false; return render();
    case "crew-system": return editValue(t("crew.system"), editOpened("crew", (c) => setSystem(c, view)));
    case "add-worker": state.crewDirty = true; return editValue(labelOf(el), editOpened("crew", addWorker));
    case "remove-worker": state.crewDirty = true; return editValue(labelOf(el), editOpened("crew", (c) => removeWorker(c, el.dataset.worker)));
    case "toggle-menu": state.menuOpen = !state.menuOpen; return render();
    case "clear-all":
      state.menuOpen = false;
      if (!confirm(t("confirm.clearAll"))) return render();
      state.crewDirty = false;
      return operate(t("nav.clearAll"), () => { state.saved = blankSaved(); });
    case "export-object": return download({ kind, id });
    case "export-all": return download();
    default: return undefined;
  }
});

document.addEventListener("keydown", (e) => {
  // 値を変えて Tab を押すと、移る先の欄が描き直しで消える。先に値を確定して描き直し、同じ欄に戻してから、ブラウザに次の欄へ移らせる
  if (e.key === "Tab" && !e.isComposing && e.target.matches?.("input, select")) {
    const key = focusKey(e.target);
    e.target.blur();
    (e.target.isConnected ? e.target : key && app.querySelector(key))?.focus({ preventScroll: true });
  }
  if (e.key === "Escape" && state.menuOpen) { state.menuOpen = false; render(); app.querySelector(".menu-btn")?.focus(); return; }
  if (e.key === "Escape" && state.newOpen) { state.newOpen = false; render(); app.querySelector('[data-action="toggle-new"]')?.focus(); return; }
  // 文字や数を入れている欄では、ブラウザの「元に戻す」に任せる
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.target.matches?.('input:not([type="checkbox"]), textarea')) {
    e.preventDefault();
    if (e.shiftKey) travel("redo", "undo"); else travel("undo", "redo");
  }
});

window.addEventListener("hashchange", () => { settleCrew(null); state.menuOpen = false; go(); });
fetch("refs.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((refs) => { state.refs = refs; if (state.route === "sources") render(); });
go();

// 確かめ用（ブラウザの開発者ツールから）
globalThis.timberApp = { state };
