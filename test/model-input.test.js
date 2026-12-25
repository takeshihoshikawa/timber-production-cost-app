import assert from "node:assert/strict";
import test from "node:test";
import { calculateSaved, checkSaved, exampleSaved, formatVersion } from "../src/model/index.js";

test("保存データ v3：シナリオと施業地を id で結び、保存の形の版と計算の版を持つ", () => {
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

test("名前が同じ施業地でも id が違えば別の施業地として計算する", () => {
  const saved = exampleSaved();
  const copy = structuredClone(saved.districts[0]);
  Object.assign(copy, { id: "example-2", name: saved.districts[0].name, example: false });
  copy.standingTotal = 2000;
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

test("前の保存データのフォワーダ 3 t・5 t は、4 t・6 t として読む（2026-12-17）", () => {
  const saved = exampleSaved();
  for (const plan of saved.plans) for (const row of plan.rows) row.machines = row.machines.map((m) => m.replace("forwarder-4t", "forwarder-3t"));
  saved.business.machines = { "forwarder-5t": { purchasePrice: 15000000 } };
  saved.business.owned = { workers: 4, machines: { chainsaw: 2, grapple: 1, winch: 1, "processor-025": 1, "forwarder-3t": 1 } };
  const result = calculateSaved(saved, "example-mechanical");
  assert.deepEqual(result.errors, []);
  assert.ok(result.district.crew.machines.includes("forwarder-4t:1"));
  assert.deepEqual(result.annual.shortages, []);
  const original = calculateSaved(exampleSaved(), "example-mechanical");
  assert.equal(result.district.costs.total, original.district.costs.total);
  // 経営体の 5 t の値は 6 t の値として読む
  const six = structuredClone(saved);
  for (const plan of six.plans) for (const row of plan.rows) row.machines = row.machines.map((m) => m.replace("forwarder-3t", "forwarder-6t"));
  const withSix = calculateSaved(six, "example-mechanical");
  assert.equal(withSix.district.rates.machines["forwarder-6t"].depreciation, (15000000 - 7500000) / 6, "購入補助は標準値と同じ 50%");
});

test("販売経費は 販売材積 × 円/m³ で費用に入り、直接費には入らない", () => {
  const saved = exampleSaved();
  const base = calculateSaved(saved, "example-mechanical").district;
  saved.business.salesExpense = 3000;
  const more = calculateSaved(saved, "example-mechanical").district;
  assert.equal(base.costs.salesExpense, 2000 * 800);
  assert.equal(more.costs.total - base.costs.total, 1000 * 800);
  assert.equal(more.costs.direct, base.costs.direct);
});
