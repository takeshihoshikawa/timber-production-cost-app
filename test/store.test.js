// 保存データ（web/store.js）と、シナリオ・施業地・作業班・経営体の操作（web/objects.js）。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { calculateSaved, exampleSaved, planWorkers, treeVolume, upgradeSaved } from "../src/model/index.js";
import { compute, computeRefs } from "../web/compute.js";
import {
  align, chooseRef, create, createScenario, duplicate, edit, editMethod, find, listOf, makeScenario, refKey, refsOf, remove, rename, show, shown, split, uniqueName,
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

const a = (saved) => refsOf(saved, "a");
// 表示中の A が使うものを書き換える（target は district・crew・business・method）
const editA = (saved, target, change) => (target === "method" ? editMethod(saved, a(saved).id, change) : edit(saved, target, a(saved)[refKey[target]], change));

// 何もない所から、テンプレートの班でシナリオを1つ作る
function started(template = "mechanical") {
  const saved = blankSaved();
  createScenario(saved, create(saved, "crew", template));
  return saved;
}

// 同じ施業地・作業班・経営体を使うシナリオ2つ（A を複製して並べる）
function pair() {
  const saved = started();
  editA(saved, "district", distance(250));
  editA(saved, "crew", (c) => { c.workers.push("Z"); });
  editA(saved, "business", salary(4000000));
  const first = a(saved).id;
  const second = duplicate(saved, "scenario", first);
  return { saved, first, second };
}

test("保存して読み直すと同じ。読めない中身なら空の保存データ", () => {
  const storage = memory();
  const { saved } = pair();
  editA(saved, "method", winch(30));
  assert.equal(save(saved, storage), true);
  assert.deepEqual(load(storage), saved);
  for (const text of ["{壊れた", JSON.stringify({ format: "timber-production-cost", version: 2 }), JSON.stringify({ ...saved, scenarios: [{ id: "x", name: "x", districtId: "none" }] }),
    JSON.stringify({ ...saved, selection: {} })]) {
    assert.deepEqual(load(memory({ "timber-production-cost:v5": text })), blankSaved());
  }
  assert.equal(save(saved, { setItem() { throw new Error("full"); } }), false);
});

test("初めは空で、テンプレートを選んでシナリオを作ると、施業地と経営体も一緒にでき、結果が出る", () => {
  const saved = blankSaved();
  assert.deepEqual([shown(saved), refsOf(saved), compute(saved)], [[], null, null]);
  const first = createScenario(saved, create(saved, "crew", "mechanical"));
  assert.deepEqual(["scenario", "district", "crew", "business"].map((kind) => listOf(saved, kind).map((x) => x.name)),
    [["シナリオ1"], ["名称未設定の施業地"], ["車両系・機械造材"], ["名称未設定の経営体"]]);
  assert.deepEqual([man(saved), holding(saved).toFixed(1)], [703.1, "24.5"]);
  // 2つ目からは施業地と経営体を引き継ぐ。いくつ表示していても、新しいものだけを出す
  for (const ids of [[first], [first, duplicate(saved, "scenario", first)]]) {
    show(saved, ids);
    const id = createScenario(saved, create(saved, "crew", "manual"));
    assert.deepEqual([saved.selection.scenarioIds, saved.districts.length, saved.businesses.length, man(saved)], [[id], 1, 1, 627.1]);
  }
  assert.equal(saved.crews.at(-1).name, "車両系・手造材（2）");
});

test("複製して作業班をテンプレートの班に替えると、何を表示していても、元と並んで班だけが違う", () => {
  for (const marks of [1, 2]) {
    const saved = started();
    const first = a(saved).id;
    const other = createScenario(saved, create(saved, "crew", "tower"));
    show(saved, marks === 1 ? [first] : [first, other]);
    const copy = duplicate(saved, "scenario", first);
    chooseRef(saved, copy, "crew", create(saved, "crew", "manual"));
    assert.deepEqual([saved.selection.scenarioIds, man(saved, "a"), man(saved, "b")], [[first, copy], 703.1, 627.1]);
    const [x, y] = shown(saved);
    assert.deepEqual([y.districtId, y.businessId], [x.districtId, x.businessId]);
  }
});

test("シナリオが無くても、先に作った施業地と経営体を使い、空の作業班では計算できない理由を返す", () => {
  const saved = blankSaved();
  create(saved, "district");
  const district = create(saved, "district");
  const business = create(saved, "business");
  edit(saved, "business", business, salary(5000000));
  createScenario(saved, create(saved, "crew"));
  assert.deepEqual([a(saved).districtId, a(saved).businessId, saved.crews[0].name], [district, business, "名称未設定の作業班"]);
  const { result, errors } = compute(saved);
  assert.deepEqual([result, errors[0].id], [null, "processMissing"]);
});

test("値を変えると、同じものを使うシナリオの全部に効く", () => {
  const { saved, first, second } = pair();
  for (const [target, change] of [["district", distance(400)], ["business", salary(5000000)], ["method", winch(30)]]) {
    const before = profit(saved);
    assert.deepEqual(editA(saved, target, change).users.sort(), [first, second].sort(), target);
    assert.notEqual(profit(saved), before, target);
    assert.equal(profit(saved), profit(saved, "b"), target);
  }
});

test("どのシナリオも使っていないものを変えても、どの結果も変わらない", () => {
  const { saved } = pair();
  const before = [profit(saved, "a"), profit(saved, "b")];
  for (const kind of ["district", "crew", "business"]) {
    const id = duplicate(saved, kind, a(saved)[refKey[kind]]);
    const { users } = edit(saved, kind, id, { district: distance(900), crew: (c) => { c.workers = c.workers.slice(0, 1); }, business: salary(9000000) }[kind]);
    assert.deepEqual([users, profit(saved, "a"), profit(saved, "b")], [[], ...before], kind);
  }
});

test("「○○だけにする」と、ほかのシナリオは変える前に戻り、続けて変えても動かない", () => {
  for (const [target, change] of [["district", distance(400)], ["business", salary(5000000)], ["crew", (c) => { Object.assign(c.rows.find((r) => r.id === "fell"), { workers: ["A"], machines: ["chainsaw:1"] }); }], ["method", winch(30)]]) {
    for (const side of ["a", "b"]) {
      const { saved } = pair();
      const other = side === "a" ? "b" : "a";
      const base = structuredClone(saved);
      const before = profit(saved);
      const { kind, id } = editA(saved, target, change);
      const after = profit(saved);
      const scenarioId = refsOf(saved, side).id;
      const out = split(saved, { kind, id, scenarioId, base }).saved;
      assert.deepEqual([profit(out, side), profit(out, other)], [after, before], `${target} ${side}`);
      if (target === "method") editMethod(out, scenarioId, change); else edit(out, target, refsOf(out, side)[refKey[target]], change);
      assert.equal(profit(out, other), before, target);
      assert.ok(find(out, kind, refsOf(out, side)[refKey[kind]]).name.endsWith("（2）") || kind === "crew", target);
    }
  }
});

test("続けて変えた値は、知らせが出る前まで戻して分ける", () => {
  const { saved, first, second } = pair();
  const base = structuredClone(saved);
  const before = profit(saved);
  editA(saved, "district", distance(300));
  const { id } = editA(saved, "district", distance(500));
  const out = split(saved, { kind: "district", id, scenarioId: first, base }).saved;
  assert.equal(find(out, "scenario", second).districtId, id);
  assert.equal(scenarioProfit(out, second), before);
  assert.equal(compute(out).input.district.distance, 500);
  assert.equal(out.districts.length, 2);
});

test("複製した直後は、コピーとコピー元が一致し、使っても利益と日数は同じで、コピー元は変わらない", () => {
  const own = pair().saved;
  editA(own, "method", winch(30));
  for (const start of [started(), own]) {
    for (const kind of ["scenario", "district", "crew", "business"]) {
      const saved = structuredClone(start);
      const id = kind === "scenario" ? a(saved).id : a(saved)[refKey[kind]];
      const source = structuredClone(find(saved, kind, id));
      const [p, d] = [profit(saved), holding(saved)];
      const copy = duplicate(saved, kind, id);
      assert.notEqual(copy, id);
      assert.deepEqual([profit(saved), holding(saved)], [p, d], `${kind}：表示中の結果は変わらない`);
      if (kind === "scenario") assert.deepEqual([shown(saved).map((s) => s.id).sort(), profit(saved, "b")], [[id, copy].sort(), p]);
      else {
        makeScenario(saved, refsOf(saved).id, kind, copy);
        assert.deepEqual([profit(saved, "a"), profit(saved, "b"), holding(saved, "b")], [p, p, d], kind);
      }
      assert.deepEqual(find(saved, kind, id), source, kind);
    }
  }
});

test("作業班からシナリオを作ると、表示中のシナリオを写して作業班だけを替え、元と並べる", () => {
  const { saved, first } = pair();
  const before = profit(saved);
  const [oneFeller, tower] = ["manualOneFeller", "tower"].map((x) => create(saved, "crew", x));
  const id = makeScenario(saved, refsOf(saved).id, "crew", oneFeller);
  assert.deepEqual(saved.selection.scenarioIds, [first, id]);
  const [x, y] = shown(saved);
  assert.deepEqual([y.crewId, y.districtId, y.businessId], [oneFeller, x.districtId, x.businessId]);
  assert.equal(profit(saved, "a"), before, "元のシナリオは変わらない");
  const other = makeScenario(structuredClone(saved), id, "crew", tower);
  assert.ok(other, "2つ表示しているときは、下のシナリオをもとにもできる");
  editA(saved, "district", distance(700));
  assert.equal(compute(saved, "b").input.district.distance, 700, "共有する施業地の値は両方に効く");
});

test("自分で名前を付けたシナリオをもとに作っても、複製しても、名前は通し番号になる", () => {
  const { saved, first } = pair();
  rename(saved, "scenario", first, "機械造材");
  rename(saved, "scenario", refsOf(saved, "b").id, "手造材");
  assert.equal(find(saved, "scenario", makeScenario(saved, first, "crew", create(saved, "crew", "manual"))).name, "シナリオ1");
  assert.equal(find(saved, "scenario", makeScenario(saved, first, "crew", create(saved, "crew", "tower"))).name, "シナリオ2");
  assert.equal(find(saved, "scenario", duplicate(saved, "scenario", first)).name, "シナリオ3");
  assert.equal(find(saved, "crew", duplicate(saved, "crew", a(saved).crewId)).name, "車両系・機械造材（2）", "シナリオのほかは、元の名前に番号を付ける");
});

test("A と B は一覧の順で、表示は2つまで。なくなれば一覧の一番上を出し、シナリオが無ければ何も出さない", () => {
  const { saved, first, second } = pair();
  show(saved, [second, first]);
  assert.deepEqual(shown(saved).map((s) => s.id), [first, second]);
  show(saved, ["none"]);
  assert.deepEqual(saved.selection.scenarioIds, [first]);
  const { districts, crews, businesses } = structuredClone(saved);
  remove(saved, "scenario", first);
  assert.deepEqual(saved.selection.scenarioIds, [second]);
  remove(saved, "scenario", second);
  assert.deepEqual([saved.selection.scenarioIds, compute(saved)], [[], null]);
  assert.deepEqual([saved.districts, saved.crews, saved.businesses], [districts, crews, businesses], "使っていたものは残る");
});

test("経営体を複製して B に使わせると、給与の違いが出て、そろえると同じ経営体を使う", () => {
  const saved = started();
  const second = duplicate(saved, "scenario", a(saved).id);
  const copy = duplicate(saved, "business", a(saved).businessId);
  chooseRef(saved, second, "business", copy);
  edit(saved, "business", copy, salary(5000000));
  assert.deepEqual([man(saved, "a"), man(saved, "b")], [703.1, 627.1]);
  align(saved, "business");
  assert.deepEqual([man(saved, "a"), man(saved, "b")], [703.1, 703.1]);
});

test("班を替えて比べると作業方法は標準値になり、そろえると A の値になる", () => {
  const saved = started();
  editA(saved, "method", winch(30));
  makeScenario(saved, refsOf(saved).id, "crew", create(saved, "crew", "manual"));
  assert.deepEqual([man(saved, "a"), man(saved, "b")], [611.2, 627.1]);
  align(saved, "method");
  assert.deepEqual([man(saved, "a"), man(saved, "b")], [611.2, 597.8]);
  // A が空欄なら B も空欄に戻す
  editA(saved, "method", (f) => { delete f.winchShare; });
  align(saved, "method");
  assert.equal(compute(saved, "b").input.district.field.winchShare, 0.1);
});

test("施業地を替えたシナリオの作業方法をそろえても、A の結果は変わらない", () => {
  const saved = started();
  editA(saved, "district", distance(300));
  editA(saved, "method", winch(30));
  makeScenario(saved, refsOf(saved).id, "district", create(saved, "district"));
  const before = profit(saved);
  align(saved, "method");
  assert.equal(profit(saved), before);
  assert.equal(compute(saved, "b").input.district.field.winchShare, 0.3);
});

test("そろえた組をほかのシナリオも使っていたら一緒に変わり、B だけにすると戻る", () => {
  const saved = started();
  editA(saved, "district", distance(300));
  editA(saved, "method", winch(30));
  const first = a(saved).id;
  const other = makeScenario(saved, refsOf(saved).id, "crew", create(saved, "crew", "manual"));
  const last = duplicate(saved, "scenario", other);
  show(saved, [first, last]);
  const base = structuredClone(saved);
  const before = scenarioProfit(saved, other);
  const { kind, id, users } = align(saved, "method");
  assert.deepEqual([kind, users.sort()], ["crew", [other, last].sort()]);
  assert.equal(profit(saved, "b"), scenarioProfit(saved, other));
  const out = split(saved, { kind, id, scenarioId: last, base }).saved;
  assert.equal(scenarioProfit(out, other), before);
  assert.deepEqual([profit(out, "a"), profit(out, "b")], [profit(saved, "a"), profit(saved, "b")]);
});

test("使っているものを削除すると、使うシナリオと組の作業方法も消える", () => {
  const { saved } = pair();
  editA(saved, "method", winch(30));
  remove(saved, "district", a(saved).districtId);
  assert.deepEqual([saved.scenarios, saved.districts, saved.methods], [[], [], {}]);
  assert.deepEqual(saved.selection, blankSaved().selection);
  assert.equal(saved.crews.length, 1, "ほかの種類は残す");
  const { saved: next, first, second } = pair();
  remove(next, "scenario", first);
  assert.deepEqual(next.selection.scenarioIds, [second], "残った表示中のシナリオを出す");
  assert.equal(next.districts.length, 1, "シナリオだけを消しても、施業地は残す");
});

test("施業地・作業班・経営体を新規で作っても、どのシナリオも使わない", () => {
  const { saved } = pair();
  const before = [structuredClone(saved.scenarios), profit(saved)];
  for (const [kind, name] of [["crew", "名称未設定の作業班"], ["district", "名称未設定の施業地（2）"], ["business", "名称未設定の経営体（2）"]]) {
    assert.equal(find(saved, kind, create(saved, kind)).name, name);
    assert.deepEqual([saved.scenarios, profit(saved)], before);
  }
});

test("公開していない途中の版の例と「比べる相手」は、同じ結果になる自分のものに直す", () => {
  const { saved, first, second } = pair();
  const old = (selection, changes = {}) => load(memory({ "timber-production-cost:v5": JSON.stringify({ ...saved, ...changes, selection }) }));
  assert.deepEqual(old({ scenarioId: first, partner: null }).selection.scenarioIds, [first]);
  assert.deepEqual(old({ scenarioId: first, partner: { kind: "scenario", id: second } }).selection.scenarioIds, [first, second]);
  const want = structuredClone(saved);
  makeScenario(want, first, "crew", create(want, "crew", "manual"));
  const replaced = old({ scenarioId: first, partner: { kind: "crew", id: "example-manual" } });
  assert.deepEqual([profit(replaced, "a"), profit(replaced, "b")], [profit(want, "a"), profit(want, "b")]);
  assert.equal(find(replaced, "crew", refsOf(replaced, "b").crewId).name, "車両系・手造材");
  // 例のシナリオと並べ、例の施業地を使っていた
  const withExample = old({ scenarioIds: [first, "example"] }, { scenarios: saved.scenarios.map((s) => (s.id === first ? { ...s, districtId: "example" } : s)),
    methods: { [`example|${a(saved).crewId}`]: { winchShare: 30 }, "example|example-tower": {} } });
  assert.deepEqual([man(withExample, "b"), shown(withExample).length, withExample.districts.length], [703.1, 2, 2]);
  assert.equal(compute(withExample).input.district.field.winchShare, 0.3);
  assert.deepEqual(load(memory({ "timber-production-cost:v5": JSON.stringify({ ...blankSaved(), selection: { scenarioIds: ["example"] } }) })), blankSaved(), "例を見ていただけなら空で始める");
});

test("同じ名前には（2）（3）を付ける", () => {
  assert.equal(uniqueName("シナリオ", []), "シナリオ（2）");
  assert.equal(uniqueName("シナリオ（2）", ["シナリオ（2）"]), "シナリオ（3）");
});

// ---- ファイル ----

test("エクスポートしてインポートすると同じ利益になり、2回インポートしても互いに独立している", () => {
  const { saved: from } = pair();
  editA(from, "method", winch(30));
  makeScenario(from, refsOf(from).id, "crew", create(from, "crew", "manual"));
  const expected = [profit(from, "a"), profit(from, "b")];
  const to = started();
  editA(to, "business", salary(6000000));
  const mine = a(to).id;
  const myProfit = profit(to);
  for (let i = 0; i < 2; i += 1) {
    assert.deepEqual(importFile(to, structuredClone(exportFile(from))).errors, []);
    assert.deepEqual([profit(to, "a"), profit(to, "b")], expected);
  }
  const second = a(to).id;
  // 1回目のインポートの A。from の A・その複製・B と、2回目の3つが、mine の後に並ぶ
  const firstCopy = to.scenarios[1].id;
  assert.notEqual(firstCopy, second);
  editA(to, "method", winch(50));
  assert.equal(scenarioProfit(to, firstCopy), expected[0]);
  assert.equal(scenarioProfit(to, mine), myProfit, "今あるものは変わらない");
  assert.equal(new Set(to.scenarios.map((s) => s.name)).size, to.scenarios.length);
});

test("経営体の入っていないファイルは、今の経営体で計算し、無ければ新しく作る", () => {
  const from = started();
  editA(from, "district", distance(300));
  const expected = profit(from);
  const to = started();
  editA(to, "business", salary(4000000));
  const { businessId } = a(to);
  const all = structuredClone(to);
  assert.equal(importFile(all, exportFile(from)).usedBusiness, null);
  assert.equal(profit(all), expected);
  // 前の版で「経営体を除いて」出したファイル
  const without = v4({ includesBusiness: false, districts: [{ ...structuredClone(exampleSaved().districts[0]), id: "d1", name: "北山", distance: 300 }],
    plans: [{ ...structuredClone(exampleSaved().plans[0]), id: "p1", name: "シナリオ1", districtId: "d1" }], selection: { planId: "p1", baseId: null } });
  assert.equal(importFile(to, without).usedBusiness, "名称未設定の経営体");
  assert.equal(a(to).businessId, businessId);
  const empty = blankSaved();
  const { usedBusiness, counts } = importFile(empty, without);
  assert.deepEqual([usedBusiness, counts.business, profit(empty)], [null, 1, expected]);
});

test("シナリオ1つのファイルには使っているものと作業方法だけが入り、別のブラウザでも同じ利益になる", () => {
  const { saved: from } = pair();
  editA(from, "method", winch(30));
  chooseRef(from, a(from).id, "district", duplicate(from, "district", a(from).districtId)); // 別の施業地を使わせ、元の施業地はほかのシナリオに残す
  const x = a(from);
  const target = { kind: "scenario", id: x.id };
  const file = JSON.parse(JSON.stringify(exportFile(from, target)));
  assert.deepEqual([file.scenarios, file.districts, file.crews, file.businesses].map((x) => x.length), [1, 1, 1, 1]);
  assert.deepEqual(includedIn(from, target).map(({ item }) => item.id), [x.districtId, x.crewId, x.businessId]);
  const to = blankSaved();
  const { errors, counts } = importFile(to, file);
  assert.deepEqual([errors, counts], [[], { scenario: 1, district: 1, crew: 1, business: 1 }]);
  assert.equal(profit(to), profit(from));
  assert.equal(shown(to).length, 1);
  chooseRef(from, x.id, "business", create(from, "business"));
  assert.ok(!JSON.stringify(exportFile(from, target)).includes("4000000"), "新しい経営体に替えれば、会社の値は入らない");
});

test("施業地・作業班・経営体だけのファイルは一覧に加わるだけで、表示中の結果は使うまで変わらない", () => {
  const from = started();
  editA(from, "district", distance(400));
  editA(from, "business", salary(5000000));
  editA(from, "crew", (c) => { c.workers = [...planWorkers(c), "Z"]; });
  const own = a(from);
  for (const kind of ["district", "crew", "business"]) {
    const { saved: to } = pair();
    const before = [structuredClone(to.selection), profit(to), listOf(to, kind).length];
    const result = importFile(to, exportFile(from, { kind, id: own[`${kind}Id`] }));
    assert.deepEqual([result.errors, result.usedBusiness], [[], null]);
    assert.deepEqual([to.selection, profit(to), listOf(to, kind).length], [before[0], before[1], before[2] + 1], kind);
    const key = { district: "districts", crew: "crews", business: "businesses" }[kind];
    chooseRef(to, a(to).id, kind, to[key].at(-1).id);
    if (kind !== "crew") assert.notEqual(profit(to), before[1], kind);
  }
});

test("すべてのファイルには、どのシナリオも使っていないものも入る", () => {
  const from = started();
  const unused = a(from).districtId;
  chooseRef(from, a(from).id, "district", create(from, "district"));
  const to = blankSaved();
  importFile(to, exportFile(from));
  assert.ok(from.districts.some((d) => d.id === unused));
  assert.equal(to.districts.length, from.districts.length);
});

test("壊れたファイルや、HTML になる文字を含むファイルは読まず、今の保存データを変えない", () => {
  const { saved: from } = pair();
  editA(from, "method", winch(30));
  const good = exportFile(from);
  const change = (fn) => { const file = structuredClone(good); fn(file); return file; };
  const to = blankSaved();
  const before = structuredClone(to);
  for (const file of [null, { format: "other" }, change((f) => { f.scenarios.push(null); }), change((f) => { delete f.districts; }), change((f) => { delete f.crews[0].rows; }),
    change((f) => { f.crews[0].rows[1].machines = ["<img src=x onerror=alert(1)>:1"]; }), change((f) => { f.businesses[0].values = { machines: { "<b>": {} } }; }),
    change((f) => { f.scenarios[0].crewId = "none"; }), change((f) => { f.crews.push(f.crews[0]); }), change((f) => { f.scenarios[0].districtId = "example-none"; }),
    change((f) => { f.methods = { "none|none": {} }; }), change((f) => { f.selection = { scenarioIds: "x" }; })]) {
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
  files.push(v4({ business: { salary: 4000000 }, selection: { planId: "example-manual", baseId: "example-swing" } }),
    { ...JSON.parse(readFileSync(new URL("../examples/example-plans.json", import.meta.url), "utf8")) });
  for (const file of files) {
    if (file.version !== 4) continue;
    const text = JSON.stringify(file);
    const storage = memory({ "timber-production-cost:v4": text });
    const saved = load(storage);
    const { planId, baseId } = file.selection;
    // A と B は一覧の順になるので、前の版と逆になることがある
    const results = (x) => ["a", "b"].slice(0, shown(x).length).map((side) => [profit(x, side), holding(x, side)]).sort();
    const want = [planId, baseId].filter(Boolean).map((id) => oldResult(file, id)).sort();
    assert.deepEqual(results(saved), want, planId);
    save(saved, storage);
    assert.equal(storage.getItem("timber-production-cost:v4"), text);
    assert.deepEqual(load(storage), saved);
    const to = blankSaved();
    assert.deepEqual(importFile(to, file).errors, []);
    // 印の無いファイルは、経営体の中身が無ければ新しく作った経営体を使うので、結果は同じになる
    assert.deepEqual(results(to), want, planId);
  }
  const saved = fromV4(files[0]);
  assert.deepEqual(saved.districts.map((d) => d.name), ["名称未設定の施業地", "田中山"], "2つのシナリオが使う");
  assert.deepEqual(saved.crews.map((c) => c.name), ["車両系・機械造材", "車両系・手造材"]);
  assert.equal(saved.scenarios[0].crewId, saved.scenarios[2].crewId, "割り当てがテンプレートのままなら、同じ作業班を使う");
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
    plans: [plan("p1", "シナリオ1", "d1"), plan("p2", "シナリオ2", "d2"), plan("p3", "シナリオ3", "d3")], selection: { planId: "p1", baseId: null } }));
  assert.deepEqual(saved.districts.map((d) => d.name), ["シナリオ1の施業地", "シナリオ2の施業地", "北山"]);
  const shared = fromV4(v4({ districts: [district("d1", "例の団地（2）"), district("d2", "例の施業地（3）"), district("d3", "北山")],
    plans: [plan("p1", "機械造材", "d1"), plan("p2", "手造材", "d1"), plan("p3", "案1", "d3"), plan("p4", "案2", "d3")], selection: { planId: "p1", baseId: null } }));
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
