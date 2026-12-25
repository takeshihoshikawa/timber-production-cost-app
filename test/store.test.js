// 保存データの読み書き（web/store.js）。例のシナリオと例の施業地は書き換えず、複製に移る。

import assert from "node:assert/strict";
import test from "node:test";
import {
  blankSaved, clearShown, duplicatePlan, editableDistrict, editablePlan, exportFile, findPlan, full, importFile, load, loadsOld, newPlanFromType,
  removePlan, save, uniqueName,
} from "../web/store.js";
import { treeVolume, upgradeSaved } from "../src/model/index.js";
import { compute } from "../web/compute.js";

const memory = () => {
  const items = new Map();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
};

test("保存して読み直すと同じ。読めない中身なら空の保存データ", () => {
  const storage = memory();
  const saved = blankSaved();
  saved.business.salary = 4000000;
  assert.equal(save(saved, storage), true);
  assert.deepEqual(load(storage), saved);
  storage.setItem("timber-production-cost:v4", "{壊れた");
  assert.deepEqual(load(storage), blankSaved());
  storage.setItem("timber-production-cost:v4", JSON.stringify({ format: "timber-production-cost", version: 2 }));
  assert.deepEqual(load(storage), blankSaved());
  assert.equal(save(saved, { setItem() { throw new Error("full"); } }), false);
});

test("例のシナリオを書き換えようとすると複製に移り、シナリオBは自動で作らない", () => {
  const saved = blankSaved();
  const plan = editablePlan(saved, "example-mechanical");
  assert.notEqual(plan.id, "example-mechanical");
  assert.equal(plan.name, "シナリオ1");
  assert.deepEqual(saved.selection, { planId: plan.id, baseId: null });
  assert.equal(saved.plans.length, 1);
  assert.equal(editablePlan(saved, plan.id), plan); // 保存したシナリオはそのまま
});

test("シナリオBの例のシナリオを書き換えるときは、シナリオBを複製に付け替える", () => {
  const saved = blankSaved();
  saved.selection = { planId: "example-manual", baseId: "example-mechanical" };
  const copy = editablePlan(saved, "example-mechanical");
  assert.deepEqual(saved.selection, { planId: "example-manual", baseId: copy.id });
});

test("施業地の条件を変えると、そのシナリオだけの記録に複製する。シナリオBは変わらない", () => {
  const saved = blankSaved();
  saved.selection = { planId: "example-manual", baseId: "example-mechanical" };
  const district = editableDistrict(saved);
  assert.notEqual(district.id, "example");
  assert.equal(district.example, false);
  assert.equal(findPlan(saved, saved.selection.planId).districtId, district.id);
  assert.equal(findPlan(saved, saved.selection.baseId).districtId, "example");
  assert.equal(editableDistrict(saved), district); // 2回目は同じ記録
  // 複製したシナリオは、変えるまで同じ記録を指し、変えるときに分かれる
  saved.selection = { planId: duplicatePlan(saved, saved.selection.planId).id, baseId: saved.selection.planId };
  const copy = editableDistrict(saved);
  assert.notEqual(copy.id, district.id);
  assert.equal(findPlan(saved, saved.selection.baseId).districtId, district.id);
});

test("シナリオを消すと、そのシナリオだけが使っていた施業地の条件も消える", () => {
  const saved = blankSaved();
  const district = editableDistrict(saved);
  const planId = saved.selection.planId;
  const other = newPlanFromType(saved, "manual", district.id);
  assert.equal(other.name, "シナリオ2");
  saved.selection.baseId = other.id;
  removePlan(saved, other.id);
  assert.equal(saved.selection.baseId, null);
  assert.equal(saved.districts.length, 1);
  removePlan(saved, planId);
  assert.equal(saved.districts.length, 0);
  assert.equal(saved.selection.planId, "example-mechanical");
});

test("同じ名前には（2）（3）を付ける", () => {
  assert.equal(uniqueName("シナリオ", []), "シナリオ（2）");
  assert.equal(uniqueName("シナリオ（2）", ["シナリオ（2）"]), "シナリオ（3）");
});

test("書き出して読み込むと、施業地とシナリオを新しい id で足し、シナリオは読み込んだ施業地を指す", () => {
  const from = blankSaved();
  from.business.salary = 4000000;
  from.adjustments.k.fell = 0.85;
  editableDistrict(from);
  const file = exportFile(from);
  assert.equal(file.adjustments.k.fell, 0.85);
  assert.equal(file.districts.length, 1);
  assert.equal(exportFile(from, { business: false }).business.salary, undefined);
  assert.deepEqual(exportFile(from, { business: false }).adjustments, { k: {} });

  const to = blankSaved();
  const result = importFile(to, structuredClone(file));
  assert.deepEqual(result.errors, []);
  assert.equal(to.districts.length, 1);
  assert.notEqual(to.districts[0].id, file.districts[0].id);
  assert.equal(to.plans[0].districtId, to.districts[0].id);
  assert.equal(to.selection.planId, to.plans[0].id);
  assert.equal(to.business.salary, undefined); // 経営体は読み込まない

  importFile(to, structuredClone(file), { useBusiness: true });
  assert.equal(to.business.salary, 4000000);
  assert.equal(to.plans[1].name, "シナリオ2");
  assert.equal(full(to).districts.length, 3);
});

test("例の施業地を使うシナリオは、開き直しても消えない", () => {
  const saved = blankSaved();
  duplicatePlan(saved, "example-mechanical");
  const storage = new Map();
  save(saved, { setItem: (k, v) => storage.set(k, v) });
  const loaded = load({ getItem: (k) => storage.get(k) });
  assert.equal(loaded.plans.length, 1);
  assert.equal(loaded.plans[0].districtId, "example");
});

test("例の施業地を使うシナリオは、書き出して読み込める", () => {
  const from = blankSaved();
  duplicatePlan(from, "example-mechanical");
  const to = blankSaved();
  assert.deepEqual(importFile(to, structuredClone(exportFile(from))).errors, []);
  assert.equal(to.plans[0].districtId, "example");
  assert.equal(to.districts.length, 0);
});

test("設定ファイルでないものは読み込まない", () => {
  const to = blankSaved();
  assert.deepEqual(importFile(to, { format: "other" }).errors, [{ id: "notSavedData", values: {} }]);
  assert.equal(to.plans.length, 0);
});

test("名前を付けたシナリオの複製は（2）を付ける", () => {
  const saved = blankSaved();
  const plan = editablePlan(saved, "example-mechanical");
  plan.name = "手造材";
  assert.equal(duplicatePlan(saved, plan.id).name, "手造材（2）");
});

test("表示中のシナリオのクリアは、AとBとそれだけが使う施業地を消し、ほかは残す", () => {
  const saved = blankSaved();
  saved.business.salary = 4000000;
  const other = duplicatePlan(saved, "example-manual"); // 例の施業地を使う、表示していないシナリオ
  const district = editableDistrict(saved);
  assert.equal(saved.selection.baseId, null);
  clearShown(saved);
  assert.deepEqual(saved.plans.map((p) => p.id), [other.id]);
  assert.ok(!saved.districts.some((d) => d.id === district.id));
  assert.deepEqual(saved.selection, blankSaved().selection);
  assert.equal(saved.business.salary, 4000000);
});

test("v3 の保存データは、直径・樹高・構成比を1組にして開き、元の保存先は残す", () => {
  const storage = memory();
  const v3 = { format: "timber-production-cost", version: 3, calcVersion: "2026-12-21", business: {},
    districts: [{ id: "d1", name: "施業地1", species: {
      sugi: { standing: 750, dbh: 30, height: null, ratios: null, prices: null },
      hinoki: { standing: 250, dbh: null, height: null, ratios: { A: 10, B: 10, C: 10 }, prices: null } }, standingTotal: null }],
    plans: [], adjustments: { k: {} }, selection: { planId: "example-mechanical", baseId: null } };
  const old = JSON.stringify(v3);
  storage.setItem("timber-production-cost:v3", old);
  assert.equal(loadsOld(storage), true);
  const saved = load(storage);
  const d = saved.districts[0];
  assert.deepEqual([saved.version, d.standingTotal, d.sugiShare, d.dbh, d.height], [4, 1000, 75, 27.4, null]);
  assert.deepEqual(d.species.hinoki.ratios, { A: 10, B: 10, C: 10 });
  save(saved, storage);
  assert.equal(storage.getItem("timber-production-cost:v3"), old);
  assert.equal(loadsOld(storage), false);
  assert.deepEqual(load(storage), saved);
});

test("v3 で直径・樹高が空欄、合計材積だけの施業地は、空欄のまま合計を引き継ぐ", () => {
  const d = upgradeSaved({ format: "timber-production-cost", version: 3,
    districts: [{ id: "d1", standingTotal: 600, species: { sugi: {}, hinoki: {} } }], plans: [] }).districts[0];
  assert.deepEqual([d.standingTotal, d.sugiShare, d.dbh, d.height], [600, null, null, null]);
});
// 前の版は、経営体の単価か比率を1樹種だけ変えると画面が止まり、そのままブラウザに残った。その保存データも開けるようにする。
test("v3 で経営体の単価・比率が1樹種だけでも、残りは標準値で計算する", () => {
  const storage = memory();
  storage.setItem("timber-production-cost:v3", JSON.stringify({ format: "timber-production-cost", version: 3, calcVersion: "2026-12-21",
    business: { prices: { hinoki: { A: 18000 } }, ratios: { hinoki: { A: 35, B: 30, C: 15 } } },
    districts: [], plans: [], adjustments: { k: {} }, selection: { planId: "example-mechanical", baseId: "example-manual" } }));
  const saved = load(storage);
  for (const id of ["example-mechanical", "example-manual"]) {
    const { errors, input, result } = compute(saved, id);
    assert.deepEqual(errors, []);
    assert.deepEqual([input.business.prices.hinoki.A, input.business.prices.sugi.A], [18000, 15000]);
    assert.ok(Number.isFinite(result.district.money.profit));
  }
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

test("経営体の設定を含まないファイルを「使う」で開いても、今の設定は消えない", () => {
  const from = blankSaved();
  duplicatePlan(from, "example-mechanical");
  const to = blankSaved();
  to.business.salary = 4000000;
  to.adjustments.k.fell = 1.2;
  const without = exportFile(from, { business: false });
  const { includesBusiness, ...older } = without; // 印の無い前の版のファイル
  for (const file of [without, older]) {
    assert.equal(importFile(to, file, { useBusiness: true }).noBusiness, true);
    assert.deepEqual([to.business.salary, to.adjustments.k.fell], [4000000, 1.2]);
  }
  assert.equal(importFile(to, exportFile(from), { useBusiness: true }).noBusiness, false);
  assert.deepEqual(to.business, {}, "含めて保存した標準値のままの設定は、そのまま使う");
});

test("壊れたファイルや、HTML になる文字を含むファイルは読まず、今の保存データを変えない", () => {
  const from = blankSaved();
  duplicatePlan(from, "example-mechanical");
  const good = exportFile(from);
  const change = (fn) => { const file = structuredClone(good); fn(file); return file; };
  const to = blankSaved();
  const before = structuredClone(to);
  for (const file of [null, change((f) => { f.plans.push(null); }), change((f) => { delete f.districts; }), change((f) => { delete f.plans[0].rows; }),
    change((f) => { delete f.plans[0].rows[0].workers; }), change((f) => { f.plans[0].rows[1].machines = ["<img src=x onerror=alert(1)>:1"]; }),
    change((f) => { f.business = { machines: { "<b>": {} } }; })]) {
    assert.equal(importFile(to, file).errors.length, 1);
    assert.deepEqual(to, before);
  }
  assert.deepEqual(importFile(to, change((f) => { f.plans[0].name = "A & B <案>"; })).errors, [], "名前には使える");
});
