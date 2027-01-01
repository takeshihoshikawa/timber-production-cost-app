// 保存データ（web/store.js・web/upgrade.js）と、一覧の操作・試算・比較（web/objects.js）。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { calculateSaved, exampleSaved, planWorkers, treeVolume, upgradeSaved } from "../src/model/index.js";
import { computeRefs, computeTrial } from "../web/compute.js";
import {
  add, addScenario, chooseRef, create, duplicate, edit, emptyTrial, find, keepSelection, kinds, listOf, matching, open, refKey, refsOf, remove, rename, uniqueName, usersOf,
} from "../web/objects.js";
import { blankSaved, exportFile, importFile, includedIn, load, save } from "../web/store.js";
import { blankV5, fromV4 } from "../web/upgrade.js";

const memory = (items = {}) => {
  const map = new Map(Object.entries(items));
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};
const values = (c) => [c.result.district.money.profit, c.result.district.hold.days];
const trial = (saved) => values(computeTrial(saved));
const scenario = (saved, id) => values(computeRefs(saved, find(saved, "scenario", id)));
const man = ([profit]) => Math.round(profit / 1000) / 10;
const salary = (value) => (b) => { b.values.salary = value; };
const distance = (value) => (d) => { d.distance = value; };
const winch = (value) => (d) => { d.field = { ...d.field, winchShare: value }; };
// 試算が使っているものを書き換える
const editTrial = (saved, kind, change) => edit(saved, kind, saved.trial[refKey[kind]], change);

// 何もない所から、テンプレートの班でシナリオを1つ作る
function started(template = "mechanical") {
  const saved = blankSaved();
  return { saved, first: addScenario(saved, template) };
}
// 同じ施業地・作業班・経営体を使うシナリオ2つ。既定と違う値を入れておく
function pair() {
  const { saved, first } = started();
  editTrial(saved, "district", distance(250));
  editTrial(saved, "crew", (c) => { c.workers.push("Z"); });
  editTrial(saved, "business", salary(4000000));
  return { saved, first, second: duplicate(saved, "scenario", first) };
}

test("保存して読み直すと同じ。読めない中身なら空の保存データ", () => {
  const storage = memory();
  const { saved, first } = pair();
  editTrial(saved, "district", winch(30));
  saved.compare = [first, null];
  assert.equal(save(saved, storage), true);
  const read = load(storage);
  assert.deepEqual([read.saved, read.upgraded], [saved, false]);
  for (const change of [{ scenarios: [{ id: "x", name: "x", districtId: "none" }] }, { trial: {} }, { trial: { ...emptyTrial(), crewId: "none" } }, { compare: [first] }, { compare: ["none", null] }, { version: 2 }]) {
    assert.deepEqual(load(memory({ "timber-production-cost:v6": JSON.stringify({ ...saved, ...change }) })).saved, blankSaved());
  }
  assert.deepEqual(load(memory({ "timber-production-cost:v6": "{壊れた" })).saved, blankSaved());
  assert.equal(save(saved, { setItem() { throw new Error("full"); } }), false);
});

// ---- 試算 ----

test("初めは空で、シナリオからでも作業班からでも、テンプレートを1つ選ぶと結果が出る", () => {
  const names = (saved) => ["scenario", ...kinds].map((kind) => listOf(saved, kind).map((x) => x.name));
  const made = ["名称未設定の施業地", "車両系・機械造材", "名称未設定の経営体"].map((x) => [x]);
  const { saved } = started();
  assert.deepEqual([computeTrial(blankSaved()), names(saved), man(trial(saved)), trial(saved)[1].toFixed(1)], [null, [["シナリオ1"], ...made], 703.1, "24.5"]);
  const crewFirst = blankSaved();
  add(crewFirst, "crew", "mechanical");
  assert.deepEqual([names(crewFirst), man(trial(crewFirst)), matching(crewFirst)], [[[], ...made], 703.1, null]);
  // シナリオは今の試算の3つを使うので、結果は変わらず、作業班も増えない
  const id = addScenario(crewFirst);
  assert.deepEqual([names(crewFirst), man(trial(crewFirst)), matching(crewFirst).id], [[["シナリオ1"], ...made], 703.1, id]);
  // 施業地だけでは、作業班がないので結果は出ない
  const districtOnly = blankSaved();
  add(districtOnly, "district");
  assert.deepEqual([computeTrial(districtOnly), districtOnly.crews, districtOnly.businesses], [null, [], []]);
});

test("試算の空の枠は、作業班かシナリオを作るときに、最後に作ったもので埋める", () => {
  const saved = blankSaved();
  create(saved, "district");
  const [district, business] = [create(saved, "district"), create(saved, "business")];
  edit(saved, "business", business, salary(5000000));
  add(saved, "crew");
  assert.deepEqual([saved.trial.districtId, saved.trial.businessId, saved.crews[0].name], [district, business, "名称未設定の作業班"]);
  const { result, errors } = computeTrial(saved);
  assert.deepEqual([result, errors[0].id], [null, "processMissing"], "空の作業班では、計算できない理由を返す");
});

test("施業地・作業班・経営体を開くと試算のその1つだけが、シナリオを開くと3つとも替わり、シナリオの中身は変わらない", () => {
  const { saved, first } = started();
  const scenarios = structuredClone(saved.scenarios);
  for (const kind of kinds) {
    const before = { ...saved.trial };
    const id = add(saved, kind, kind === "crew" ? "manual" : null);
    assert.deepEqual(saved.trial, { ...before, [refKey[kind]]: id }, kind);
  }
  assert.deepEqual([saved.scenarios, man(trial(saved)), matching(saved)], [scenarios, 627.1, null]);
  open(saved, "scenario", first);
  assert.deepEqual([man(trial(saved)), matching(saved).id], [703.1, first]);
});

test("3つが同じシナリオが2つ以上あれば、最後に開いたものを、なければ一番上のものを、開いているシナリオとする", () => {
  const { saved, first, second } = pair();
  assert.deepEqual([null, first, second, "none"].map((id) => matching(saved, id).id), [first, first, second, first]);
});

test("どのシナリオも使っていない作業班を直すと、試算だけが変わる", () => {
  const { saved, first } = started();
  add(saved, "crew", "manual");
  const [before, mine] = [trial(saved), scenario(saved, first)];
  editTrial(saved, "crew", (c) => { c.rows.find((r) => r.id === "carry").machines = ["forwarder-6t:1"]; });
  assert.notDeepEqual(trial(saved), before);
  assert.deepEqual(scenario(saved, first), mine);
});

test("作業方法は施業地の値なので、班を替えても引き継がれ、同じ施業地を使うシナリオの全部に効く", () => {
  const { saved, first } = started();
  editTrial(saved, "district", winch(30));
  assert.equal(man(scenario(saved, first)), 611.2);
  add(saved, "crew", "manual");
  assert.equal(man(trial(saved)), 597.8);
  for (const [template, blank, filled] of [["tower", 381.3, 374.2], ["swing", 843.2, 843.6]]) {
    add(saved, "crew", template);
    assert.equal(man(trial(saved)), blank, "空欄なら、班の機種の標準値");
    editTrial(saved, "district", (d) => { d.field.cableDistance = 100; });
    assert.equal(man(trial(saved)), filled);
    editTrial(saved, "district", (d) => { delete d.field.cableDistance; });
  }
});

// ---- 一覧の操作 ----

test("値を変えると、同じものを使うシナリオの全部に効く", () => {
  const { saved, first, second } = pair();
  for (const [kind, change] of [["district", distance(400)], ["business", salary(5000000)], ["district", winch(30)]]) {
    const before = scenario(saved, first);
    assert.deepEqual(usersOf(saved, kind, saved.trial[refKey[kind]]).map((s) => s.id), [first, second]);
    editTrial(saved, kind, change);
    assert.notDeepEqual(scenario(saved, first), before, kind);
    assert.deepEqual(scenario(saved, first), scenario(saved, second), kind);
  }
});

test("複製した直後は、コピーとコピー元が一致し、写しを直してもコピー元とそのシナリオは変わらない", () => {
  const own = pair().saved;
  editTrial(own, "district", winch(30));
  const change = { district: distance(900), crew: (c) => { c.rows.find((r) => r.id === "carry").machines = ["forwarder-6t:1"]; }, business: salary(9000000) };
  for (const start of [started().saved, own]) {
    for (const kind of ["scenario", ...kinds]) {
      const saved = structuredClone(start);
      const { id: first } = saved.scenarios[0];
      const id = kind === "scenario" ? first : saved.trial[refKey[kind]];
      const source = structuredClone(find(saved, kind, id));
      const before = trial(saved);
      const copy = duplicate(saved, kind, id);
      assert.notEqual(copy, id);
      assert.deepEqual(trial(saved), before, `${kind}：写しを開いても結果は同じ`);
      if (kind === "scenario") assert.deepEqual(scenario(saved, copy), before);
      else {
        assert.equal(saved.trial[refKey[kind]], copy);
        edit(saved, kind, copy, change[kind]);
        assert.notDeepEqual(trial(saved), before, kind);
      }
      assert.deepEqual([find(saved, kind, id), scenario(saved, first)], [source, before], kind);
    }
  }
});

test("シナリオを複製して作業班を選び替えると、元は変わらず、班だけが違う", () => {
  const { saved, first } = started();
  const copy = duplicate(saved, "scenario", first);
  chooseRef(saved, copy, "crew", create(saved, "crew", "manual"));
  assert.deepEqual([first, copy].map((id) => man(scenario(saved, id))), [703.1, 627.1]);
  assert.deepEqual([saved.districts.length, saved.businesses.length], [1, 1]);
});

test("シナリオは複製しても通し番号、ほかの複製は元の名前に番号を付ける", () => {
  const { saved, first, second } = pair();
  rename(saved, "scenario", first, "機械造材");
  rename(saved, "scenario", second, "手造材");
  assert.equal(find(saved, "scenario", addScenario(saved)).name, "シナリオ1");
  assert.equal(find(saved, "scenario", duplicate(saved, "scenario", first)).name, "シナリオ2");
  assert.equal(find(saved, "crew", duplicate(saved, "crew", saved.trial.crewId)).name, "車両系・機械造材（2）");
  assert.equal(find(saved, "crew", add(saved, "crew", "mechanical")).name, "車両系・機械造材（3）");
  assert.equal(find(saved, "district", add(saved, "district")).name, "名称未設定の施業地（2）");
  assert.equal(uniqueName("シナリオ", []), "シナリオ（2）");
  assert.equal(uniqueName("シナリオ（2）", ["シナリオ（2）"]), "シナリオ（3）");
});

test("使っているものを削除すると使うシナリオも消え、試算と比較のその枠だけが空になる", () => {
  const { saved, first, second } = pair();
  const other = add(saved, "crew", "manual");
  const third = addScenario(saved);
  saved.compare = [third, second];
  const before = { ...saved.trial };
  remove(saved, "crew", other);
  assert.deepEqual([saved.scenarios.map((s) => s.id), saved.trial, saved.compare], [[first, second], { ...before, crewId: null }, [null, second]]);
  open(saved, "scenario", first);
  const now = trial(saved);
  remove(saved, "scenario", first);
  assert.deepEqual([trial(saved), saved.districts.length, saved.crews.length], [now, 1, 1], "シナリオだけを消しても、試算と使っていたものは残る");
});

test("元に戻しても試算と比較は今のもののまま。使うものが無くなった枠と空の枠だけ、戻した先のものにする", () => {
  const { saved, first, second } = pair();
  saved.compare = [first, second];
  const before = structuredClone(saved);
  const undo = (now) => keepSelection(structuredClone(before), now);
  // 作ったものが無くなる枠は、前に使っていたものへ戻す
  const created = structuredClone(saved);
  add(created, "crew", "manual");
  assert.deepEqual(undo(created).trial, before.trial);
  // 削除で空になった枠は、元のものを入れ直す
  const removed = structuredClone(saved);
  remove(removed, "district", removed.trial.districtId);
  assert.deepEqual([removed.compare, undo(removed).trial, undo(removed).compare], [[null, null], before.trial, before.compare]);
  // 両方にあるものを開いていたら、そのまま
  const both = structuredClone(before);
  const crew = create(both, "crew", "tower");
  const moved = structuredClone(both);
  open(moved, "crew", crew);
  moved.compare = [second, first];
  const kept = keepSelection(structuredClone(both), moved);
  assert.deepEqual([kept.trial.crewId, kept.compare], [crew, [second, first]]);
});

// ---- ファイル ----

test("エクスポートしてインポートすると同じ利益になり、2回インポートしても互いに独立している", () => {
  const { saved: from, first } = pair();
  editTrial(from, "district", winch(30));
  add(from, "crew", "manual");
  const third = addScenario(from);
  from.compare = [third, first];
  const expected = from.scenarios.map((s) => scenario(from, s.id));
  const { saved: to, first: mine } = started();
  editTrial(to, "business", salary(6000000));
  const [myTrial, mine1] = [trial(to), scenario(to, mine)];
  for (let i = 0; i < 2; i += 1) assert.deepEqual(importFile(to, structuredClone(exportFile(from))).errors, []);
  const results = () => to.scenarios.slice(1).map((s) => scenario(to, s.id));
  assert.deepEqual(results(), [...expected, ...expected]);
  assert.deepEqual(trial(to), myTrial, "試算があれば変えない");
  assert.ok(to.compare.every(Boolean) && to.scenarios.findIndex((s) => s.id === to.compare[0]) === 3, "比較は空だったので、1回目のファイルのものを載せ、2回目では変えない");
  open(to, "scenario", to.scenarios.at(-1).id);
  editTrial(to, "district", winch(50));
  assert.deepEqual([results().slice(0, 3), scenario(to, mine)], [expected, mine1]);
  assert.equal(new Set(to.scenarios.map((s) => s.name)).size, to.scenarios.length);
});

test("試算が空ならファイルの試算と比較を使うので、すぐ同じ結果が出る", () => {
  const { saved: from, first, second } = pair();
  add(from, "crew", "manual");
  from.compare = [second, first];
  const to = blankSaved();
  importFile(to, JSON.parse(JSON.stringify(exportFile(from))));
  assert.deepEqual([trial(to), to.compare.map((id) => scenario(to, id))], [trial(from), from.compare.map((id) => scenario(from, id))]);
  assert.equal(to.crews.length, from.crews.length, "どのシナリオも使っていない作業班も入る");
});

test("シナリオ1つのファイルには使っているものだけが入り、別のブラウザでもすぐ同じ結果になる", () => {
  const { saved: from, first } = pair();
  const id = duplicate(from, "district", from.trial.districtId); // 元の施業地はほかのシナリオに残す
  editTrial(from, "district", winch(30));
  chooseRef(from, first, "district", id);
  const target = { kind: "scenario", id: first };
  const file = JSON.parse(JSON.stringify(exportFile(from, target)));
  assert.deepEqual([file.scenarios, file.districts, file.crews, file.businesses].map((x) => x.length), [1, 1, 1, 1]);
  assert.deepEqual(includedIn(from, target).map(({ item }) => item.id), Object.values(refsOf(find(from, "scenario", first))));
  const to = blankSaved();
  const { errors, counts } = importFile(to, file);
  assert.deepEqual([errors, counts], [[], { scenario: 1, district: 1, crew: 1, business: 1 }]);
  assert.deepEqual([trial(to), to.compare], [scenario(from, first), [null, null]]);
  chooseRef(from, first, "business", create(from, "business"));
  assert.ok(!JSON.stringify(exportFile(from, target)).includes("4000000"), "新しい経営体に替えれば、会社の値は入らない");
});

test("施業地・作業班・経営体だけのファイルは一覧に加わるだけで、施業地には作業方法も入る", () => {
  const { saved: from } = started();
  editTrial(from, "district", distance(400));
  editTrial(from, "district", winch(30));
  editTrial(from, "business", salary(5000000));
  editTrial(from, "crew", (c) => { c.workers = [...planWorkers(c), "Z"]; });
  for (const kind of kinds) {
    const { saved: to } = pair();
    const before = [structuredClone(to.trial), listOf(to, kind).length];
    const result = importFile(to, exportFile(from, { kind, id: from.trial[refKey[kind]] }));
    assert.deepEqual([result.errors, result.usedBusiness], [[], null]);
    assert.deepEqual([to.trial, listOf(to, kind).length], [before[0], before[1] + 1], kind);
    if (kind === "district") assert.deepEqual(to.districts.at(-1).field, { winchShare: 30 });
  }
});

test("経営体の入っていないファイルは、試算の経営体で計算し、無ければ新しく作る", () => {
  const { saved: from } = started();
  editTrial(from, "district", distance(300));
  const expected = trial(from);
  const { saved: to } = started();
  editTrial(to, "business", salary(4000000));
  const { businessId } = to.trial;
  // 前の版で「経営体を除いて」出したファイル
  const without = v4({ includesBusiness: false, districts: [{ ...structuredClone(exampleSaved().districts[0]), id: "d1", name: "北山", distance: 300 }],
    plans: [{ ...structuredClone(exampleSaved().plans[0]), id: "p1", name: "シナリオ1", districtId: "d1" }], selection: { planId: "p1", baseId: null } });
  assert.equal(importFile(to, without).usedBusiness, "名称未設定の経営体");
  assert.equal(to.scenarios.at(-1).businessId, businessId);
  const empty = blankSaved();
  const { usedBusiness, counts } = importFile(empty, without);
  assert.deepEqual([usedBusiness, counts.business, trial(empty)], [null, 1, expected]);
});

test("壊れたファイルや、HTML になる文字を含むファイルは読まず、今の保存データを変えない", () => {
  const { saved: from, first } = pair();
  editTrial(from, "district", winch(30));
  from.compare = [first, null];
  const good = exportFile(from);
  const change = (fn) => { const file = structuredClone(good); fn(file); return file; };
  const to = blankSaved();
  const before = structuredClone(to);
  for (const file of [null, { format: "other" }, change((f) => { f.scenarios.push(null); }), change((f) => { f.districts = null; }), change((f) => { delete f.crews[0].rows; }),
    change((f) => { f.crews[0].rows[1].machines = ["<img src=x onerror=alert(1)>:1"]; }), change((f) => { f.businesses[0].values = { machines: { "<b>": {} } }; }),
    change((f) => { f.scenarios[0].crewId = "none"; }), change((f) => { f.crews.push(f.crews[0]); }), change((f) => { f.districts[0].field = "x"; }),
    change((f) => { f.trial.crewId = "none"; }), change((f) => { f.compare = "x"; }), { ...blankV5(), methods: { "none|none": {} } }]) {
    assert.equal(importFile(to, file).errors.length, 1);
    assert.deepEqual(to, before);
  }
  assert.deepEqual(importFile(to, { format: "other" }).errors, [{ id: "notSavedData", values: {} }]);
  assert.deepEqual(importFile(to, change((f) => { f.scenarios[0].name = "A & B <案>"; })).errors, [], "名前には使える");
  assert.deepEqual(importFile(to, change((f) => { f.districts[0].species.sugi.ratios = { A: 90, B: 90, C: 0 }; })).errors, [], "入力の誤りは、開いてから直せる");
});

// ---- v5 からの引き継ぎ ----

// 組ごとに作業方法を持つ v5。scenarios は [施業地, 作業班のテンプレート]、methods は {"施業地|テンプレート": 値}
function v5({ scenarios, methods = {}, shown = ["s0"] }) {
  const saved = blankSaved();
  const made = {};
  const id = (kind, name) => {
    if (!made[name]) { made[name] = create(saved, kind, kind === "crew" ? name : null); if (kind === "district") rename(saved, kind, made[name], name); }
    return made[name];
  };
  const businessId = create(saved, "business");
  const rows = scenarios.map(([d, c], i) => ({ id: `s${i}`, name: `シナリオ${i + 1}`, districtId: id("district", d), crewId: id("crew", c), businessId }));
  const pairs = Object.fromEntries(Object.entries(methods).map(([key, field]) => { const [d, c] = key.split("|"); return [`${id("district", d)}|${id("crew", c)}`, field]; }));
  const { districts, crews, businesses } = saved;
  return { ...blankV5(), districts, crews, businesses, scenarios: rows, methods: pairs, selection: { scenarioIds: shown } };
}
const upgraded = (file) => load(memory({ "timber-production-cost:v5": JSON.stringify(file) }));
const names = (saved) => saved.scenarios.map((s) => find(saved, "district", s.districtId).name);

test("v5 の作業方法は施業地に移し、使っている班に効く値がぶつかるときだけ、施業地を写して分ける", () => {
  const cases = [
    // [シナリオ, 作業方法, シナリオごとの施業地の名前, 利益]
    [[["北山", "mechanical"], ["北山", "manual"]], { "北山|mechanical": { winchShare: 30 } }, ["北山", "北山（2）"], [611.2, 627.1]], // 空欄も1つの値
    [[["北山", "mechanical"], ["北山", "manual"]], { "北山|mechanical": { winchShare: 30 }, "北山|manual": { winchShare: 30 } }, ["北山", "北山"], [611.2, 597.8]],
    [[["北山", "mechanical"], ["北山", "tower"]], { "北山|mechanical": { winchShare: 30 }, "北山|tower": { cableDistance: 100, winchShare: 50 } }, ["北山", "北山"], [611.2, 374.2]], // 効かない値は数えない
    [[["北山", "mechanical"]], { "北山|mechanical": {}, "北山|manual": { winchShare: 30 } }, ["北山"], [703.1]], // どのシナリオも使っていない組
    [[["北山", "mechanical"], ["北山", "manual"]], { "北山|mechanical": { uphillShare: 80 } }, ["北山", "北山"], [703.1, 627.1]], // 上方の割合は「混在」のときだけ効く
  ];
  for (const [scenarios, methods, want, profits] of cases) {
    const { saved, split } = upgraded(v5({ scenarios, methods }));
    assert.deepEqual([names(saved), saved.scenarios.map((s) => man(scenario(saved, s.id)))], [want, profits]);
    assert.deepEqual(split, want.includes("北山（2）") ? [["北山", "北山（2）"]] : []);
    assert.ok(!("methods" in saved) && !("selection" in saved));
  }
});

test("v5 で右に出していたシナリオを試算に、2つなら比較にも載せ、元の保存先は残す", () => {
  const scenarios = [["北山", "mechanical"], ["北山", "manual"]];
  assert.deepEqual([["s1"], ["s0", "s1"]].map((shown) => { const { saved } = upgraded(v5({ scenarios, shown })); return [man(trial(saved)), saved.compare]; }),
    [[627.1, [null, null]], [703.1, ["s0", "s1"]]]);
  const text = JSON.stringify(v5({ scenarios }));
  const storage = memory({ "timber-production-cost:v5": text });
  const first = load(storage);
  save(first.saved, storage);
  assert.deepEqual([first.upgraded, storage.getItem("timber-production-cost:v5"), load(storage).saved, load(storage).upgraded], [true, text, first.saved, false]);
  const to = blankSaved();
  assert.deepEqual([importFile(to, JSON.parse(text)).split, man(trial(to))], [[], 703.1]);
});

test("ウインチ1人の日生産性は引き継がず、落としたときだけ知らせる", () => {
  const scenarios = [["北山", "mechanical"]];
  const file = (source) => v5({ scenarios, methods: { "北山|mechanical": { soloWinch: { source, daily: 40, evidence: "手元の記録" } } } });
  for (const [source, dropped] of [["input", true], ["saku", false]]) {
    const { saved, soloDropped } = upgraded(file(source));
    assert.deepEqual([soloDropped, man(trial(saved)), importFile(blankSaved(), file(source)).soloDropped], [dropped, 703.1, dropped]);
  }
});

test("公開していない途中の版の例と「比べる相手」は、同じ結果になる自分のものに直す", () => {
  const base = v5({ scenarios: [["北山", "mechanical"], ["北山", "mechanical"]] });
  const old = (selection, changes = {}) => upgraded({ ...base, ...changes, selection }).saved;
  assert.deepEqual(old({ scenarioId: "s0", partner: { kind: "scenario", id: "s1" } }).compare, ["s0", "s1"]);
  const replaced = old({ scenarioId: "s0", partner: { kind: "crew", id: "example-manual" } });
  assert.deepEqual(replaced.compare.map((id) => man(scenario(replaced, id))), [703.1, 627.1]);
  // 例のシナリオと並べ、例の施業地を使っていた
  const withExample = old({ scenarioIds: ["s0", "example"] }, { scenarios: base.scenarios.map((s) => (s.id === "s0" ? { ...s, districtId: "example" } : s)),
    methods: { [`example|${base.scenarios[0].crewId}`]: { winchShare: 30 }, "example|example-tower": {} } });
  assert.deepEqual(withExample.compare.map((id) => man(scenario(withExample, id))), [611.2, 703.1]);
  assert.deepEqual(old({ scenarioIds: ["example"] }, { ...blankV5(), calcVersion: base.calcVersion }), blankSaved(), "例を見ていただけなら空で始める");
});

// ---- v4・v3 からの引き継ぎ ----

const v4 = (changes) => ({ format: "timber-production-cost", version: 4, calcVersion: "2026-12-25.4", business: {}, districts: [], plans: [],
  adjustments: { k: {} }, selection: { planId: "example-mechanical", baseId: null }, ...changes });
const oldResult = (file, id) => {
  const base = exampleSaved();
  const up = upgradeSaved(file);
  const { district } = calculateSaved({ ...up, districts: [...base.districts, ...up.districts], plans: [...up.plans, ...base.plans] }, id);
  return district ? [district.money.profit, district.hold.days] : null;
};

test("v4 を開いても、シナリオの利益と日数は変わらず、選んでいた2つは A・B のまま比較に載り、元の保存先は残る", () => {
  const example = exampleSaved();
  const district = { ...structuredClone(example.districts[0]), id: "d1", name: "例の施業地（2）", example: false, distance: 350, field: { winchShare: 25, direction: "uphill" } };
  const plan = { ...structuredClone(example.plans[0]), id: "p1", name: "シナリオ1", districtId: "d1" };
  const changed = { ...structuredClone(example.plans[1]), id: "p2", name: "手造材の案", districtId: "d1" };
  Object.assign(changed.rows.find((r) => r.id === "fell"), { workers: ["A"], machines: ["chainsaw:1"] });
  const solo = { ...structuredClone(district), id: "d2", name: "田中山", field: { soloWinch: { source: "input", daily: 20, evidence: "手元の記録" } } };
  const soloPlan = { ...structuredClone(plan), id: "p3", name: "ひとり", districtId: "d2" };
  const bodies = { districts: [district, solo], plans: [plan, changed, soloPlan], business: { salary: 4000000 }, adjustments: { k: { fell: 0.9 } } };
  const files = [["p1", "p2"], ["p3", "example-manual"], ["example-tower", "example-mechanical"]].map(([planId, baseId]) => v4({ ...bodies, selection: { planId, baseId } }));
  files.push(v4({ business: { salary: 4000000 }, selection: { planId: "example-manual", baseId: "example-swing" } }),
    { ...JSON.parse(readFileSync(new URL("../examples/example-plans.json", import.meta.url), "utf8")) });
  for (const file of files) {
    if (file.version !== 4) continue;
    const text = JSON.stringify(file);
    const storage = memory({ "timber-production-cost:v4": text });
    const { saved } = load(storage);
    const selected = [file.selection.planId, file.selection.baseId].filter(Boolean);
    // ウインチ1人の日生産性を入れていたシナリオは、値を落とすので結果が変わる
    const keeps = (id) => id !== "p3";
    const of = (x) => selected.map((id, i) => keeps(id) && scenario(x, x.compare[i]));
    const want = selected.map((id) => keeps(id) && oldResult(file, id));
    assert.deepEqual(of(saved), want, selected[0]);
    if (keeps(selected[0])) assert.deepEqual(trial(saved), want[0]);
    for (const p of file.plans.filter(({ id }) => keeps(id))) assert.deepEqual(scenario(saved, p.id), oldResult(file, p.id), p.id);
    save(saved, storage);
    assert.equal(storage.getItem("timber-production-cost:v4"), text);
    const to = blankSaved();
    assert.deepEqual(importFile(to, file).errors, []);
    // 印の無いファイルは、経営体の中身が無ければ新しく作った経営体を使うので、結果は同じになる
    assert.deepEqual(of(to), want, selected[0]);
  }
  const { saved } = fromV4(files[0]);
  assert.deepEqual(saved.districts.map((d) => d.name), ["名称未設定の施業地", "田中山"], "2つのシナリオが使う");
  assert.deepEqual(saved.crews.map((c) => c.name), ["車両系・機械造材", "車両系・手造材"]);
  assert.equal(saved.scenarios[0].crewId, saved.scenarios[2].crewId, "割り当てがテンプレートのままなら、同じ作業班を使う");
  assert.deepEqual(load(memory({ "timber-production-cost:v4": JSON.stringify(v4({})) })).saved, { ...blankSaved(), calcVersion: "2026-12-25.4" });
});

test("作業道の開設延長を ha あたりに直せないときだけ、引き継ぎとインポートで知らせる", () => {
  for (const [business, dropped] of [[{ annualRoadLength: 1000 }, true], [{ annualRoadLength: 1000, annualArea: 40 }, false], [{ salary: 4000000 }, false]]) {
    const storage = memory({ "timber-production-cost:v4": JSON.stringify(v4({ business })) });
    const { saved, roadDropped } = load(storage);
    assert.equal(roadDropped, dropped);
    assert.equal(saved.businesses[0]?.values.roadLengthPerHectare, business.annualArea ? 25 : undefined);
    assert.equal(importFile(blankSaved(), v4({ business })).roadDropped, dropped);
  }
  assert.equal(load(memory()).roadDropped, false);
});

test("前の版が自動で付けた施業地の名前は、1つのシナリオだけが使えばその名前に、2つ以上なら名称未設定にし、利用者が付けた名前は残す", () => {
  const district = (id, name) => ({ ...structuredClone(exampleSaved().districts[0]), id, name });
  const plan = (id, name, districtId) => ({ ...structuredClone(exampleSaved().plans[0]), id, name, districtId });
  const { saved } = fromV4(v4({ districts: [district("d1", "例の団地（2）"), district("d2", "例の施業地（3）"), district("d3", "北山")],
    plans: [plan("p1", "シナリオ1", "d1"), plan("p2", "シナリオ2", "d2"), plan("p3", "シナリオ3", "d3")], selection: { planId: "p1", baseId: null } }));
  assert.deepEqual(saved.districts.map((d) => d.name), ["シナリオ1の施業地", "シナリオ2の施業地", "北山"]);
  const { saved: shared } = fromV4(v4({ districts: [district("d1", "例の団地（2）"), district("d2", "例の施業地（3）"), district("d3", "北山")],
    plans: [plan("p1", "機械造材", "d1"), plan("p2", "手造材", "d1"), plan("p3", "案1", "d3"), plan("p4", "案2", "d3")], selection: { planId: "p1", baseId: null } }));
  assert.deepEqual(shared.districts.map((d) => d.name), ["名称未設定の施業地", "名称未設定の施業地（2）", "北山"]);
});

test("すべて消した後は空の保存データが残り、前の版のデータは戻らない", () => {
  const storage = memory({ "timber-production-cost:v4": JSON.stringify(v4({ business: { salary: 4000000 } })) });
  assert.equal(load(storage).saved.businesses.length, 1);
  save(blankSaved(), storage);
  assert.deepEqual(load(storage).saved, blankSaved());
});

test("v3 の保存データは、直径・樹高・構成比を1組にして開き、元の保存先は残す", () => {
  const old = JSON.stringify({ format: "timber-production-cost", version: 3, calcVersion: "2026-12-21", business: {},
    districts: [{ id: "d1", name: "施業地1", species: {
      sugi: { standing: 750, dbh: 30, height: null, ratios: null, prices: null },
      hinoki: { standing: 250, dbh: null, height: null, ratios: { A: 10, B: 10, C: 10 }, prices: null } }, standingTotal: null }],
    plans: [], adjustments: { k: {} }, selection: { planId: "example-mechanical", baseId: null } });
  const storage = memory({ "timber-production-cost:v3": old });
  const { saved, fromV3 } = load(storage);
  assert.equal(fromV3, true);
  const d = saved.districts[0];
  assert.deepEqual([saved.version, d.standingTotal, d.sugiShare, d.dbh, d.height], [6, 1000, 75, 27.4, null]);
  assert.deepEqual(d.species.hinoki.ratios, { A: 10, B: 10, C: 10 });
  save(saved, storage);
  assert.equal(storage.getItem("timber-production-cost:v3"), old);
  assert.equal(load(storage).fromV3, false);
});

// 前の版は、経営体の単価か比率を1樹種だけ変えると画面が止まり、そのままブラウザに残った。その保存データも開けるようにする。
test("v3 で経営体の単価・比率が1樹種だけでも、残りは標準値で計算する", () => {
  const { saved } = load(memory({ "timber-production-cost:v3": JSON.stringify({ format: "timber-production-cost", version: 3, calcVersion: "2026-12-21",
    business: { prices: { hinoki: { A: 18000 } }, ratios: { hinoki: { A: 35, B: 30, C: 15 } } },
    districts: [], plans: [], adjustments: { k: {} }, selection: { planId: "example-mechanical", baseId: "example-manual" } }) }));
  for (const id of saved.compare) {
    const { errors, input, result } = computeRefs(saved, find(saved, "scenario", id));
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
