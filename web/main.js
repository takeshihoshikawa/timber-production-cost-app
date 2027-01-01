// 画面の状態と操作。状態は保存データ（saved）と、画面だけの状態（開いている欄・変更前の値など）に分ける。
// 左で開くのはいつも試算（saved.trial）が使っているもので、右にはその結果を出す。左右がずれないように、左で開いたものの id は別に持たない。

import { addWorker, chooseMachine, orderWorkers, removeWorker, setSystem, toggleWorker, treeVolume } from "../src/model/index.js";
import { annualFigure, annualTables, comparisonTable, costBreakdown } from "./answers.js";
import { comparePage } from "./compare.js";
import { computeRefs, computeTrial, refsWith, snapshot } from "./compute.js";
import { figuresView, resultHead, viewTabs } from "./figures.js";
import { businessInput, crewInput, districtInput } from "./inputs.js";
import { backLink, collection, navigation, noResult, notices, openedId, resultBand, singleHead, templatePrefix, trialHead } from "./lists.js";
import { add, addScenario, chooseRef, create, duplicate, edit, emptySlots, find, keepSelection, kinds, matching, open, refKey, remove, rename, usersOf } from "./objects.js";
import { sourcesPage } from "./sources.js";
import { blankSaved, exportFile, importFile, includedIn, load, save } from "./store.js";
import { commas, crewTypeName, dots, esc, setOtherName, t } from "./text.js";
import { appVersion } from "./version.js";

const app = document.querySelector("#app");
const historyLimit = 100;
const loaded = load();

// 引き継ぎやインポートで、施業地を分けたことと、落とした値を知らせる文
const upgradeNotes = ({ split, soloDropped, roadDropped }) => [
  ...split.map((names) => t("upgrade.split", { names: names.map((name) => t("upgrade.name", { name })).join("") })),
  soloDropped ? t("upgrade.soloDropped") : "", roadDropped ? t("import.roadDropped") : ""].join("");

const state = {
  // 左の欄は種類で切り替えるので、中の欄は初めから開いておく
  upgraded: loaded.fromV3, saved: loaded.saved, open: { conditions: true, method: true, crew: true, sales: true }, costView: "stage", before: null,
  // route：選んだ画面（4つの種類、compare、sources）。kind：最後に選んだ種類。page：狭い画面で出す所（list 一覧、open 中身、result 結果）。
  route: "scenario", kind: "scenario", page: "list", view: "figures", compareTab: "site", detail: null, removing: null, openMachine: null,
  newOpen: false, // 新規のメニュー
  isOpen: { scenario: false, district: false, crew: false, business: false }, // 種類ごとに、一覧の下に中身を出すか
  lastScenario: null, // 最後に開いたシナリオ。試算と3つが同じものが2つ以上あるときに使う
  undo: [], redo: [], toast: null,
  refs: {}, query: "", back: "#scenario", saveOk: true, menuOpen: false, scroll: {}, pageScroll: {},
  treeVolume: (s, tree) => treeVolume(s, tree),
};
// 引き継いだら、すぐに今の形で保存する。次に開いたときに、同じことを2度知らせないため
if (loaded.upgraded) {
  save(state.saved);
  const text = upgradeNotes(loaded);
  if (text) state.toast = { text };
}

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

function persist() {
  const ok = save(state.saved);
  if (!ok && state.saveOk) state.toast = { text: t("app.saveFailed"), error: true };
  state.saveOk = ok;
}
function commit() {
  persist();
  render();
}

// 試算の計算と、試算と3つが同じシナリオ。left は左の欄が見る組み合わせで、空の枠には初めの中身を当てる
function calculate() {
  state.trial = computeTrial(state.saved);
  state.left = state.trial ?? computeRefs(state.saved, refsWith(state.saved));
  state.scenario = matching(state.saved, state.lastScenario);
}
// 直前の操作の後の値は、まだ描き直していないことがあるので計算し直す
const trialValues = () => snapshot(computeTrial(state.saved));

function showListOnly() {
  state.isOpen[state.route] = false;
  state.page = "list";
  history.replaceState(history.state, "", `#${state.route}`);
}
// 開いていたものがなくなったら、一覧だけに戻す
function tidy() {
  calculate();
  const { route, page } = state;
  if (!Object.hasOwn(state.isOpen, route) || page === "list") return;
  if (!(page === "open" ? openedId(state, route) : state.trial)) showListOnly();
}

// 保存データを書き換える（act）。シナリオの中身を開いているあいだは、選び替えても、元に戻しても、試算をそのシナリオに合わせる。
function rewrite(act) {
  const opened = state.route === "scenario" && state.isOpen.scenario ? matching(state.saved, state.lastScenario)?.id : null;
  if (opened) state.lastScenario = opened;
  act();
  if (opened && state.lastScenario === opened && find(state.saved, "scenario", opened)) open(state.saved, "scenario", opened);
  tidy();
}

const entryOf = (label) => ({ label, saved: structuredClone(state.saved) });

// 4つの一覧の中身を変える操作は、すべてここを通す。変える前の保存データを、元に戻すために取っておく。
// before：変更前の値。値を直すか、試算の1つを入れ替える操作だけが渡す
function change(label, act, { before = null, toast = null } = {}) {
  state.undo = [...state.undo, entryOf(label)].slice(-historyLimit);
  state.redo = [];
  rewrite(() => act(state.saved));
  Object.assign(state, { before, toast, removing: null });
}
function operate(...args) {
  change(...args);
  return commit();
}
const editValue = (label, kind, act) => operate(label, (saved) => edit(saved, kind, saved.trial[refKey[kind]], act), { before: trialValues() });

// 開いているシナリオを消したら一覧だけにする。そのままだと、同じ3つを使う別のシナリオがあるときに、その中身が開いて見える
function removeObject(label, kind, id, text) {
  const isOpened = openedId(state, kind) === id;
  operate(label, (saved) => {
    remove(saved, kind, id);
    if (isOpened) showListOnly();
  }, { toast: { undo: true, text } });
}

// 試算と比較の選択は戻さない。どれを見ているかまで戻ると、直した結果を確かめていた場所から離れてしまうため
function travel(from, to) {
  const entry = state[from].pop();
  if (!entry) return;
  state[to].push(entryOf(entry.label));
  rewrite(() => { state.saved = keepSelection(entry.saved, state.saved); });
  Object.assign(state, { before: null, removing: null, crewDirty: false, toast: { text: t(`history.${from}Done`, { label: entry.label }) } });
  commit();
}

function applyInput(el) {
  const [scope, path] = el.dataset.path.split(/:(.*)/s);
  const value = readValue(el);
  const acts = {
    d: ["district", (d) => (path === "hinokiShare" ? setPath(d, "sugiShare", typeof value === "number" ? Math.round((100 - value) * 1e6) / 1e6 : value) : setPath(d, path, value))],
    m: ["crew", (c) => chooseMachine(c, path, value)],
    a: ["business", (b) => setPath(b.adjustments, path, value)],
    b: ["business", (b) => {
      setPath(b.values, path, value);
      // 樹種比率はヒノキと3つ目を入れ、スギは残り。前の保存データのスギの値は消す
      if (path.startsWith("mix.")) delete b.values.mix?.sugi;
    }],
  };
  return editValue(labelOf(el), ...acts[scope]);
}

// ---- 行き先 ----

const routes = ["scenario", ...kinds, "compare", "sources"];
// 前の版の行き先。ブックマークから来たときに読み替える
const oldHashes = {
  plans: "scenario", "district/crew": "crew/open", "business/owned": "business/machines",
  ...Object.fromEntries(["system", "scenario/method", "district/detail", "crew/detail", "crew/method"].map((old) => [old, "district/method"])),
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

function inputColumn() {
  const { kind, narrow, page } = state;
  if (narrow && page === "result") return "";
  const list = narrow && page === "open" ? "" : collection(state);
  if (!state.isOpen[kind] || !openedId(state, kind) || (narrow && page === "list")) return list;
  const left = { ...state, cur: state.left, base: null };
  const inputs = { scenario: () => "", district: districtInput, crew: crewInput, business: businessInput };
  return list + singleHead(left) + inputs[kind](left);
}

// 狭い画面で結果を出す所。シナリオは中身が短いので、続けて出す
const showsAnswers = () => !state.narrow || state.page === "result" || (state.kind === "scenario" && state.page === "open");

// 右に出すのは、左で選んだ種類に合う結果1つだけ：経営体なら1年間、ほかはこの施業。
function answersColumn() {
  const right = { ...state, cur: state.trial, base: null };
  const head = emptySlots(state.saved).length === kinds.length ? "" : trialHead(state);
  if (!state.trial) return `${head}<section class="panel">${noResult(state.saved)}</section>`;
  // 計算できないときは、理由を比較表で出す
  if (!state.trial.result) return head + comparisonTable(right);
  const isTables = state.view === "tables";
  if (state.kind === "business") return [head, viewTabs(right), isTables ? annualTables(right) : annualFigure(right)].join("");
  const body = isTables ? [comparisonTable(right), costBreakdown(right)] : [figuresView(right)];
  return [head, resultHead(right), viewTabs(right), ...body].join("");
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
// 答えの欄のスクロール位置。狭い画面と比較の画面では、ページ全体が1つの欄になる
const isOnePage = () => state.narrow || state.route === "compare";
const answersScroll = {
  get: () => (isOnePage() ? window.scrollY : columns()[1]?.scrollTop ?? 0),
  set: (y) => { if (isOnePage()) window.scrollTo(0, y); else if (columns()[1]) columns()[1].scrollTop = y; },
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
  if (waiting) calculate();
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
  calculate();
  const otherNameOf = (c) => c.saved.business.otherName?.trim() || t("species.other");
  let main;
  let band = "";
  setOtherName(otherNameOf(state.left));
  if (state.route === "sources") main = `<main class="wrap single">${sourcesPage({ ...state, cur: state.left })}</main>`;
  else if (state.route === "compare") {
    // 3つ目の樹種の名前は経営体ごとに付けるので、A と B で違えば両方を書く
    const names = state.saved.compare.filter(Boolean).map((id) => otherNameOf(computeRefs(state.saved, find(state.saved, "scenario", id))));
    if (names.length) setOtherName([...new Set(names)].join(t("list.slash")));
    main = `<main class="wrap compare-page answers">${comparePage(state)}</main>`;
  } else {
    const answers = showsAnswers();
    main = `${state.narrow ? `<div class="wrap">${backLink(state)}</div>` : ""}<main class="wrap layout"><div class="col order-input" aria-label="${t("layout.input")}">${inputColumn()}</div>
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
  rememberView();
}

// 一覧の中だけのスクロール。開いた行と、削除を確かめている行が見えるようにする。
// それ以外の描き直しでは、人がスクロールした位置を動かさない。
let shownRow = null;
function showRow(scrollTop) {
  const list = app.querySelector(".object-list");
  if (!list) { shownRow = null; return; }
  list.scrollTop = scrollTop;
  const row = list.querySelector(".removing")?.closest("li") ?? list.querySelector('[aria-current="true"]');
  const key = row && `${state.kind}/${row.querySelector(".pick").dataset.id}/${Boolean(state.removing)}`;
  if (row && key !== shownRow) {
    const [box, at] = [list, row].map((x) => x.getBoundingClientRect());
    if (at.top < box.top) list.scrollTop -= box.top - at.top;
    else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom;
  }
  shownRow = key;
}

// リンクの先の欄を開き、その要素を返す
function openSection(route, section) {
  if (route === "business") {
    const machine = section.startsWith("machine-") ? section.slice(8) : null;
    if (machine) state.openMachine = machine;
    state.open[`b-${machine ? "machines" : section}`] = true; // 狭い画面では閉じているので、リンクの先は開く
  } else state.open[section] = true;
  if (route === "sources" && section !== "business") state.open.allSources = true;
}

// ---- ブラウザの「戻る」 ----
// 履歴の1件ごとに、試算と見せ方を持たせる。同じ種類の別の行を開いても URL は変わらないので、URL だけでは戻れない。

const scrollNow = () => ({ left: columns()[0]?.scrollTop ?? 0, right: answersScroll.get() });
function putScroll({ left, right }) {
  if (columns()[0]) columns()[0].scrollTop = left;
  answersScroll.set(right);
}
function rememberView() {
  const { route, page, view, compareTab, detail, costView, saved } = state;
  const scenario = route === "scenario" && page === "open" ? state.scenario?.id ?? null : null;
  history.replaceState({ trial: { ...saved.trial }, scenario, view, detail, costView, scroll: scrollNow(),
    ...(route === "compare" ? { compareTab } : {}) }, "");
}

// 戻った先の試算に合わせる。値は今のもので計算する。使っていたものが消えていれば、試算は今のままにして false を返す。
// 空だった枠は、今のものを使い続ける（何も無かったときまで戻っても、作ったものの結果が消えないように）。
function restoreView({ trial, scenario, view, compareTab, detail, costView }) {
  Object.assign(state, { view, detail, costView, before: null, removing: null });
  // 比較のタブは、比較の画面に戻ったときだけ戻す。ほかの画面に戻っただけで、次に開く比較のタブが変わらないように
  if (compareTab) state.compareTab = compareTab;
  const { saved } = state;
  if (scenario) {
    if (!find(saved, "scenario", scenario)) return false;
    state.lastScenario = scenario;
    open(saved, "scenario", scenario);
  } else {
    const used = kinds.filter((kind) => trial[refKey[kind]] !== null);
    if (!used.every((kind) => find(saved, kind, trial[refKey[kind]]))) return false;
    for (const kind of used) open(saved, kind, trial[refKey[kind]]);
  }
  persist();
  return true;
}

// 画面の中の移動は、すべてここを通す。act は、移る前の位置を履歴に残してから行う変更（描き直さない）。
function goTo(hash, act = null) {
  const isSame = location.hash === hash && !act;
  if (!isSame) history.replaceState({ ...history.state, scroll: scrollNow() }, "");
  act?.();
  if (!isSame) history.pushState(null, "", hash);
  go();
}

// 左で開く。別のものに替わるときは、替わる前の値を結果に添える。別のシナリオを開いたときは、比べているように見えるので添えない。
function show(kind, id) {
  const isNew = openedId(state, kind) !== id;
  if (kind === "scenario") Object.assign(state, { lastScenario: id, before: null });
  else if (isNew) state.before = trialValues();
  open(state.saved, kind, id);
  state.isOpen[kind] = true;
  delete state.pageScroll[`${kind}/open`];
  persist();
}
function openObject(kind, id) {
  const hash = `#${kind}/open`;
  if (openedId(state, kind) === id && location.hash === hash) return render();
  return goTo(hash, () => show(kind, id));
}

// scroll：ブラウザの「戻る」と、根拠から戻るときの位置
function go(scroll = null) {
  const { route, section } = readHash();
  const from = state.route;
  if (Object.hasOwn(state.isOpen, from)) state.pageScroll[`${from}/${state.page}`] = window.scrollY;
  if (from !== "sources" && route === "sources") state.sourcesFrom = scrollNow();
  Object.assign(state, { route, removing: null, newOpen: false });
  calculate();
  if (route === "sources") { if (section) openSection(route, section); } else state.back = location.hash || "#scenario";
  if (route === "compare" && state.saved.compare.every((id) => id === null) && state.scenario) {
    // もう片方を選ぶだけで済むように、開いているシナリオを A に入れておく
    state.saved.compare[0] = state.scenario.id;
    persist();
  }
  if (Object.hasOwn(state.isOpen, route)) {
    let page = section === null ? "list" : section === "result" ? "result" : "open";
    if ((page === "open" && !openedId(state, route)) || (page === "result" && !state.trial)) page = "list";
    if (page !== "result") state.isOpen[route] = page === "open";
    Object.assign(state, { kind: route, page });
    if (page === "open" && section !== "open") openSection(route, section);
  }
  render();
  if (scroll) return putScroll(scroll);
  const anchor = section && !["open", "result"].includes(section) && (document.getElementById(`${route}-${section}`) ?? app.querySelector(`[data-open="${section}"]`));
  if (anchor) { anchor.scrollIntoView({ block: "start" }); anchor.classList.add("flash"); return undefined; }
  // 狭い画面では、一覧・中身・結果のそれぞれの位置を保つ
  window.scrollTo(0, state.narrow && Object.hasOwn(state.isOpen, route) ? state.pageScroll[`${route}/${state.page}`] ?? 0 : 0);
  if (columns()[0]) columns()[0].scrollTop = 0;
  // 施業と1年間は別の結果なので、入れ替わったら上から見せる
  if ((from === "business") !== (route === "business") && columns()[1]) columns()[1].scrollTop = 0;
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
  const { crewId } = state.saved.trial;
  if (crewId && orderWorkers(find(state.saved, "crew", crewId))) commit();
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

// 数値の表を出す。比較の画面では、図の下に畳んである所を開く
function showTables() {
  if (state.route !== "compare") return showView("tables");
  state.compareTab = "site";
  state.open.tables = true;
  return render();
}

function importText(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  const draft = structuredClone(state.saved);
  const { errors, calcVersionDiffers, usedBusiness, counts, ...upgrade } = parsed === null ? { errors: [{ id: "notSavedData", values: {} }] } : importFile(draft, parsed);
  if (errors.length) {
    state.toast = { error: true, text: errors.map((x) => t(`error.${x.id}`, x.values ?? {})).join(" ") };
    return render();
  }
  const added = Object.entries(counts).filter(([, n]) => n > 0).map(([kind, n]) => t("import.count", { kind: t(`object.${kind}`), n }));
  if (!added.length) { state.toast = { text: t("import.nothing") }; return render(); }
  return operate(t("list.import"), () => { state.saved = draft; },
    { toast: { undo: true, text: `${t("import.done", { list: commas(added) })}${calcVersionDiffers ? t("import.calcVersionDiffers") : ""}${usedBusiness ? t("import.usedBusiness", { name: usedBusiness }) : ""}${upgradeNotes(upgrade)}` } });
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
    return editValue(t("business.ownedMode"), "business", (b) => {
      if (checked) b.values.owned = b.ownedOff ?? (owned ? { workers: owned.workers, machines: { ...owned.machines } } : { workers: 1, machines: {} });
      else { b.ownedOff = b.values.owned; delete b.values.owned; }
      if (checked) delete b.ownedOff;
    });
  }
  if (action === "toggle-worker") {
    state.crewDirty = true;
    return editValue(labelOf(el), "crew", (c) => toggleWorker(c, el.dataset.row, el.dataset.worker));
  }
  if (action === "choose-compare") {
    state.saved.compare[Number(el.dataset.side)] = el.value;
    state.toast = null;
    return commit();
  }
  if (action === "choose-ref") {
    const { kind } = el.dataset;
    const template = el.value.startsWith(templatePrefix) ? el.value.slice(templatePrefix.length) : null;
    return operate(t("list.chooseOf", { name: template ? crewTypeName(template) : find(state.saved, kind, el.value).name }),
      (saved) => chooseRef(saved, state.scenario.id, kind, template ? create(saved, "crew", template) : el.value), { before: trialValues() });
  }
  if (action === "rename") {
    const name = el.value.trim();
    if (!name) return render();
    // 名前は結果を変えないので、変更前の値の表示は残す
    return operate(t("list.name"), (saved) => rename(saved, state.kind, openedId(state, state.kind), name), { before: state.before });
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
    state.open.changes = true;
    showTables();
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
  // 画面の中のリンクは自分で移る。URL が同じ所へも移れ、移る前の位置を残せるようにするため。新しいタブで開く操作はブラウザに任せる
  const inside = e.target.closest('a[href^="#"]');
  if (inside) {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return undefined;
    e.preventDefault();
    settleCrew(e.target);
    state.menuOpen = false;
    const { scenario } = inside.dataset;
    const { sourcesFrom } = state;
    // 比較の画面から欄へ移るときは、その列のシナリオを試算にしてから開く
    goTo(inside.getAttribute("href"), scenario ? () => show("scenario", scenario) : null);
    if (inside.classList.contains("back-to") && sourcesFrom) putScroll(sourcesFrom);
    return undefined;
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
    case "open-object": return openObject(kind, id);
    case "toggle-new": {
      state.newOpen = !state.newOpen;
      render();
      if (state.newOpen) app.querySelector(".new-menu").scrollIntoView({ block: "nearest" });
      return undefined;
    }
    case "create-object": {
      const { template } = el.dataset;
      const label = t("list.new", { kind: t(`object.${kind}`) });
      state.newOpen = false;
      goTo(`#${kind}/open`, () => {
        if (kind === "scenario") change(label, (saved) => { state.lastScenario = addScenario(saved, template || null); });
        else change(label, (saved) => { add(saved, kind, template || null); }, { before: trialValues() });
        state.isOpen[kind] = true;
        persist();
      });
      // そのまま打てば名前になる。狭い画面ではキーボードが出て隠れるので選ばない
      const name = app.querySelector("#object-name");
      if (!state.narrow) { name.focus(); name.select(); }
      return undefined;
    }
    case "duplicate-object": return goTo(`#${kind}/open`, () => {
      change(el.getAttribute("aria-label"), (saved) => {
        const copy = duplicate(saved, kind, id);
        if (kind === "scenario") state.lastScenario = copy;
      }, { before: kind === "scenario" ? null : trialValues() });
      state.isOpen[kind] = true;
      persist();
    });
    case "remove-object": {
      if (usersOf(state.saved, kind, id).length) {
        state.removing = state.removing?.id === id ? null : { kind, id };
        return render();
      }
      return removeObject(el.getAttribute("aria-label"), kind, id, t("list.removed", { name: nameOf() }));
    }
    case "remove-users": return removeObject(t("list.removeOf", { name: nameOf() }), kind, id, t("list.removedWith", { name: nameOf(), n: usersOf(state.saved, kind, id).length }));
    case "view": {
      if (view === state.view) return undefined;
      showView(view);
      return answersScroll.set(state.scroll[view] ?? (isOnePage() ? window.scrollY : 0));
    }
    case "detail": return keepPlace(el, () => { state.detail = isDetail(kind, id) ? null : { kind, id }; });
    case "fig-detail": {
      state.detail = { kind, id };
      // 売上・補助金・所有者返却金は比較表に、ほかは費用の内訳に行がある
      if (!["sales", "subsidy", "owner"].includes(id)) { state.costView = kind === "stage" ? "stage" : "category"; state.open.cost = true; }
      showTables();
      const row = app.querySelector(`.answers [data-action="detail"][data-kind="${kind}"][data-id="${id}"]`);
      row?.closest("tr").scrollIntoView({ block: "start" });
      return row?.focus({ preventScroll: true });
    }
    case "compare-tab": state.compareTab = view; return render();
    case "cost-view": return keepPlace(el, () => { state.costView = view; });
    case "open-machine": state.openMachine = state.openMachine === id ? null : id; return render();
    case "close-upgraded": state.upgraded = false; return render();
    case "crew-system": return editValue(t("crew.system"), "crew", (c) => setSystem(c, view));
    case "add-worker": state.crewDirty = true; return editValue(labelOf(el), "crew", addWorker);
    case "remove-worker": state.crewDirty = true; return editValue(labelOf(el), "crew", (c) => removeWorker(c, el.dataset.worker));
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

// 描き直しで中身が入れ替わるので、スクロール位置はブラウザに任せず、履歴に残したものを使う
history.scrollRestoration = "manual";
window.addEventListener("popstate", (e) => {
  settleCrew(null);
  state.menuOpen = false;
  const view = e.state;
  if (view?.trial && !restoreView(view)) {
    const { route } = readHash();
    if (Object.hasOwn(state.isOpen, route)) history.replaceState(null, "", `#${route}`);
  }
  go(view?.scroll);
});
fetch("refs.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((refs) => { state.refs = refs; if (state.route === "sources") render(); });
go();

// 確かめ用（ブラウザの開発者ツールから）
globalThis.timberApp = { state };
