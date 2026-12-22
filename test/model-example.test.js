import assert from "node:assert/strict";
import test from "node:test";
import { calculate } from "../src/model/index.js";
import { exampleSaved, inputFromSaved } from "../src/model/input.js";
import { planFromCrewType } from "../src/model/defaults.js";
import { fellOnePlan } from "./fixtures/fell-one.js";

// 計算仕様 6.1 の確かめる値（scripts/hand_check_example.py で実装とは別に手計算した値）。
// 日数は小数4桁、金額は円に丸めて書いてあるので、その幅で突き合わせる。
const days = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 5e-5, `${label}: ${actual} ≠ ${expected}`);
const yen = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 0.5, `${label}: ${actual} ≠ ${expected}`);
const sum = (values) => values.reduce((total, value) => total + value, 0);

// 6.1 の表は作業道開設の担当を除いて作業者を数える。テンプレートは作業道だけの1人が先頭（A）なので、外して詰める。
const down = (w) => String.fromCharCode(w.charCodeAt(0) - 1);
function withoutRoad(plan) {
  const rows = plan.rows.map((r) => (r.id === "road" ? { ...r, workers: [], machines: [] } : { ...r, workers: r.workers.map(down) }));
  return { ...plan, workers: plan.workers.slice(1).map(down), rows };
}

function examplePlans() {
  // (1)・(2) は伐倒1人の班。(5)・(3) がテンプレート。
  const mechanical = fellOnePlan("mechanical");
  const manual = fellOnePlan("manual");
  // (5) 機械造材＋伐倒2人：A・B 伐倒、C が木寄せと造材を兼務、D 集材
  const mechanical2 = { ...withoutRoad(planFromCrewType("mechanical")), id: "mechanical2" };
  // (3) 手造材＋伐倒2人：A・B 伐倒、C が木寄せと造材を兼務、D 造材、E 集材
  const shared = {
    id: "fell2-yard-buck", name: "手造材＋伐倒2人", districtId: "example", crewTypeId: "manual",
    rows: [
      { id: "road", workers: [], machines: [] },
      { id: "fell", workers: ["A", "B"], machines: ["chainsaw:1", "chainsaw:2"] },
      { id: "direct", workers: ["C"], machines: ["grapple:1"] },
      { id: "winch", workers: ["C"], machines: ["grapple:1", "winch:1"] },
      { id: "process", workers: ["C", "D"], machines: ["chainsaw:3", "chainsaw:4"] },
      { id: "carry", workers: ["E"], machines: ["forwarder-4t:1"] },
    ],
  };
  // (4) (3) の木寄せを伐倒の人（A）に替えたシナリオ
  const moved = structuredClone(shared);
  moved.id = "fell2-yard-fell";
  for (const row of moved.rows) if (row.id === "direct" || row.id === "winch") row.workers = ["A"];
  return { mechanical, manual, shared, moved, mechanical2 };
}

function run(plan) {
  const saved = exampleSaved();
  saved.plans = [plan];
  const { input, errors } = inputFromSaved(saved, plan.id);
  assert.deepEqual(errors, []);
  const result = calculate(input, plan);
  assert.deepEqual(result.errors, []);
  return { input, result };
}

const expected = {
  mechanical: {
    stages: { fell: 37.8523, winch: 2.8736, process: 21.6481, carry: 14.441 },
    workers: { A: 37.8523, B: 24.5217, C: 14.441 }, H: 37.8523, bottleneck: [["stage", "fell"]],
    costs: [2285844, 739597, 757453, 489372, 366913, 149306, 87217, 2058329, 1600000, 1600000, 8905062], rate: 0.5644, profit: 5754938,
    stageCosts: { fell: [773693, 0], winch: [362569, 283980], process: [963384, 361350], carry: [943651, 583639] },
    perTeam: 4586.24, fixed: 30246633, margin: 13788.749, required: 2193.573,
  },
  manual: {
    stages: { fell: 37.8523, direct: 11.0051, winch: 2.8736, process: 27.6316, carry: 14.441 },
    workers: { A: 37.8523, B: 27.6316, C: 27.6316, D: 14.441 }, H: 37.8523, bottleneck: [["stage", "fell"]],
    costs: [3047792, 882731, 490219, 303719, 314262, 196557, 87217, 2058329, 1600000, 1600000, 9394377], rate: 0.4977, profit: 5265623,
    stageCosts: { fell: [773693, 0], direct: [499420, 206046], winch: [156569, 77980], process: [1164679, 318786], carry: [943651, 583639] },
    perTeam: 4586.24, fixed: 33082733, margin: 13795.498, required: 2398.082,
  },
  shared: {
    stages: { fell: 18.9262, direct: 11.0051, winch: 2.8736, process: 27.6316, carry: 14.441 },
    workers: { A: 18.9262, B: 18.9262, C: 27.6316, D: 27.6316, E: 14.441 }, H: 27.6316, bottleneck: [["stage", "process"]],
    costs: [2781055, 615995, 366427, 179927, 290712, 196557, 63667, 1502550, 1600000, 1600000, 8400969], rate: 0.4063, profit: 6259031,
    stageCosts: { fell: [1129570, 355877], direct: [364569, 71195], winch: [114293, 35704], process: [850199, 4306], carry: [688851, 328840] },
    perTeam: 6282.65, fixed: 37518167, margin: 13795.498, required: 2719.595,
  },
  moved: {
    stages: { fell: 25.8655, direct: 11.0051, winch: 2.8736, process: 20.6923, carry: 14.441 },
    workers: { A: 25.8655, B: 25.8655, C: 20.6923, D: 20.6923, E: 14.441 }, H: 25.8655, bottleneck: [["stage", "fell"]],
    costs: [2603298, 438237, 343006, 156506, 286643, 196557, 59598, 1406512, 1600000, 1600000, 8095613], rate: 0.4031, profit: 6564387,
    stageCosts: { fell: [778000, 4306], direct: [355426, 62052], winch: [110685, 32096], process: [1057371, 211479], carry: [644822, 284810] },
    perTeam: 6711.64, fixed: 37518167, margin: 13795.498, required: 2719.595,
  },
  mechanical2: {
    stages: { fell: 18.9262, winch: 2.8736, process: 21.6481, carry: 14.441 },
    workers: { A: 18.9262, B: 18.9262, C: 24.5217, D: 14.441 }, H: 24.5217, bottleneck: [["worker", "C"]],
    costs: [1974436, 428189, 498306, 230225, 336197, 149306, 56502, 1333437, 1600000, 1600000, 7548184], rate: 0.4423, profit: 7111816,
    stageCosts: { fell: [1002436, 228743], winch: [234882, 156292], process: [624104, 22070], carry: [611321, 251309] },
    perTeam: 7079.45, fixed: 34682067, margin: 13788.749, required: 2515.244,
  },
};

test("工程のボトルネックと作業者のボトルネックを分けて返し、拘束日数を決めた側を示す", () => {
  const plans = examplePlans();
  const want = {
    mechanical2: { stage: ["process"], worker: ["C"], heldBy: "worker" },
    shared: { stage: ["process"], worker: ["C", "D"], heldBy: "stage" },
    moved: { stage: ["fell"], worker: ["A", "B"], heldBy: "stage" },
  };
  for (const [key, w] of Object.entries(want)) {
    const { hold } = run(plans[key]).result.district;
    assert.deepEqual(hold.stageBottlenecks, w.stage, `${key} 工程`);
    assert.deepEqual(hold.workerBottlenecks.sort(), w.worker, `${key} 作業者`);
    assert.equal(hold.heldBy, w.heldBy, `${key} 拘束日数を決めた側`);
  }
});

test("車両系のテンプレートは、計算仕様 6.1 の (5) と (3) の割り当て", () => {
  const { mechanical2, shared } = examplePlans();
  for (const [type, want] of [["manual", shared], ["mechanical", mechanical2]]) {
    const template = planFromCrewType(type);
    assert.deepEqual(template.rows[0], { id: "road", workers: ["A"], machines: ["backhoe:1"] }, type);
    assert.deepEqual(withoutRoad(template).rows.slice(1), want.rows.slice(1), type);
  }
});

test("例の団地の5つのシナリオは、計算仕様 6.1 の手計算と一致する", () => {
  const plans = examplePlans();
  for (const [key, want] of Object.entries(expected)) {
    const { result } = run(plans[key]);
    const d = result.district;
    assert.equal(d.volumes.salesVolume, 800);
    yen(d.money.sales, 10700000, `${key} 売上`);
    assert.equal(d.volumes.residue, 200);
    yen(d.subsidy.amount, 4760000, `${key} 補助`);
    for (const [id, value] of Object.entries(want.stages)) days(d.rows.find((row) => row.id === id).days, value, `${key} ${id}`);
    for (const [w, value] of Object.entries(want.workers)) days(d.hold.workerDays[w], value, `${key} 作業者 ${w}`);
    days(d.hold.days, want.H, `${key} H`);
    assert.deepEqual(d.hold.bottlenecks.map(({ kind, id }) => [kind, id]), want.bottleneck, key);
    const c = d.costs;
    const k = c.byCategory;
    const rows = [k.labor, c.waiting.labor, k.depreciation, c.waiting.machines, k.repairSupplies, k.fuel, k.transport, k.overhead, k.delivery, k.salesExpense, c.total];
    rows.forEach((value, i) => yen(value, want.costs[i], `${key} 費用の行 ${i}`));
    // 工程別：作業した分 ＋ その工程に付けた待ちの分、うち待ち時間相当額
    for (const [id, [total, waiting]] of Object.entries(want.stageCosts)) {
      const r = c.rows.find((x) => x.id === id);
      yen(r.labor + r.depreciation + r.waitingLabor + r.waitingDepreciation, total, `${key} 工程別 ${id}`);
      yen(r.waitingLabor + r.waitingDepreciation, waiting, `${key} 工程別 ${id} うち待ち`);
    }
    assert.ok(Math.abs(c.overhead.rate - want.rate) < 5e-5, `${key} 率`);
    yen(d.money.profit, want.profit, `${key} 利益`);
    const a = result.annual;
    assert.equal(a.teams, 1);
    assert.ok(Math.abs(a.perTeam - want.perTeam) < 0.005, `${key} 年間能力 ${a.perTeam}`);
    assert.deepEqual(a.limitedBy, [{ kind: "workDays", days: 217 }]);
    // 手持ちはシナリオの班に合わせる（班そのもの）ので、余りも不足も無い。
    assert.equal(a.owned.mode, "plan");
    assert.equal(a.unusedWorkers, 0);
    assert.deepEqual(a.unusedMachines, {});
    assert.deepEqual(a.shortages, []);
    yen(a.fixed.total, want.fixed, `${key} 固定費`);
    assert.ok(Math.abs(a.margin.total - want.margin) < 0.005, `${key} 限界利益`);
    assert.ok(Math.abs(a.required.volume - want.required) < 0.005, `${key} 必要量`);
  }
});

test("費用は工程別・費目別のどちらで足しても、団地の費用に一致する", () => {
  for (const plan of Object.values(examplePlans())) {
    const c = run(plan).result.district.costs;
    const byRow = sum(c.rows.flatMap((r) => [r.labor, r.depreciation, r.waitingLabor, r.waitingDepreciation, r.repair, r.fuel, r.wear])) +
      c.suppliesTransport.supplies + c.suppliesTransport.transport + c.overhead.amount + c.delivery + c.salesExpense;
    assert.ok(Math.abs(byRow - c.total) < 1e-6);
    assert.ok(Math.abs(sum(Object.values(c.byCategory)) - c.total) < 1e-6);
  }
});

// 計算仕様 8章「団地の費用と年間の費用の一致」。手持ちに収まる・日額方式・団地の数は年間能力いっぱい。
test("年間能力いっぱいの団地の費用に仕事のない日の費用を足すと、費目ごとに年間の費用に一致する", () => {
  for (const plan of Object.values(examplePlans())) {
    const { input, result } = run(plan);
    const { district: d, annual: a } = result;
    const b = input.business;
    const n = a.districtsPerYear; // 年間に伐出する団地の数（端数のまま）
    const near = (left, right, label) => assert.ok(Math.abs(left - right) < 1e-4, `${plan.id} ${label}: ${left} ≠ ${right}`);
    assert.ok(a.idlePersonDays >= -1e-9);
    const workPersonDays = sum(d.rows.map((row) => row.personDays));
    const waitPersonDays = sum(Object.values(d.hold.waitingWorkers));
    near(a.owned.workers * b.workDays * d.rates.labor,
      n * (workPersonDays + waitPersonDays) * d.rates.labor + a.idlePersonDays * d.rates.labor, "人件費");
    near(a.fixed.labor, n * (d.costs.work.labor + d.costs.waiting.labor) + a.idlePersonDays * d.rates.labor, "人件費（円）");
    near(a.fixed.management, n * d.costs.overhead.amount + a.idlePersonDays * d.rates.management, "管理費");
    near(a.fixed.supplies + a.fixed.transport,
      n * (d.costs.suppliesTransport.supplies + d.costs.suppliesTransport.transport) + a.idlePersonDays * (d.rates.supplies + d.rates.transport), "資材費・回送費");
    // 償却費：手持ちの機械の種類ごと
    let idleDepreciation = 0;
    for (const [type, idle] of Object.entries(a.idleMachineDays)) {
      assert.ok(idle >= -1e-9, `${plan.id} ${type} の仕事のない日 ${idle}`);
      idleDepreciation += idle * d.rates.machines[type].daily;
    }
    near(a.fixed.depreciation, n * (d.costs.work.depreciation + d.costs.waiting.machines) + idleDepreciation, "償却費");
  }
});

test("待ち時間は負にならず、H は工程・作業者・機械の日数の最大", () => {
  for (const plan of Object.values(examplePlans())) {
    const { hold } = run(plan).result.district;
    for (const value of [...Object.values(hold.waitingWorkers), ...Object.values(hold.waitingMachines)]) assert.ok(value >= 0);
    assert.ok(Object.values(hold.workerDays).some((value) => Math.abs(value - hold.days) < 1e-9) ||
      hold.bottlenecks.some(({ kind }) => kind === "stage"));
  }
});

test("入力例（examples/example-plans.json）は、6.1 の (5)・(3)・(4) と同じ費用になる", async () => {
  const { readFile } = await import("node:fs/promises");
  const { calculateSaved, checkSaved, calcVersion } = await import("../src/model/index.js");
  const file = JSON.parse(await readFile(new URL("../examples/example-plans.json", import.meta.url), "utf8"));
  assert.deepEqual(checkSaved(file), []);
  assert.equal(file.calcVersion, calcVersion);
  const totals = Object.fromEntries(file.plans.map((p) => [p.id, calculateSaved(file, p.id).district.costs.total]));
  assert.deepEqual(Object.keys(totals), ["p-mechanical", "p-manual", "p-manual-yard-fell"]);
  yen(totals["p-mechanical"], expected.mechanical2.costs.at(-1), "機械造材");
  yen(totals["p-manual"], expected.shared.costs.at(-1), "手造材");
  yen(totals["p-manual-yard-fell"], expected.moved.costs.at(-1), "手造材（木寄せと伐倒を兼務）");
  // 機械造材と手造材はテンプレートのまま
  for (const id of ["mechanical", "manual"]) assert.deepEqual(file.plans.find((p) => p.id === `p-${id}`).rows, planFromCrewType(id).rows, id);
});

// 伐倒は分業するので、伐倒の1人に木寄せを兼ねさせても、
// 伐倒の人日を配り直して2人の日数がそろう。人日の合計（人件費）は変わらない。
test("分業する工程は、ほかを兼ねて忙しい人の分を手の空いた人が受け持ち、担当者の日数がそろう", () => {
  const { mechanical2 } = examplePlans();
  const plan = structuredClone(mechanical2);
  plan.id = "winch-by-B";
  for (const row of plan.rows) if (row.id === "winch") row.workers = ["B"];
  const before = run(mechanical2).result.district;
  const d = run(plan).result.district;
  const fell = d.rows.find((row) => row.id === "fell");
  const winch = d.rows.find((row) => row.id === "winch").days;
  days(d.hold.workerDays.A, d.hold.workerDays.B, "A と B");
  days(d.hold.workerDays.A, (2 * 18.926159 + winch) / 2, "そろった日数");
  days(fell.personDays, 2 * 18.926159, "伐倒の人日");
  days(fell.days, d.hold.workerDays.A, "伐倒の工程の日数は、長く受け持つ人の日数");
  yen(d.costs.work.labor, before.costs.work.labor, "人件費");
  // 機械の日数はチェーンソーごとに担当者と同じ
  days(d.hold.machineDays["chainsaw:1"], fell.shares.A, "チェーンソー1");
  days(d.hold.machineDays["chainsaw:2"], fell.shares.B, "チェーンソー2");
});
