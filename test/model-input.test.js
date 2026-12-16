import assert from "node:assert/strict";
import test from "node:test";
import { calculateSaved, checkSaved, exampleSaved, formatVersion } from "../src/model/index.js";

test("保存データ v3：シナリオと団地を id で結び、保存の形の版と計算の版を持つ", () => {
  const saved = exampleSaved();
  assert.equal(saved.version, formatVersion);
  assert.equal(typeof saved.calcVersion, "string");
  assert.deepEqual(checkSaved(saved), []);
  assert.ok(saved.plans.every(({ districtId }) => districtId === "example"));
  // JSON に書き出して読み込んでも同じ結果
  const copy = JSON.parse(JSON.stringify(saved));
  assert.equal(calculateSaved(copy, "example-manual").district.costs.total, calculateSaved(saved, "example-manual").district.costs.total);
});

test("v2 や別の形のファイルは読まず、理由を返す", () => {
  assert.deepEqual(checkSaved({ format: "timber-production-cost", version: 2 }), [{ id: "unsupportedVersion", values: { version: 2 } }]);
  assert.deepEqual(checkSaved({ plans: [] }), [{ id: "notSavedData", values: {} }]);
  const broken = exampleSaved();
  broken.plans[0].districtId = "gone";
  assert.deepEqual(checkSaved(broken), [{ id: "planDistrictMissing", values: { plan: "example-mechanical", district: "gone" } }]);
  assert.equal(calculateSaved(broken, "example-mechanical").errors[0].id, "planDistrictMissing");
});

test("名前が同じ団地でも id が違えば別の団地として計算する", () => {
  const saved = exampleSaved();
  const copy = structuredClone(saved.districts[0]);
  Object.assign(copy, { id: "example-2", name: saved.districts[0].name, example: false });
  copy.species.sugi.standing = 1000;
  saved.districts.push(copy);
  saved.plans.push({ ...structuredClone(saved.plans[0]), id: "copy", districtId: "example-2" });
  assert.ok(calculateSaved(saved, "copy").district.volumes.salesVolume > calculateSaved(saved, "example-mechanical").district.volumes.salesVolume);
});

test("社会保険は空欄なら 給与 × 21.0%、入れたらその値を使う", async () => {
  const { inputFromSaved } = await import("../src/model/input.js");
  const saved = exampleSaved();
  saved.business = { salary: 4000000 };
  assert.ok(Math.abs(inputFromSaved(saved, "example-mechanical").input.business.benefits - 840000) < 1e-6);
  saved.business.benefits = 500000;
  assert.equal(inputFromSaved(saved, "example-mechanical").input.business.benefits, 500000);
});
