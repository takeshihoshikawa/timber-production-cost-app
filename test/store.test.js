// 保存データの読み書き（web/store.js）。例のシナリオと例の団地は書き換えず、複製に移る。

import assert from "node:assert/strict";
import test from "node:test";
import {
  blankSaved, clearShown, duplicatePlan, editableDistrict, editablePlan, exportFile, findPlan, full, importFile, load, newPlanFromType,
  removeDistrict, removePlan, save, uniqueName,
} from "../web/store.js";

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
  storage.setItem("timber-production-cost:v3", "{壊れた");
  assert.deepEqual(load(storage), blankSaved());
  storage.setItem("timber-production-cost:v3", JSON.stringify({ format: "timber-production-cost", version: 2 }));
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

test("例の団地を書き換えると、同じ団地を使う保存したシナリオと比較中の2つのシナリオを新しい団地へ付け替える", () => {
  const saved = blankSaved();
  saved.selection = { planId: "example-manual", baseId: "example-mechanical" };
  const district = editableDistrict(saved);
  assert.notEqual(district.id, "example");
  assert.equal(district.example, false);
  assert.equal(district.name, "例の団地（2）");
  const cur = findPlan(saved, saved.selection.planId);
  const base = findPlan(saved, saved.selection.baseId);
  assert.equal(cur.districtId, district.id);
  assert.equal(base.districtId, district.id);
  assert.equal(editableDistrict(saved), district); // 2回目は同じ団地
});

test("シナリオAだけ変えるときは、シナリオAだけを複製した団地へ移す", () => {
  const saved = blankSaved();
  const district = editableDistrict(saved);
  saved.selection.baseId = duplicatePlan(saved, saved.selection.planId).id;
  const only = editableDistrict(saved, { onlyThis: true });
  assert.notEqual(only.id, district.id);
  assert.equal(findPlan(saved, saved.selection.planId).districtId, only.id);
  assert.equal(findPlan(saved, saved.selection.baseId).districtId, district.id);
});

test("シナリオと団地を消す。団地を消すとその団地のシナリオも消え、選んでいるシナリオを付け替える", () => {
  const saved = blankSaved();
  const district = editableDistrict(saved);
  const planId = saved.selection.planId;
  const other = newPlanFromType(saved, "manual", district.id);
  assert.equal(other.name, "シナリオ2");
  saved.selection.baseId = other.id;
  removePlan(saved, other.id);
  assert.equal(saved.selection.baseId, null);
  removeDistrict(saved, district.id);
  assert.equal(saved.districts.length, 0);
  assert.equal(saved.plans.length, 0);
  assert.equal(findPlan(saved, planId), null);
  assert.equal(saved.selection.planId, "example-mechanical");
});

test("同じ名前には（2）（3）を付ける", () => {
  assert.equal(uniqueName("シナリオ", []), "シナリオ（2）");
  assert.equal(uniqueName("シナリオ（2）", ["シナリオ（2）"]), "シナリオ（3）");
});

test("書き出して読み込むと、団地とシナリオを新しい id で足し、シナリオは読み込んだ団地を指す", () => {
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

test("例の団地を使うシナリオは、開き直しても消えない", () => {
  const saved = blankSaved();
  duplicatePlan(saved, "example-mechanical");
  const storage = new Map();
  save(saved, { setItem: (k, v) => storage.set(k, v) });
  const loaded = load({ getItem: (k) => storage.get(k) });
  assert.equal(loaded.plans.length, 1);
  assert.equal(loaded.plans[0].districtId, "example");
});

test("例の団地を使うシナリオは、書き出して読み込める", () => {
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

test("表示中のシナリオのクリアは、AとBとそれだけが使う団地を消し、ほかは残す", () => {
  const saved = blankSaved();
  saved.business.salary = 4000000;
  const other = duplicatePlan(saved, "example-manual"); // 例の団地を使う、表示していないシナリオ
  const district = editableDistrict(saved, { onlyThis: true });
  assert.equal(saved.selection.baseId, null);
  clearShown(saved);
  assert.deepEqual(saved.plans.map((p) => p.id), [other.id]);
  assert.ok(!saved.districts.some((d) => d.id === district.id));
  assert.deepEqual(saved.selection, blankSaved().selection);
  assert.equal(saved.business.salary, 4000000);
});
