// 画面の部品の出力が変わっていないことを確かめる。
// 部品は状態から HTML の文字列を返す関数なので、決まった状態を渡して、保存した出力と比べる。
// 出力を意図して変えたときだけ、UPDATE_SNAPSHOTS=1 npm test で保存し直す。

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { parseBib } from "../scripts/bib.mjs";
import { exampleSaved, treeVolume } from "../src/model/index.js";
import * as answers from "../web/answers.js";
import { comparePage, compareState } from "../web/compare.js";
import { computeRefs, computeTrial, refsWith, snapshot } from "../web/compute.js";
import * as figures from "../web/figures.js";
import * as inputs from "../web/inputs.js";
import * as sources from "../web/sources.js";
import * as lists from "../web/lists.js";
import { add, addScenario, chooseRef, create, duplicate, edit, matching, open, refKey } from "../web/objects.js";
import { blankSaved } from "../web/store.js";
import { fromV4 } from "../web/upgrade.js";
import { setOtherName } from "../web/text.js";
import { ja } from "../web/text/ja.js";

const dir = new URL("./snapshots/screen/", import.meta.url);
const refs = parseBib(readFileSync(new URL("../docs/refs.bib", import.meta.url), "utf8"));

const userDistrict = {
  id: "d-user", name: "急な施業地", example: false, area: null,
  standingTotal: 1200, sugiShare: 75, dbh: 40, height: 24,
  species: {
    sugi: { ratios: { A: 35, B: 30, C: 20 }, prices: { A: 16000 } },
    hinoki: { ratios: { A: 30, B: 30 }, prices: null },
  },
  distance: 350, roadLength: 120, ownerPayment: 1500, delivery: null,
  field: { direction: "mixed", uphillShare: 30, winchShare: 20 },
  subsidy: { thinning: "row", age: 6, thinningEligible: true, roadEligible: true, roadSlope: 20, satellite: true, obstacles: true },
};

const userPlan = {
  id: "p-user", name: "機械造材＋作業道", districtId: "d-user", crewTypeId: "mechanical", memo: "作業道を先に開ける",
  workers: ["A", "B", "C", "D"],
  rows: [
    { id: "road", workers: ["D"], machines: ["backhoe:1"] },
    { id: "fell", workers: ["A", "D"], machines: ["chainsaw:1", "chainsaw:2"] },
    { id: "winch", workers: ["B"], machines: ["grapple:1", "winch:1"] },
    { id: "process", workers: ["B", "C"], machines: ["processor-025:1", "chainsaw:3"] },
    { id: "direct", workers: ["C"], machines: ["grapple:1"] },
    { id: "carry", workers: ["C"], machines: ["forwarder-6t:1"] },
    { id: "stack", workers: ["B"], machines: ["grapple:1"] },
  ],
};

const brokenPlan = {
  id: "p-broken", name: "造材なし", districtId: "example", crewTypeId: "manual", workers: ["A", "B"],
  rows: [{ id: "fell", workers: ["A"], machines: ["chainsaw:1"] }, { id: "carry", workers: ["B"], machines: ["forwarder-4t:1"] }],
};

const overDistrict = {
  ...structuredClone(userDistrict), id: "d-over", name: "比率の誤り",
  standingTotal: 100, sugiShare: 100, species: { sugi: { ratios: { A: 60, B: 50, C: 10 } }, hinoki: {} },
};
const overPlan = { ...structuredClone(userPlan), id: "p-over", name: "比率の誤りのシナリオ", districtId: "d-over" };

const richBusiness = {
  salary: 4000000, workDays: 230, overhead: { method: "rate", rate: 15 }, annualArea: 62.5, roadLengthPerHectare: 24,
  management: [{ amount: 8000000 }, { label: "交通費", amount: 600000 }],
  machines: { "processor-025": { purchasePrice: 20000000, lifeYears: 8 }, "forwarder-6t": { fuelLitersPerDay: 30, fuelPrice: 150 } },
  owned: { workers: 6, machines: { "processor-025": 1, grapple: 1, winch: 1, "forwarder-6t": 1, backhoe: 1, chainsaw: 4 } },
  mix: { sugi: 70, hinoki: 30 }, ratios: { sugi: { A: 40, B: 30, C: 20 }, hinoki: { A: 30, B: 30, C: 20 } },
  subsidyRate: 60, targetProfit: 3000000, forwarder: { condition: "mie", loads: { "forwarder-6t": 3 } },
};

// 前の版の形（シナリオが作業班の割り当てを、施業地が作業方法を持つ）で書き、引き継ぎの変換を通す
// 前の版の例のシナリオ（example-…）を選んでいたら、保存したシナリオとして渡す
function savedWith(changes) {
  const v4 = { calcVersion: "test", business: {}, districts: [], plans: [], adjustments: { k: {} }, selection: { planId: "example-mechanical", baseId: null }, ...structuredClone(changes) };
  const examples = [v4.selection.planId, v4.selection.baseId].map((id) => exampleSaved().plans.find((p) => p.id === id)).filter(Boolean);
  v4.plans.push(...examples.map((p, i) => ({ ...p, name: `シナリオ${i + 1}` })));
  return fromV4(v4).saved;
}

// 画面に渡す状態。シナリオを2つ選んでいたら比較の画面、ほかは試算1つの画面
function stateOf(saved, extra = {}) {
  const state = {
    saved, open: { crew: true }, costView: "stage", before: null, view: "figures",
    refs, query: "", route: "scenario", kind: "scenario", page: "list", back: "#scenario", saveOk: true, undo: [], redo: [], toast: null, removing: null, openMachine: null,
    isOpen: { scenario: true, district: true, crew: true, business: true }, scenario: matching(saved),
    treeVolume: (s, tree) => treeVolume(s, tree), trial: computeTrial(saved), ...extra,
  };
  return saved.compare.every(Boolean) ? compareState({ ...state, route: "compare" }) : { ...state, cur: state.trial, base: null };
}
// 試算が使っているものを書き換える
const editTrial = (saved, kind, change) => edit(saved, kind, saved.trial[refKey[kind]], change);
// 試算のシナリオを A に、写して1つを替えたシナリオを B に載せる。返すのは替えたものの id
function compareWith(saved, kind, template = null) {
  const first = matching(saved).id;
  const second = duplicate(saved, "scenario", first);
  const id = create(saved, kind, template);
  chooseRef(saved, second, kind, id);
  saved.compare = [first, second];
  return id;
}

const parts = {
  navigation: lists.navigation, collection: lists.collection, singleHead: lists.singleHead, districtInput: inputs.districtInput, crewInput: inputs.crewInput, businessInput: inputs.businessInput,
  trialHead: lists.trialHead, resultBand: lists.resultBand, backLink: lists.backLink, comparisonTable: answers.comparisonTable,
  changedConditions: answers.changedConditions, stageFigure: answers.stageFigure, workerFigure: answers.workerFigure,
  summaryBar: figures.summaryBar, viewTabs: figures.viewTabs, moneyFigure: figures.moneyFigure, conditionBanner: figures.conditionBanner,
  costBreakdown: answers.costBreakdown, annualPanel: annualPanel,
  sourcesPage: sources.sourcesPage, notices: lists.notices,
  comparePage: (state) => (state.compare ? comparePage(state) : ""),
};

const allOpen = { crew: true, conditions: true, sales: true, subsidy: true, annual: true, assume: true, allSources: true };

const scenarios = {
  default: () => stateOf(savedWith({})),
  "compare-hand": () => stateOf(savedWith({ selection: { baseId: "example-mechanical", planId: "example-manual" } }), { open: allOpen, costView: "category" }),
  // 直前の操作で、試算の利益が 123,456 円上がり、日数が1日、年間の固定費が 50,000 円減ったとする
  before: () => {
    const saved = savedWith({});
    const now = snapshot(computeTrial(saved));
    return stateOf(saved, { open: allOpen, view: "tables", before: { ...now, profit: now.profit - 123456, days: now.days + 1, fixed: now.fixed + 50000 } });
  },
  // 狭い画面（スマホ）：答えの欄は比べるシナリオと比較表のほかは畳み、見出しの横に要約を出す
  phone: () => stateOf(savedWith({ selection: { baseId: "example-mechanical", planId: "example-manual" } }), { narrow: true, open: {} }),
  cable: () => stateOf(savedWith({ selection: { baseId: "example-swing", planId: "example-tower" } }),
    { open: allOpen, query: "架線" }),
  "user-edits": () => stateOf(savedWith({
    business: richBusiness, districts: [userDistrict], plans: [userPlan], adjustments: { k: { fell: 0.9, forwarder: 1.2 } },
    selection: { baseId: "example-mechanical", planId: "p-user" },
  }), { open: { ...allOpen, method: true }, kind: "crew", toast: { text: ja["import.done"].replace("{list}", "シナリオ2つ"), undo: true } }),
  "user-overhead": () => stateOf(savedWith({
    business: richBusiness, districts: [userDistrict], plans: [userPlan], selection: { baseId: null, planId: "p-user" },
  }), { open: { ...allOpen, allSources: false }, route: "sources", kind: "business", openMachine: "processor-025" }),
  // 内訳を開いた状態（費目と工程）
  "detail-cost": () => stateOf(savedWith({ selection: { baseId: "example-manual", planId: "example-mechanical" } }), { costView: "category", detail: { kind: "cost", id: "depreciation" } }),
  "detail-stage": () => stateOf(savedWith({ selection: { baseId: "example-manual", planId: "example-mechanical" } }), { detail: { kind: "stage", id: "fell" } }),
  errors: () => stateOf(savedWith({
    districts: [overDistrict], plans: [brokenPlan, overPlan], selection: { baseId: "p-over", planId: "p-broken" },
  }), { open: allOpen, kind: "scenario", toast: { error: true, text: ja["error.notSavedData"] } }),
  shortage: () => stateOf(savedWith({
    business: { owned: { workers: 3, machines: { "processor-025": 1, grapple: 1, winch: 1, "forwarder-4t": 1, backhoe: 1, chainsaw: 1 } } },
    selection: { baseId: "example-mechanical", planId: "example-manual" },
  }), { open: allOpen }),
};

// 経営体の結果の全部（図と数値）
function annualPanel(state) { return answers.annualFigure(state) + answers.annualTables(state); }

// 開いている内訳の行
const detail = (state) => figures.detailRow(state, state.detail.kind, state.detail.id, 4);

function render(state) {
  return Object.entries(parts).map(([name, part]) => {
    let html;
    try { html = part(state); } catch (error) { html = `THROW ${error.message}`; }
    return `<!-- ${name} -->\n${html}\n`;
  }).join("\n");
}

for (const [name, make] of Object.entries(scenarios)) {
  test(`画面の部品の出力：${name}`, () => {
    const html = render(make());
    const file = new URL(`${name}.html`, dir);
    if (process.env.UPDATE_SNAPSHOTS === "1" || !existsSync(file)) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, html);
      return;
    }
    assert.equal(html, readFileSync(file, "utf8"), `${name} の出力が保存した出力と違います`);
  });
}

test("費用の内訳（工程別）には、シナリオBにしかない工程の行も出る", () => {
  const saved = savedWith({ business: { salary: 4000000 } });
  compareWith(saved, "crew", "manual");
  const state = stateOf(saved);
  const only = state.base.result.district.rows.map((r) => r.id).filter((id) => !state.cur.result.district.rows.some((r) => r.id === id));
  assert.ok(only.length > 0, "例の手造材には機械造材にない工程がある前提");
  const html = answers.costBreakdown(state);
  for (const id of only) assert.match(html, new RegExp(`data-id="${id}"[^>]*>${ja[`row.${id}`].replace(/[()]/g, "\\$&")}</button>`), `${id} の行がない`);
});

test("A／B／C を一部だけ入れたときの残材は、計算に使う経営体の比率で出す", () => {
  const district = { ...structuredClone(userDistrict), id: "d-part",
    standingTotal: 1000, sugiShare: 50, species: { sugi: { ratios: { A: 40 } }, hinoki: {} } };
  const plan = { ...structuredClone(userPlan), id: "p-part", districtId: "d-part" };
  const html = inputs.districtInput(stateOf(savedWith({ districts: [district], plans: [plan], selection: { baseId: null, planId: "p-part" } }),
    { open: allOpen }));
  assert.ok(html.includes("<small>20.0%<br>100 m³</small>"));
  assert.ok(html.includes("スギ：A・B・C の比率が3つそろうまで、経営体の値で計算する。"));
});

// 内訳の機械ごと・工程ごとの額は、足すと費目の額になる。
test("内訳の機械ごと・工程ごとの額の合計は、費目の額に一致する", () => {
  for (const make of Object.values(scenarios)) {
    for (const c of [make().cur, make().base]) {
      const r = c?.result?.district;
      if (!r) continue;
      const near = (x, y, label) => assert.ok(Math.abs(x - y) < 1e-4, `${c.plan.id} ${label}: ${x} ≠ ${y}`);
      const machines = Object.entries(figures.machineDays(r));
      const by = (rate, waiting) => machines.reduce((sum, [m, d]) => sum + (d.work + (waiting ? d.wait : 0)) * r.rates.machines[m.split(":")[0]][rate], 0);
      near(by("daily", true), r.costs.byCategory.depreciation, "償却費");
      near(by("fuelPerDay", false), r.costs.byCategory.fuel, "燃料");
      near(by("repairPerDay", false), r.costs.running.repair, "修理費");
      near(r.costs.rows.reduce((sum, x) => sum + x.labor + x.waitingLabor, 0), r.costs.byCategory.labor, "人件費");
    }
  }
});

test("試算に空の枠があっても、一覧・施業地・経営体・根拠を出せ、作業班が1つも無いときだけシナリオでもテンプレートを選べる", () => {
  const saved = blankSaved();
  for (const kind of ["district", "business"]) add(saved, kind);
  const state = (kind, extra) => ({ ...stateOf(saved), cur: computeRefs(saved, refsWith(saved)), kind, ...extra });
  const templates = (kind) => [...lists.collection(state(kind, { newOpen: true })).matchAll(/data-template="(\w*)"/g)].map((m) => m[1]);
  const all = ["", "mechanical", "manual", "manualOneFeller", "tower", "swing"];
  assert.deepEqual([templates("scenario"), templates("crew"), templates("district")], [all, all, []]);
  assert.ok(!lists.collection(state("crew")).includes("data-template"), "押すまでメニューは出さない");
  assert.match(lists.noResult(saved), /作業班を作ると、ここに結果が出ます。/);
  assert.match(lists.trialHead(state("district")), /名称未設定の施業地<.* × 作業班なし × .*名称未設定の経営体</);
  assert.match(inputs.districtInput(state("district")), /value="1000"/);
  assert.ok(!inputs.businessInput(state("business")).includes("<em>使用</em>"), "班が決まらないので、使う機械の印は出さない");
  assert.match(sources.sourcesPage(state("district", { route: "sources" })), /プロセッサ/);
  create(saved, "crew", "mechanical");
  assert.deepEqual(templates("scenario"), []);
  assert.match(lists.noResult(saved), /作業班を選ぶと、ここに結果が出ます。/);
});

test("どの行にも、複製・エクスポート・削除を置く", () => {
  const saved = savedWith({ districts: [userDistrict], plans: [userPlan], selection: { baseId: null, planId: "p-user" } });
  for (const kind of ["scenario", "district", "crew"]) {
    const rows = lists.collection(stateOf(saved, { kind })).split("<li ").slice(1);
    const actions = (row) => [...row.matchAll(/class="icon" data-action="(\w+)-object"/g)].map((m) => m[1]);
    assert.ok(rows.length > 0);
    for (const row of rows) assert.deepEqual(actions(row), ["duplicate", "export", "remove"], kind);
  }
  const single = lists.singleHead(stateOf(saved, { kind: "scenario" }));
  assert.equal(single.match(/data-action="choose-ref"/g).length, 3);
  assert.equal(single.match(/value="template:/g).length, 5, "作業班の欄では、テンプレートも選べる");
});

test("一覧の行に、名前を付けなくても見分けられる中身を添える", () => {
  const saved = savedWith({});
  editTrial(saved, "district", (d) => { d.distance = 400; });
  const line = (kind) => lists.collection(stateOf(saved, { kind })).match(/<small>([^<]*)<\/small>/)[1];
  assert.equal(line("district"), "10.0 ha・1,000 m³・片道 400 m");
  assert.equal(line("crew"), "4人＋作業道開設1人・プロセッサ 0.25型・フォワーダ 4 t");
  assert.match(line("business"), /^給与 361\.0万円・勤務日数/);
  editTrial(saved, "business", (b) => { b.values.targetProfit = 3000000; });
  assert.equal(line("business"), "目標利益 300.0万円", "経営体は、標準値から変えた値を出す");
});

test("図にも、式の範囲外の注意を出す", () => {
  const saved = savedWith({ districts: [userDistrict], plans: [userPlan], selection: { baseId: null, planId: "p-user" } });
  assert.match(figures.figuresView(stateOf(saved)), /胸高直径 40 cm は範囲の外/);
  assert.doesNotMatch(figures.figuresView(stateOf(savedWith({}))), /class="notes"/);
});

test("変更前の値は、図の上の利益と日数、数値の表、1年間の表に出し、比較の画面には出さない", () => {
  const saved = savedWith({ business: { annualArea: 40 } });
  const now = snapshot(computeTrial(saved));
  const before = { ...now, profit: now.profit - 1e5, days: now.days + 1, securedProfit: now.securedProfit - 1e5 };
  const state = stateOf(saved, { before });
  const count = (html) => html.match(/変更前/g)?.length ?? 0;
  assert.deepEqual([figures.summaryBar, answers.comparisonTable, annualPanel].map((part) => count(part(state))), [2, 2, 1]);
  assert.equal(count(figures.summaryBar(stateOf(saved, { before: now }))), 0, "値が変わらなければ出さない");
  compareWith(saved, "crew", "manual");
  assert.equal(count(comparePage(stateOf(saved, { before, view: "tables" }))), 0);
});

test("狭い画面の下の帯は、3つの名前と、経営体では押した先と同じ1年間の利益を出す", () => {
  const band = (business, kind) => lists.resultBand(stateOf(savedWith({ business }), { kind })).replace(/<[^>]*>/g, " ");
  assert.match(band({}, "district"), /シナリオ1の施業地 × 車両系・機械造材 × 名称未設定の経営体.* 利益 .*703\.1万円/);
  assert.match(band({}, "business"), /最大利益 .*6,221\.8万円/);
  assert.match(band({ annualArea: 40 }, "business"), /見込利益 .*966\.6万円/);
  assert.match(band({ annualArea: 200 }, "business"), /見込利益 .*こなせない（能力/);
});

test("経営体の結果には、いつも同じ説明文を置かない", () => {
  const html = annualPanel(stateOf(savedWith({}), { kind: "business" }));
  assert.doesNotMatch(html, /class="note/, "知らせることが無ければ、文は出ない");
  assert.match(html, /平均単価（経営体の値）/, "施業地に入れた単価を使わないことは、項目の名前で示す");
});

test("経営体の内訳は、主な結果と同じ順と名前で並べ、働くほど利益が減るときは最大利益を出さない", () => {
  const state = (business) => stateOf(savedWith({ business }), { kind: "business" });
  const titles = (html) => [...html.matchAll(/<h2>([^<]*)</g)].map((m) => m[1]);
  const names = ["損益分岐点", "年間の生産能力", "最大利益", "見込利益"];
  const full = state({ annualArea: 40 });
  assert.deepEqual(titles(answers.annualTables(full)), names);
  assert.deepEqual([...answers.annualFigure(full).matchAll(/<\/span>([^<]*)<\/th>/g)].map((m) => m[1]).filter((x) => names.includes(x)), names);
  assert.deepEqual(titles(answers.annualTables(state({}))), names.slice(0, 3));
  const losing = state({ salesExpense: 50000 });
  assert.ok(losing.cur.result.annual.margin.total < 0);
  assert.match(answers.annualFigure(losing), /最大利益<\/th><td>—</);
  assert.ok(!titles(answers.annualTables(losing)).includes("最大利益"));
  assert.match(lists.resultBand(losing), /最大利益<\/span><span>—</);
});

test("作業班以外の違いは、施業地（作業方法を含む）と経営体に分けて出す", () => {
  const targets = (saved) => [...figures.conditionBanner(stateOf(saved)).matchAll(/<li><b>([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(targets(savedWith({ selection: { baseId: "example-manual", planId: "example-mechanical" } })), [], "班だけが違うときは出さない");
  assert.deepEqual(targets(savedWith({})), [], "1つだけのときは出さない");
  for (const [kind, name] of [["district", "施業地"], ["business", "経営体"]]) {
    const saved = savedWith({ districts: [userDistrict], plans: [userPlan], business: { salary: 5000000 }, selection: { baseId: null, planId: "p-user" } });
    compareWith(saved, kind);
    const state = stateOf(saved, { open: allOpen });
    assert.deepEqual(targets(saved), [name]);
    assert.ok(answers.changedConditions(state).includes({ district: "平均搬出距離", business: "給与" }[kind]), name);
    assert.equal(answers.changedConditions(state).includes("伐倒方向"), kind === "district");
  }
});

test("作業方法の違いは、両方の班に効く項目だけを出し、両方とも空欄なら出さない", () => {
  const banner = (crew, field) => {
    const saved = savedWith({});
    const id = duplicate(saved, "district", saved.trial.districtId);
    edit(saved, "district", id, (d) => { d.field = field; });
    open(saved, "scenario", addScenario(saved));
    open(saved, "crew", create(saved, "crew", crew));
    saved.compare = [saved.scenarios[0].id, addScenario(saved)];
    return figures.conditionBanner(stateOf(saved));
  };
  assert.match(banner("manual", { winchShare: 30 }), /ウインチの材積割合 A 10\.0%（空欄）、B 30\.0%/);
  assert.equal(banner("manual", { winchShare: 10, direction: "standard" }), "", "空欄のときの値と同じ");
  assert.equal(banner("manual", { cableDistance: 100 }), "", "車両系には効かない");
  assert.equal(banner("tower", { winchShare: 30 }), "", "片方の班にしか効かない");
});

test("比較の画面は選んだ欄のまま並べ、片方だけならその1つを、空なら何をすればよいかを出す", () => {
  const saved = savedWith({});
  compareWith(saved, "crew", "manual");
  const [first, second] = saved.compare;
  const page = (compare, scenarios = saved.scenarios) => comparePage({ ...stateOf(savedWith({})), saved: { ...saved, compare, scenarios }, view: "figures" });
  const profit = (html) => html.match(/<strong>([^<]*)</)[1];
  assert.deepEqual([profit(page([first, second])), profit(page([second, first]))], ["703.1万円", "627.1万円"]);
  assert.match(page([second, first]), /A − B：−76\.0万円[\s\S]*A − B：＋3\.1 日/);
  const year = comparePage({ ...stateOf(savedWith({})), saved, compareTab: "year" });
  assert.ok(year.includes("損益分岐点") && !year.includes("A − B：") && !page(saved.compare).includes("損益分岐点"), "この施業と1年間はタブで分ける");
  assert.match(page([first, first]), /A − B：±0/);
  const one = page([null, second]);
  assert.ok(one.includes("627.1万円") && !one.includes("A − B") && one.includes("シナリオを選ぶ"));
  assert.match(page([null, null]), /シナリオを選ぶと、ここに結果が出ます。/);
  assert.match(page([null, null], []), /シナリオを作ると、ここで比べられます。/);
});

test("比較の画面から入力欄へのリンクは、変えた条件の値だけに置き、どちらのシナリオの欄かを持つ", () => {
  const saved = savedWith({});
  const id = compareWith(saved, "business");
  edit(saved, "business", id, (b) => { b.values.salary = 5000000; });
  const state = stateOf(saved, { open: allOpen, detail: { kind: "cost", id: "labor" }, view: "tables" });
  const targets = (html) => [...html.matchAll(/href="#(?:district|crew|business)[^"]*"( data-scenario="([^"]*)")?/g)].map((m) => m[2]);
  assert.deepEqual([...new Set(targets(answers.changedConditions(state)))], saved.compare);
  for (const id of ["labor", "depreciation", "sales"]) assert.deepEqual(targets(detail({ ...state, detail: { kind: "cost", id } })), [], id);
  assert.deepEqual(targets(annualPanel(state)), []);
  const single = stateOf(savedWith({}), { detail: { kind: "cost", id: "labor" } });
  assert.deepEqual([...new Set(targets(detail(single)))], [undefined]);
});

test("一覧の印は、試算が使っているものと、使うシナリオの無いものに付け、中身には使っているシナリオの名前を出す", () => {
  const saved = savedWith({});
  const own = saved.trial.crewId;
  const id = add(saved, "crew", "manual");
  const tags = (kind) => Object.fromEntries(lists.collection(stateOf(saved, { kind })).split("<li ").slice(1)
    .map((x) => [x.match(/data-id="([^"]*)"/)[1], [...x.matchAll(/<em>([^<]*)<\/em>/g)].map((m) => m[1])]));
  assert.deepEqual(tags("crew"), { [own]: [], [id]: ["表示中", "使うシナリオなし"] });
  assert.deepEqual(Object.values(tags("scenario")), [[]], "試算と3つが同じシナリオがない");
  const head = () => lists.singleHead(stateOf(saved, { kind: "crew" }));
  assert.match(head(), /使っているシナリオ：なし/);
  assert.ok(!lists.trialHead(stateOf(saved)).includes('data-kind="scenario"'));
  open(saved, "crew", own);
  duplicate(saved, "scenario", saved.scenarios[0].id);
  assert.match(head(), /使っているシナリオ：シナリオ1、シナリオ2/);
  assert.match(lists.trialHead(stateOf(saved)), /data-kind="scenario"[^>]*>シナリオ1</);
  assert.deepEqual([tags("crew")[own], Object.values(tags("scenario"))], [["表示中"], [["表示中"], []]]);
});

test("作業方法の欄は、班によらず車両系と架線系の両方を出し、空欄の距離は機種ごとの標準値を書く", () => {
  for (const planId of ["example-mechanical", "example-tower"]) {
    const html = inputs.districtInput(stateOf(savedWith({ selection: { planId, baseId: null } })));
    for (const key of ["direction", "winchShare", "cableDistance", "machineReach", "fellReach"]) assert.ok(html.includes(`data-path="d:field.${key}"`), `${planId} ${key}`);
    assert.match(html, /タワーヤーダ 250 m・スイングヤーダ 75 m[\s\S]*タワーヤーダ 30 m・スイングヤーダ 10 m/);
  }
});

test("衛星通信だけが違っても、違いとして出す", () => {
  const plans = [userPlan, { ...structuredClone(userPlan), id: "p-other", districtId: "d-other" }];
  const districts = [userDistrict, { ...structuredClone(userDistrict), id: "d-other", subsidy: { ...userDistrict.subsidy, satellite: false } }];
  const html = figures.conditionBanner(stateOf(savedWith({ districts, plans, selection: { planId: "p-user", baseId: "p-other" } })));
  assert.match(html, /衛星通信あり A あり、B なし/);
});

test("工程の内訳の小計は、開いた行の額と同じ", () => {
  const state = stateOf(savedWith({ selection: { baseId: "example-manual", planId: "example-mechanical" } }), { detail: { kind: "stage", id: "process" } });
  const row = answers.costBreakdown(state).match(/data-id="process"[^>]*>[^<]*<\/button><\/th><td>([^<]*)<\/td><td>([^<]*)</);
  const sub = detail(state).match(/上の行の額（人件費・償却費）<\/th><td>([^<]*)<\/td><td>([^<]*)</);
  assert.deepEqual([sub[1], sub[2]], [row[1], row[2]]);
});

test("内訳は表の中で1か所だけに開く", () => {
  for (const [kind, id] of [["cost", "sales"], ["cost", "overhead"], ["stage", "fell"], ["cost", "labor"]]) {
    for (const costView of ["stage", "category"]) {
      const state = stateOf(savedWith({}), { costView, detail: { kind, id } });
      const open = (answers.comparisonTable(state) + answers.costBreakdown(state)).match(/class="detail-row"/g)?.length ?? 0;
      assert.ok(open <= 1, `${kind} ${id}`);
    }
  }
});

test("経営体が違うときは、1年間の結果にそれぞれの経営体の値を使う", () => {
  const saved = savedWith({ business: { volumePerHectare: 100, annualArea: 80, roadLengthPerHectare: 12.5, targetProfit: 5e6 } });
  compareWith(saved, "business"); // A は引き継いだ経営体、B は標準値のままの経営体
  const state = stateOf(saved);
  const html = annualPanel(state);
  const { breakEven } = state.cur.result.annual;
  assert.ok(html.includes(`<small class="sub-value">${(breakEven.volume / 100).toFixed(1)} ha</small>`), "面積は A の経営体の ha あたり販売材積で直す");
  for (const text of ["こなせない（能力", "目標利益に必要な事業量", "作業道の補助"]) assert.ok(html.includes(text), text);
  assert.equal(html.match(/secured-line/g).length, 1);
});

test("図の額は費目の内訳の A・B と同じで、収入 − 支出 が利益になる", () => {
  const state = stateOf(savedWith({ selection: { baseId: "example-manual", planId: "example-mechanical" } }));
  const figure = figures.moneyFigure(state);
  const number = (x) => Number(x.replace(/[,万円]/g, "").replace("−", "-"));
  const totals = [0, 0];
  for (const id of figures.costItems) {
    const [, a, b] = figure.match(new RegExp(`data-id="${id}">[\\s\\S]*?class="amt"><strong>([^<]*)</strong><br>([^<]*)<`));
    const html = detail({ ...state, detail: { kind: "cost", id } });
    const [, x, y, d] = html.match(/：A ([^、]*)、B ([^（]*)（A − B：([^）]*)）/);
    assert.deepEqual([number(x), number(y)], [number(a), number(b)], id);
    assert.ok(Math.abs(number(d.replace("＋", "").replace("±", "")) - (number(a) - number(b))) < 0.11, id);
    [a, b].forEach((v, k) => { totals[k] += number(v) * (["sales", "subsidy"].includes(id) ? 1 : -1); });
  }
  [state.cur, state.base].forEach((c, k) => assert.ok(Math.abs(totals[k] - c.result.district.money.profit / 10000) < 0.6));
  const [profit, , income, spending] = [...figures.summaryBar(state).matchAll(/<strong>([^<]*)</g)].map((m) => number(m[1]));
  assert.ok(Math.abs(income - spending - profit) < 0.11);
});

test("工程の内訳の1人あたりは、作業量を延べ人日で割った値で、作業道開設は m/日 で出す", () => {
  const state = stateOf(savedWith({ selection: { baseId: null, planId: "example-manual" } }));
  const r = state.cur.result.district;
  for (const row of r.rows.filter((x) => x.id !== "road" && x.daily)) {
    assert.ok(Math.abs(figures.perPersonDay(row) * row.personDays - row.volume) < 1e-6, row.id);
  }
  const road = detail({ ...state, detail: { kind: "stage", id: "road" } });
  assert.ok(road.includes("m/日") && road.includes("m/人日") && !road.includes("m³/日") && !road.includes("立木"));
});

test("事業量と利益は A と B を並べ、確保済みの事業量が能力を超える側は利益を出さない", () => {
  const selection = { baseId: "example-manual", planId: "example-mechanical" };
  const { cur, base } = stateOf(savedWith({ selection }));
  const [x, y] = [cur, base].map((c) => c.result.annual.capacity);
  const between = (x + y) / 2;
  const html = annualPanel(stateOf(savedWith({ selection, business: { annualArea: between / 80 } })));
  assert.equal(html.match(/こなせない（能力/g)?.length, 2, "能力の小さい側だけ、上の表と内訳の表に出す");
  assert.equal(html.match(/<line /g).length, 2, "A と B の線");
  const profit = html.slice(html.indexOf("<h2>見込利益")).match(/<tr class="profit">.*?<\/tr>/)[0];
  assert.equal(profit.includes("こなせない"), true);
  const over = annualPanel(stateOf(savedWith({ selection, business: { annualArea: Math.max(x, y) * 2 / 80 } })));
  assert.equal(over.match(/こなせない（能力/g).length, 4);
  assert.ok(!html.includes("data-path") && inputs.businessInput(stateOf(savedWith({}))).includes('data-path="b:annualArea"'));
  assert.match(inputs.businessInput(stateOf(savedWith({ business: { targetProfit: 5e6 } }))), /data-path="b:targetProfit" value="500" data-scale="10000"/, "目標利益は万円で入れ、円で保存する");
  const high = annualPanel(stateOf(savedWith({ selection, business: { targetProfit: 1e9 } })));
  assert.equal(high.match(/目標利益に届かない/g).length, 2);
  assert.match(high, /class="pt start"[^>]*>目標利益</, "届かないときは点がないので、線の左端に出す");
  assert.equal(high.match(/class="pt foot[^>]*>損益分岐点</g).length, 1, "損益分岐点は目標利益によらず、文字は1つだけ出す");
  assert.match(html, /class="pt foot secured[^>]*>確保済み<span class="wide-only">事業量</);
  assert.equal(html.match(/class="drop /g).length, 2, "損益分岐点から横軸まで縦線を下ろす");
  assert.ok(!/class="pt [^>]*>[^<]*\d/.test(html), "図の文字に数字を入れない");
  assert.ok(!html.includes("目標利益"), "目標利益が 0 なら行を出さない");
});

test("補助は間伐・作業道とも受けるものとして始まり、支障木は効くときだけ欄を出す", () => {
  const show = (subsidy) => {
    const district = { ...structuredClone(userDistrict), id: "d-sub", area: 10, roadLength: 500, subsidy };
    const plan = { ...structuredClone(userPlan), id: "p-sub", districtId: "d-sub" };
    const state = stateOf(savedWith({ districts: [district], plans: [plan], selection: { baseId: null, planId: "p-sub" } }), { open: allOpen });
    return { result: state.cur.result.district.subsidy, html: inputs.districtInput(state) };
  };
  const both = show({ thinning: "selective", standAge: 50 });
  assert.ok(both.result.thinningAmount > 0 && both.result.roadAmount > 0);
  assert.ok(!both.html.includes("d:subsidy.obstacles") && !both.html.includes("林齢が空欄"));
  assert.ok(show({ thinning: "selective", standAge: 50, roadSlope: 10 }).html.includes("d:subsidy.obstacles"));
  assert.equal(show({ thinning: "selective", standAge: 50, roadEligible: false }).result.roadAmount, 0);
  const noAge = show({ thinning: "selective" });
  assert.equal(noAge.result.thinningAmount, 0);
  assert.ok(noAge.html.includes("林齢が空欄"));
});

test("費目の内訳には A と B の計算の過程を並べ、費用の内訳の費目別には差を出さない", () => {
  const state = stateOf(savedWith({ selection: { baseId: "example-manual", planId: "example-mechanical" } }));
  const html = detail({ ...state, detail: { kind: "cost", id: "labor" } });
  assert.equal(html.match(/作業した分 [\d,.]+万円：/g).length, 2);
  assert.ok(answers.costBreakdown(state).includes("費用の差"));
  assert.ok(!answers.costBreakdown({ ...state, costView: "category" }).includes("費用の差"));
});

test("生産性の補正の欄は、使っていない機械も含めて全部の工程を出し、計算できない値を入れても直せるように残る", () => {
  const html = (adjustments) => inputs.businessInput(stateOf(savedWith({ adjustments, selection: { baseId: "example-manual", planId: "example-mechanical" } })));
  const shown = html({ k: {} });
  for (const id of ["fell", "processor-025", "handBuck", "forwarder-4t", "tower"]) assert.ok(shown.includes(`data-path="a:measured.${id}"`), id);
  assert.equal(shown.split('data-path="a:k.forwarder"').length, 2, "調整係数が共通の行は、欄を1つにまとめる");
  assert.ok(html({ k: {}, measured: { fell: -1 } }).includes('data-path="a:measured.fell"'));
  assert.ok(!html({ k: { fell: 0.9 }, measured: { fell: 20 } }).includes('data-path="a:k.fell"'), "実測値があるときは調整係数を出さない");
});

test("シナリオの班の人数は計算と同じ数え方で、作業道を開設しないときは専任の担当を入れない", () => {
  const at = (roadLength) => {
    const district = { ...structuredClone(userDistrict), id: "d-road", roadLength };
    const plan = { ...computeTrial(savedWith({})).plan, id: "p-road", districtId: "d-road" };
    return stateOf(savedWith({ districts: [district], plans: [plan], selection: { baseId: null, planId: "p-road" } }));
  };
  for (const length of [0, 100]) {
    const state = at(length);
    assert.ok(inputs.crewInput(state).includes("・4人＋作業道開設1人<"), "班だけを見るときは、施業地によらない人数を出す");
    assert.equal(inputs.crewSize(state.cur), state.cur.result.district.crew.workers.length);
  }
});

test("補助金の内訳は間伐と作業道に分け、足すと補助金になる", () => {
  const state = stateOf(savedWith({ districts: [userDistrict], plans: [userPlan], selection: { baseId: null, planId: "p-user" } }), { detail: { kind: "cost", id: "subsidy" } });
  const { subsidy } = state.cur.result.district;
  assert.ok(subsidy.roadAmount > 0);
  assert.equal(subsidy.thinningAmount + subsidy.roadAmount, subsidy.amount);
  assert.match(detail(state), /間伐の補助<[\s\S]*作業道の補助</);
});

test("3つ目の樹種の名前の記号は、1回だけエスケープする", () => {
  setOtherName("A&B");
  try {
    const saved = savedWith({ districts: [userDistrict], plans: [userPlan], business: { otherName: "A&B" }, selection: { baseId: "example-mechanical", planId: "p-user" } });
    const html = render(stateOf(saved, { open: allOpen }));
    assert.ok(html.includes("A&amp;B") && !html.includes("&amp;amp;") && !html.includes("A&B"));
  } finally { setOtherName(""); }
});

test("施業地で作業道を開設して年間の延長が 0 m のとき、または開設が事業量に追いつかないときは知らせる", () => {
  const html = (roadLength, roadLengthPerHectare, annualArea = null) => annualPanel(stateOf(savedWith({
    districts: [{ ...structuredClone(userDistrict), id: "d-road", roadLength }],
    plans: [{ ...computeTrial(savedWith({})).plan, id: "p-road", districtId: "d-road" }],
    business: { roadLengthPerHectare, annualArea }, selection: { baseId: null, planId: "p-road" } })));
  assert.ok(html(300, 0).includes("年間に入れていない"));
  assert.ok(!html(0, 0).includes("年間に入れていない") && !html(300, 10).includes("追いつくのは"));
  assert.ok(html(300, 10, 600).includes("追いつくのは 43,400 m³/年（542.5 ha）まで"));
  assert.ok(html(300, 100).includes("追いつくのは 4,340 m³/年（54.3 ha）まで"), "事業面積を入れなくても、生産能力まで働くと追いつかないときは知らせる");
});

test("ウインチの材積割合が 0% なら、木寄せだけの担当者を班の人数に入れず、その理由を出す", () => {
  const { plan } = computeTrial(savedWith({}));
  plan.rows.find((r) => r.id === "winch").workers = ["F"];
  const at = (winchShare) => stateOf(savedWith({ districts: [{ ...structuredClone(userDistrict), id: "d-w", roadLength: 0, field: { winchShare } }],
    plans: [{ ...plan, id: "p-w", districtId: "d-w" }], selection: { baseId: null, planId: "p-w" } }));
  for (const share of [0, 10]) {
    const state = at(share);
    assert.equal(inputs.crewSize(state.cur), state.cur.result.district.crew.workers.length);
    assert.equal(lists.singleHead({ ...state, kind: "crew" }).includes("ウインチの材積割合が 0%"), share === 0);
  }
});
