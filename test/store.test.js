// 保存データ（web/store.js）と、シナリオ・施業地・作業班・経営体の操作（web/objects.js）。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { calculateSaved, exampleSaved, planWorkers, treeVolume, upgradeSaved } from "../src/model/index.js";
import { compute, computeRefs } from "../web/compute.js";
import {
  align, choose, create, duplicate, edit, find, isExample, listOf, openScenario, refKey, refsOf, remove, rename, setPartner, split, swap, uniqueName,
} from "../web/objects.js";
import { blankSaved, exportFile, fromV4, importFile, includedIn, load, loadsOld, loadsRoadDropped, save } from "../web/store.js";

const memory = (items = {}) => {
  const map = new Map(Object.entries(items));
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};
const profit = (saved, side = "a") => compute(saved, side).result.district.money.profit;
const holding = (saved, side = "a") => compute(saved, side).result.district.hold.days;
const man = (saved, side) => Math.round(profit(saved, side) / 1000) / 10;
const salary = (value) => (b) => { b.values.salary = value; };
const distance = (value) => (d) => { d.distance = value; };
const winch = (value) => (f) => { f.winchShare = value; };
const scenarioProfit = (saved, id) => computeRefs(saved, find(saved, "scenario", id)).result.district.money.profit;

// 同じ施業地・作業班・経営体を使う、自分のシナリオ2つ（A を複製して A2 を開き、A が相手）
function pair() {
  const saved = blankSaved();
  edit(saved, "district", distance(250));
  edit(saved, "crew", (c) => { c.workers.push("Z"); });
  edit(saved, "business", salary(4000000));
  const first = saved.selection.scenarioId;
  duplicate(saved, "scenario", first);
  return { saved, first };
}

test("保存して読み直すと同じ。読めない中身なら空の保存データ", () => {
  const storage = memory();
  const { saved } = pair();
  edit(saved, "method", winch(30));
  assert.equal(save(saved, storage), true);
  assert.deepEqual(load(storage), saved);
  for (const text of ["{壊れた", JSON.stringify({ format: "timber-production-cost", version: 2 }), JSON.stringify({ ...saved, scenarios: [{ id: "x", name: "x", districtId: "none" }] })]) {
    assert.deepEqual(load(memory({ "timber-production-cost:v5": text })), blankSaved());
  }
  assert.equal(save(saved, { setItem() { throw new Error("full"); } }), false);
});

test("例のシナリオを変えると、写した自分のシナリオだけが変わり、例と相手は変わらない", () => {
  const saved = blankSaved();
  setPartner(saved, { kind: "crew", id: "example-manual" });
  const example = profit(blankSaved());
  const { others } = edit(saved, "business", salary(5000000));
  assert.deepEqual(others, []);
  assert.equal(openScenario(saved).name, "シナリオ1");
  assert.deepEqual(saved.selection.partner, { kind: "crew", id: "example-manual" });
  assert.equal(scenarioProfit(saved, "example"), example);
  assert.equal(man(saved), 627.1);
});

test("値を変えると、同じものを使うほかのシナリオにも効く", () => {
  const { saved, first } = pair();
  for (const [target, change] of [["district", distance(400)], ["business", salary(5000000)], ["method", winch(30)]]) {
    const before = profit(saved);
    assert.deepEqual(edit(saved, target, change).others, [first], target);
    assert.notEqual(profit(saved), before, target);
    assert.equal(profit(saved), profit(saved, "b"), target);
  }
});

test("例の施業地を使う自分のシナリオは、値を変えると一緒に写しへ移り、名前だけの変更では移らない", () => {
  const saved = blankSaved();
  edit(saved, "business", salary(4000000));
  duplicate(saved, "scenario", saved.selection.scenarioId);
  const other = saved.selection.partner.id;
  const named = structuredClone(saved);
  rename(named, "district", "田中山");
  assert.equal(find(named, "scenario", other).districtId, "example");
  assert.equal(find(named, "district", openScenario(named).districtId).name, "田中山");
  assert.deepEqual(edit(saved, "district", distance(400)).others, [other]);
  assert.equal(find(saved, "scenario", other).districtId, openScenario(saved).districtId);
});

test("このシナリオだけにすると、ほかのシナリオは変える前に戻り、続けて変えても動かない", () => {
  for (const [target, change] of [["district", distance(400)], ["business", salary(5000000)], ["crew", (c) => { Object.assign(c.rows.find((r) => r.id === "fell"), { workers: ["A"], machines: ["chainsaw:1"] }); }], ["method", winch(30)]]) {
    const { saved, first } = pair();
    const base = structuredClone(saved);
    const before = profit(saved);
    const { kind } = edit(saved, target, change);
    const after = profit(saved);
    const out = split(saved, { kind, base });
    assert.equal(profit(out), after, target);
    assert.equal(scenarioProfit(out, first), before, target);
    edit(out, target, change);
    assert.equal(scenarioProfit(out, first), before, target);
    assert.ok(find(out, kind, openScenario(out)[refKey[kind]]).name.endsWith("（2）") || kind === "crew", target);
  }
});

test("続けて変えた値は、知らせが出る前まで戻して分ける。例から移ったシナリオは例に戻る", () => {
  const saved = blankSaved();
  edit(saved, "business", salary(4000000));
  duplicate(saved, "scenario", saved.selection.scenarioId);
  const other = saved.selection.partner.id;
  const base = structuredClone(saved);
  const before = profit(saved);
  edit(saved, "district", distance(300));
  edit(saved, "district", distance(500));
  const out = split(saved, { kind: "district", base });
  assert.equal(find(out, "scenario", other).districtId, "example");
  assert.equal(scenarioProfit(out, other), before);
  assert.equal(compute(out).input.district.distance, 500);
  assert.equal(out.districts.length, 1);
});

test("例の施業地と例の作業班の組には、作業方法を書き込まない", () => {
  const saved = blankSaved();
  edit(saved, "method", winch(30));
  assert.ok(Object.keys(saved.methods).every((key) => key !== "example|example-mechanical"));
  assert.equal(scenarioProfit(saved, "example"), profit(blankSaved()));
  assert.equal(man(saved), 611.2);
});

test("複製した直後は、コピーとコピー元の利益と日数が同じで、コピー元は変わらない", () => {
  const own = pair().saved;
  edit(own, "method", winch(30));
  for (const start of [blankSaved(), own]) {
    for (const kind of ["scenario", "district", "crew", "business"]) {
      const saved = structuredClone(start);
      const id = kind === "scenario" ? saved.selection.scenarioId : openScenario(saved)[refKey[kind]];
      const source = structuredClone(find(saved, kind, id));
      const [p, d] = [profit(saved), holding(saved)];
      duplicate(saved, kind, id);
      assert.deepEqual([profit(saved), holding(saved)], [p, d], kind);
      assert.deepEqual(find(saved, kind, id), source, kind);
      assert.notEqual(kind === "scenario" ? saved.selection.scenarioId : openScenario(saved)[refKey[kind]], id);
      if (kind === "scenario") assert.equal(profit(saved, "b"), p);
    }
  }
});

test("例を複製して給与を変えると相手は動かず、そろえると同じ経営体を使う", () => {
  const saved = blankSaved();
  duplicate(saved, "scenario", "example");
  edit(saved, "business", salary(5000000));
  assert.deepEqual([man(saved, "a"), man(saved, "b")], [627.1, 703.1]);
  align(saved, "business");
  assert.deepEqual([man(saved, "a"), man(saved, "b")], [627.1, 627.1]);
  assert.ok(!isExample(saved.selection.partner.id), "例は書き換えず、写しを相手にする");
  assert.equal(scenarioProfit(saved, "example"), profit(blankSaved()));
});

test("班を替えて比べると作業方法は標準値になり、そろえると A の値になる", () => {
  const saved = blankSaved();
  edit(saved, "method", winch(30));
  setPartner(saved, { kind: "crew", id: "example-manual" });
  assert.deepEqual([man(saved, "a"), man(saved, "b")], [611.2, 627.1]);
  align(saved, "method");
  assert.deepEqual([man(saved, "a"), man(saved, "b")], [611.2, 597.8]);
  // A が空欄なら B も空欄に戻す
  edit(saved, "method", (f) => { delete f.winchShare; });
  align(saved, "method");
  assert.equal(compute(saved, "b").input.district.field.winchShare, 0.1);
});

test("施業地を替えた相手の作業方法をそろえても、A の結果は変わらない", () => {
  const saved = blankSaved();
  edit(saved, "district", distance(300));
  edit(saved, "method", winch(30));
  setPartner(saved, { kind: "district", id: "example" });
  const before = profit(saved);
  align(saved, "method");
  assert.equal(profit(saved), before);
  assert.equal(compute(saved, "b").input.district.field.winchShare, 0.3);
  assert.equal(scenarioProfit(saved, "example"), profit(blankSaved()));
});

test("そろえた組をほかのシナリオも使っていたら一緒に変わり、B だけにすると戻る", () => {
  const saved = blankSaved();
  edit(saved, "district", distance(300));
  duplicate(saved, "crew", "example-manual");
  const manual = openScenario(saved).crewId;
  const other = saved.selection.scenarioId;
  duplicate(saved, "scenario", other);
  choose(saved, "crew", "example-mechanical");
  edit(saved, "method", winch(30));
  setPartner(saved, { kind: "crew", id: manual });
  const base = structuredClone(saved);
  const before = scenarioProfit(saved, other);
  const { kind, others } = align(saved, "method");
  assert.deepEqual([kind, others], ["crew", [other]]);
  assert.equal(profit(saved, "b"), scenarioProfit(saved, other));
  const out = split(saved, { kind, side: "b", base });
  assert.equal(scenarioProfit(out, other), before);
  assert.deepEqual([profit(out, "a"), profit(out, "b")], [profit(saved, "a"), profit(saved, "b")]);
});

test("相手は、開いているものと同じになったら空になり、入れ替えると A と B が逆になる", () => {
  const saved = blankSaved();
  setPartner(saved, { kind: "crew", id: "example-manual" });
  const [a, b] = [profit(saved, "a"), profit(saved, "b")];
  swap(saved);
  assert.deepEqual([profit(saved, "a"), profit(saved, "b")], [b, a]);
  choose(saved, "crew", "example-mechanical");
  assert.equal(saved.selection.partner, null);
  const two = pair().saved;
  const { scenarioId, partner } = two.selection;
  swap(two);
  assert.deepEqual(two.selection, { scenarioId: partner.id, partner: { kind: "scenario", id: scenarioId } });
  choose(two, "scenario", scenarioId);
  assert.equal(two.selection.partner, null);
});

test("使っているものを削除すると、使うシナリオと組の作業方法も消え、相手だけが使うものは使用中と数えない", () => {
  const { saved } = pair();
  edit(saved, "method", winch(30));
  const { districtId } = openScenario(saved);
  remove(saved, "district", districtId);
  assert.deepEqual([saved.scenarios, saved.districts, saved.methods], [[], [], {}]);
  assert.deepEqual(saved.selection, blankSaved().selection);
  assert.equal(saved.crews.length, 1, "ほかの種類は残す");

  const { saved: next, first: rest } = pair();
  remove(next, "scenario", next.selection.scenarioId);
  assert.equal(next.selection.scenarioId, rest, "残った相手のシナリオを開く");
  assert.equal(next.districts.length, 1, "シナリオだけを消しても、施業地は残す");
  duplicate(next, "crew", openScenario(next).crewId);
  const spare = openScenario(next).crewId;
  choose(next, "crew", "example-manual");
  setPartner(next, { kind: "crew", id: spare });
  remove(next, "crew", spare);
  assert.equal(next.scenarios.length, 1);
  assert.equal(next.selection.partner, null);
});

test("新規のシナリオは、開いているシナリオの経営体を引き継ぐ", () => {
  const { saved } = pair();
  const { businessId } = openScenario(saved);
  create(saved, "scenario");
  assert.equal(openScenario(saved).businessId, businessId);
  assert.equal(openScenario(saved).districtId, "example");
  for (const [kind, name] of [["crew", "名称未設定の作業班"], ["district", "名称未設定の施業地（2）"], ["business", "名称未設定の経営体（2）"], ["scenario", "シナリオ4"]]) {
    create(saved, kind);
    const now = openScenario(saved);
    assert.equal(kind === "scenario" ? now.name : find(saved, kind, now[refKey[kind]]).name, name);
  }
});

test("同じ名前には（2）（3）を付ける", () => {
  assert.equal(uniqueName("シナリオ", []), "シナリオ（2）");
  assert.equal(uniqueName("シナリオ（2）", ["シナリオ（2）"]), "シナリオ（3）");
});

// ---- ファイル ----

test("エクスポートしてインポートすると同じ利益になり、2回インポートしても互いに独立している", () => {
  const { saved: from } = pair();
  edit(from, "method", winch(30));
  setPartner(from, { kind: "crew", id: "example-manual" });
  const expected = [profit(from, "a"), profit(from, "b")];
  const to = blankSaved();
  edit(to, "business", salary(6000000));
  const mine = to.selection.scenarioId;
  const myProfit = profit(to);
  for (let i = 0; i < 2; i += 1) {
    assert.deepEqual(importFile(to, structuredClone(exportFile(from))).errors, []);
    assert.deepEqual([profit(to, "a"), profit(to, "b")], expected);
  }
  const second = to.selection.scenarioId;
  const firstCopy = to.scenarios.find((s) => s.id !== mine && s.id !== second && s.crewId !== openScenario(to).crewId).id;
  edit(to, "method", winch(50));
  assert.equal(scenarioProfit(to, firstCopy), expected[0]);
  assert.equal(scenarioProfit(to, mine), myProfit, "今あるものは変わらない");
  assert.equal(new Set(to.scenarios.map((s) => s.name)).size, to.scenarios.length);
});

test("例の経営体を使うファイルは例の経営体で、経営体を除いたファイルは今の経営体で計算する", () => {
  const from = blankSaved();
  edit(from, "district", distance(300));
  const expected = profit(from);
  const to = blankSaved();
  edit(to, "business", salary(4000000));
  const { businessId } = openScenario(to);
  const all = structuredClone(to);
  assert.equal(importFile(all, exportFile(from)).noBusiness, false);
  assert.equal(profit(all), expected);
  // 前の版で「経営体を除いて」出したファイル
  const without = { ...exportFile(from), businesses: [], includesBusiness: false };
  assert.equal(importFile(to, without).noBusiness, true);
  assert.equal(openScenario(to).businessId, businessId);
});

test("シナリオ1つのファイルには使っているものと作業方法だけが入り、別のブラウザでも同じ利益になる", () => {
  const { saved: from } = pair();
  edit(from, "method", winch(30));
  duplicate(from, "district", openScenario(from).districtId); // 別の施業地を使わせ、元の施業地はほかのシナリオに残す
  const a = openScenario(from);
  const target = { kind: "scenario", id: a.id };
  const file = JSON.parse(JSON.stringify(exportFile(from, target)));
  assert.deepEqual([file.scenarios, file.districts, file.crews, file.businesses].map((x) => x.length), [1, 1, 1, 1]);
  assert.deepEqual(includedIn(from, target).map(({ item }) => item.id), [a.districtId, a.crewId, a.businessId]);
  const to = blankSaved();
  const { errors, counts } = importFile(to, file);
  assert.deepEqual([errors, counts], [[], { scenario: 1, district: 1, crew: 1, business: 1 }]);
  assert.equal(profit(to), profit(from));
  assert.equal(to.selection.partner, null);
  choose(from, "business", "example");
  assert.ok(!JSON.stringify(exportFile(from, target)).includes("4000000"), "経営体を例に替えれば、会社の値は入らない");
});

test("施業地・作業班・経営体だけのファイルは一覧に加わるだけで、開いているシナリオは選ぶまで変わらない", () => {
  const from = blankSaved();
  edit(from, "district", distance(400));
  edit(from, "business", salary(5000000));
  edit(from, "crew", (c) => { c.workers = [...planWorkers(c), "Z"]; });
  const own = openScenario(from);
  for (const kind of ["district", "crew", "business"]) {
    const { saved: to } = pair();
    const before = [structuredClone(to.selection), profit(to), listOf(to, kind).length];
    const result = importFile(to, exportFile(from, { kind, id: own[`${kind}Id`] }));
    assert.deepEqual([result.errors, result.noBusiness], [[], false]);
    assert.deepEqual([to.selection, profit(to), listOf(to, kind).length], [before[0], before[1], before[2] + 1], kind);
    const key = { district: "districts", crew: "crews", business: "businesses" }[kind];
    choose(to, kind, to[key].at(-1).id);
    if (kind !== "crew") assert.notEqual(profit(to), before[1], kind);
  }
});

test("すべてのファイルには、どのシナリオも使っていないものも入る", () => {
  const from = blankSaved();
  edit(from, "district", distance(300));
  const unused = openScenario(from).districtId;
  choose(from, "district", "example");
  const to = blankSaved();
  importFile(to, exportFile(from));
  assert.ok(from.districts.some((d) => d.id === unused));
  assert.equal(to.districts.length, from.districts.length);
});

test("壊れたファイルや、HTML になる文字を含むファイルは読まず、今の保存データを変えない", () => {
  const { saved: from } = pair();
  edit(from, "method", winch(30));
  const good = exportFile(from);
  const change = (fn) => { const file = structuredClone(good); fn(file); return file; };
  const to = blankSaved();
  const before = structuredClone(to);
  for (const file of [null, { format: "other" }, change((f) => { f.scenarios.push(null); }), change((f) => { delete f.districts; }), change((f) => { delete f.crews[0].rows; }),
    change((f) => { f.crews[0].rows[1].machines = ["<img src=x onerror=alert(1)>:1"]; }), change((f) => { f.businesses[0].values = { machines: { "<b>": {} } }; }),
    change((f) => { f.scenarios[0].crewId = "none"; }), change((f) => { f.crews.push(f.crews[0]); }), change((f) => { f.methods = { "example|example-tower": {} }; }),
    change((f) => { f.methods = { "none|none": {} }; }), change((f) => { f.selection.partner = { kind: "none", id: "x" }; })]) {
    assert.equal(importFile(to, file).errors.length, 1);
    assert.deepEqual(to, before);
  }
  assert.deepEqual(importFile(to, { format: "other" }).errors, [{ id: "notSavedData", values: {} }]);
  assert.deepEqual(importFile(to, change((f) => { f.scenarios[0].name = "A & B <案>"; })).errors, [], "名前には使える");
  assert.deepEqual(importFile(to, change((f) => { f.districts[0].species.sugi.ratios = { A: 90, B: 90, C: 0 }; })).errors, [], "入力の誤りは、開いてから直せる");
});

// ---- 前の版からの引き継ぎ ----

const v4 = (changes) => ({ format: "timber-production-cost", version: 4, calcVersion: "2026-12-25.4", business: {}, districts: [], plans: [],
  adjustments: { k: {} }, selection: { planId: "example-mechanical", baseId: null }, ...changes });
const oldResult = (file, id) => {
  const base = exampleSaved();
  const up = upgradeSaved(file);
  const { district } = calculateSaved({ ...up, districts: [...base.districts, ...up.districts], plans: [...up.plans, ...base.plans] }, id);
  return district ? [district.money.profit, district.hold.days] : null;
};

test("v4 を開いても、選んでいた2つのシナリオの利益と日数は変わらず、元の保存先は残る", () => {
  const example = exampleSaved();
  const district = { ...structuredClone(example.districts[0]), id: "d1", name: "例の施業地（2）", example: false, distance: 350, field: { winchShare: 25, direction: "uphill" } };
  const plan = { ...structuredClone(example.plans[0]), id: "p1", name: "シナリオ1", districtId: "d1" };
  const changed = { ...structuredClone(example.plans[1]), id: "p2", name: "手造材の案", districtId: "d1" };
  Object.assign(changed.rows.find((r) => r.id === "fell"), { workers: ["A"], machines: ["chainsaw:1"] });
  const solo = { ...structuredClone(district), id: "d2", name: "田中山", field: { soloWinch: { source: "input", daily: 20, evidence: "手元の記録" } } };
  const soloPlan = { ...structuredClone(plan), id: "p3", name: "ひとり", districtId: "d2" };
  const bodies = { districts: [district, solo], plans: [plan, changed, soloPlan], business: { salary: 4000000 }, adjustments: { k: { fell: 0.9 } } };
  const files = [["p1", "p2"], ["p3", "example-manual"], ["example-tower", "example-mechanical"]].map(([planId, baseId]) => v4({ ...bodies, selection: { planId, baseId } }));
  files.push(v4({ selection: { planId: "example-manual", baseId: "example-mechanical" } }), v4({ business: { salary: 4000000 }, selection: { planId: "example-manual", baseId: "example-swing" } }),
    { ...JSON.parse(readFileSync(new URL("../examples/example-plans.json", import.meta.url), "utf8")) });
  for (const file of files) {
    if (file.version !== 4) continue;
    const text = JSON.stringify(file);
    const storage = memory({ "timber-production-cost:v4": text });
    const saved = load(storage);
    const { planId, baseId } = file.selection;
    assert.deepEqual([profit(saved), holding(saved)], oldResult(file, planId), planId);
    if (baseId) assert.deepEqual([profit(saved, "b"), holding(saved, "b")], oldResult(file, baseId), baseId);
    save(saved, storage);
    assert.equal(storage.getItem("timber-production-cost:v4"), text);
    assert.deepEqual(load(storage), saved);
    const to = blankSaved();
    assert.deepEqual(importFile(to, file).errors, []);
    // 印の無いファイルは、経営体の中身が無ければ今の経営体（ここでは例）を使うので、結果は同じになる
    assert.deepEqual([profit(to), holding(to)], oldResult(file, planId), planId);
  }
  const saved = fromV4(files[0]);
  assert.deepEqual(saved.districts.map((d) => d.name), ["名称未設定の施業地", "田中山"], "2つのシナリオが使う");
  assert.equal(saved.scenarios[0].crewId, "example-mechanical", "割り当てがテンプレートのままなら例の作業班を使う");
  assert.equal(saved.crews.length, 1);
  assert.deepEqual(load(memory({ "timber-production-cost:v4": JSON.stringify(v4({})) })), { ...blankSaved(), calcVersion: "2026-12-25.4" });
});

test("作業道の開設延長を ha あたりに直せないときだけ、引き継ぎとインポートで知らせる", () => {
  for (const [business, dropped] of [[{ annualRoadLength: 1000 }, true], [{ annualRoadLength: 1000, annualArea: 40 }, false], [{ salary: 4000000 }, false]]) {
    const storage = memory({ "timber-production-cost:v4": JSON.stringify(v4({ business })) });
    assert.equal(loadsRoadDropped(storage), dropped);
    assert.equal(load(storage).businesses[0]?.values.roadLengthPerHectare, business.annualArea ? 25 : undefined);
    assert.equal(importFile(blankSaved(), v4({ business })).roadDropped, dropped);
  }
  assert.equal(loadsRoadDropped(memory()), false);
});

test("前の版が自動で付けた施業地の名前は、1つのシナリオだけが使えばその名前に、2つ以上なら名称未設定にし、利用者が付けた名前は残す", () => {
  const district = (id, name) => ({ ...structuredClone(exampleSaved().districts[0]), id, name });
  const plan = (id, name, districtId) => ({ ...structuredClone(exampleSaved().plans[0]), id, name, districtId });
  const saved = fromV4(v4({ districts: [district("d1", "例の団地（2）"), district("d2", "例の施業地（3）"), district("d3", "北山")],
    plans: [plan("p1", "シナリオ1", "d1"), plan("p2", "シナリオ2", "d2"), plan("p3", "シナリオ3", "d3")] }));
  assert.deepEqual(saved.districts.map((d) => d.name), ["シナリオ1の施業地", "シナリオ2の施業地", "北山"]);
  const shared = fromV4(v4({ districts: [district("d1", "例の団地（2）"), district("d2", "例の施業地（3）"), district("d3", "北山")],
    plans: [plan("p1", "機械造材", "d1"), plan("p2", "手造材", "d1"), plan("p3", "案1", "d3"), plan("p4", "案2", "d3")] }));
  assert.deepEqual(shared.districts.map((d) => d.name), ["名称未設定の施業地", "名称未設定の施業地（2）", "北山"]);
});

test("すべて消した後は空の v5 が残り、前の版のデータは戻らない", () => {
  const storage = memory({ "timber-production-cost:v4": JSON.stringify(v4({ business: { salary: 4000000 } })) });
  assert.equal(load(storage).businesses.length, 1);
  save(blankSaved(), storage);
  assert.deepEqual(load(storage), blankSaved());
});

test("v3 の保存データは、直径・樹高・構成比を1組にして開き、元の保存先は残す", () => {
  const old = JSON.stringify({ format: "timber-production-cost", version: 3, calcVersion: "2026-12-21", business: {},
    districts: [{ id: "d1", name: "施業地1", species: {
      sugi: { standing: 750, dbh: 30, height: null, ratios: null, prices: null },
      hinoki: { standing: 250, dbh: null, height: null, ratios: { A: 10, B: 10, C: 10 }, prices: null } }, standingTotal: null }],
    plans: [], adjustments: { k: {} }, selection: { planId: "example-mechanical", baseId: null } });
  const storage = memory({ "timber-production-cost:v3": old });
  assert.equal(loadsOld(storage), true);
  const saved = load(storage);
  const d = saved.districts[0];
  assert.deepEqual([saved.version, d.standingTotal, d.sugiShare, d.dbh, d.height], [5, 1000, 75, 27.4, null]);
  assert.deepEqual(d.species.hinoki.ratios, { A: 10, B: 10, C: 10 });
  save(saved, storage);
  assert.equal(storage.getItem("timber-production-cost:v3"), old);
  assert.equal(loadsOld(storage), false);
});

// 前の版は、経営体の単価か比率を1樹種だけ変えると画面が止まり、そのままブラウザに残った。その保存データも開けるようにする。
test("v3 で経営体の単価・比率が1樹種だけでも、残りは標準値で計算する", () => {
  const saved = load(memory({ "timber-production-cost:v3": JSON.stringify({ format: "timber-production-cost", version: 3, calcVersion: "2026-12-21",
    business: { prices: { hinoki: { A: 18000 } }, ratios: { hinoki: { A: 35, B: 30, C: 15 } } },
    districts: [], plans: [], adjustments: { k: {} }, selection: { planId: "example-mechanical", baseId: "example-manual" } }) }));
  for (const side of ["a", "b"]) {
    const { errors, input, result } = compute(saved, side);
    assert.deepEqual(errors, []);
    assert.deepEqual([input.business.prices.hinoki.A, input.business.prices.sugi.A], [18000, 15000]);
    assert.ok(Number.isFinite(result.district.money.profit));
  }
});

test("v3 で直径・樹高が空欄、合計材積だけの施業地は、空欄のまま合計を引き継ぐ", () => {
  const d = upgradeSaved({ format: "timber-production-cost", version: 3,
    districts: [{ id: "d1", standingTotal: 600, species: { sugi: {}, hinoki: {} } }], plans: [] }).districts[0];
  assert.deepEqual([d.standingTotal, d.sugiShare, d.dbh, d.height], [600, null, null, null]);
});
// 材積で重み付けした平均だと、太さが大きく違うときに本数が半分ほどになり、日数が短く出る。
test("v3 で樹種の太さが違っても、1組にまとめた木で総本数が変わらない", () => {
  const stems = (volume, dbh, height) => volume / treeVolume("sugi", { dbh, height });
  for (const [sugi, hinoki] of [[[500, 40, 26], [500, 18, 15]], [[100, 18, 14], [900, 40, 24]], [[300, 30, 22], [700, 24, 20]], [[500, 20, 28], [500, 22, 12]]]) {
    const tree = ([standing, dbh, height]) => ({ standing, dbh, height });
    const d = upgradeSaved({ format: "timber-production-cost", version: 3,
      districts: [{ id: "d1", species: { sugi: tree(sugi), hinoki: tree(hinoki) } }], plans: [] }).districts[0];
    const before = stems(...sugi) + stems(...hinoki);
    // 直径・樹高を小数1桁に丸めるので、1% まで許す
    assert.ok(Math.abs(stems(d.standingTotal, d.dbh, d.height) / before - 1) < 0.01, `${d.dbh} cm・${d.height} m`);
  }
});
test("v3 で1樹種だけの施業地は、入れた直径・樹高のまま", () => {
  const d = upgradeSaved({ format: "timber-production-cost", version: 3,
    districts: [{ id: "d1", species: { sugi: { standing: 0, dbh: 40, height: 26 }, hinoki: { standing: 800, dbh: 21.8, height: 20 } } }], plans: [] }).districts[0];
  assert.deepEqual([d.standingTotal, d.sugiShare, d.dbh, d.height], [800, 0, 21.8, 20]);
});

// 前の版で書かれていない条件は、前の版の標準値で計算していた。今の標準値に変わると、開いただけで利益が動く。
test("v3 で書かれていない補助と1樹種だけの直径・樹高は、v3 の標準値で引き継ぐ", () => {
  const upgrade = (district) => upgradeSaved({ format: "timber-production-cost", version: 3, districts: [{ id: "d1", ...district }], plans: [] }).districts[0];
  const sugi = { sugi: { standing: 1000 }, hinoki: { standing: 0 } };
  const hinoki = { sugi: {}, hinoki: { standing: 1000 } };
  const of = (d) => [d.dbh, d.height];
  assert.deepEqual(of(upgrade({ species: sugi })), [28, 21]);
  assert.deepEqual(of(upgrade({ species: hinoki })), [22.4, 21]);
  assert.deepEqual([upgrade({ species: sugi }).subsidy.roadEligible, upgrade({ species: sugi }).subsidy.thinningEligible], [false, false]);
  assert.equal(upgrade({ species: sugi, subsidy: { roadEligible: true } }).subsidy.roadEligible, true);
  assert.equal(upgrade({ species: sugi, field: { direction: "mixed" } }).field.uphillShare, 50);
});

test("前の保存データのフォワーダの値は、シナリオA が空欄ならほかのシナリオの値を使わない", () => {
  const carry = [{ id: "carry", workers: ["A"], machines: ["forwarder-4t:1"] }];
  const saved = { format: "timber-production-cost", version: 4, business: {},
    districts: [{ id: "a", field: {} }, { id: "b", field: { forwarderCondition: "mie", forwarderLoad: 2 } }],
    plans: [{ id: "pa", districtId: "a", rows: carry }, { id: "pb", districtId: "b", rows: carry }] };
  const at = (planId) => upgradeSaved({ ...saved, selection: { planId, baseId: null } }).business.forwarder;
  assert.deepEqual(at("pa"), { loads: {} });
  assert.deepEqual(at("pb"), { condition: "mie", loads: { "forwarder-4t": 2 } });
  assert.deepEqual(at("example-mechanical"), { condition: "mie", loads: { "forwarder-4t": 2 } });
});
