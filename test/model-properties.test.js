import assert from "node:assert/strict";
import test from "node:test";
import { calculate, calculateSaved, defaultMachines, dropsRoad, measuredKeys, unitProductivity, unitRows, upgradeBusiness } from "../src/model/index.js";
import { exampleSaved, inputFromSaved, readBusiness, readDistrict } from "../src/model/input.js";
import { fellOnePlan, fellOneSaved } from "./fixtures/fell-one.js";
import { stemVolume } from "../src/model/stem-volume.js";

const near = (actual, expected, label = "") => assert.ok(Math.abs(actual - expected) < 1e-7, `${label} ${actual} ≠ ${expected}`);
const row = (result, id) => result.district.rows.find((r) => r.id === id);

// 「保有する人数と台数を指定する」の例：5人と車両系の機械。
const entered = () => ({ workers: 5, machines: { "processor-025": 1, grapple: 1, winch: 1, "forwarder-4t": 1, backhoe: 1, chainsaw: 4 } });
const withOwned = (edit = () => {}) => (s) => { s.business.owned = entered(); edit(s); };

// 車両系のシナリオは伐倒1人の班（test/fixtures/fell-one.js）で確かめる。値は計算仕様 6.1 の (1)・(2) の班のもの。
function run(edit = () => {}, planId = "example-mechanical") {
  const saved = fellOneSaved();
  edit(saved);
  return calculateSaved(saved, planId);
}

test("保有する人と機械をシナリオの班に合わせる（初期）：機械を替えても不足は出ず、班1日あたりの一般管理費は班の人数によらない", () => {
  const mechanical = run();
  const a = mechanical.annual;
  assert.equal(a.owned.mode, "plan");
  assert.equal(a.owned.workers, 3);
  assert.deepEqual(a.owned.machines, { chainsaw: 1, grapple: 1, winch: 1, "processor-025": 1, "forwarder-4t": 1 });
  assert.equal(a.teams, 1);
  assert.equal(a.unusedWorkers, 0);
  assert.deepEqual(a.shortages, []);
  // 造材の機械を 0.45型に替えても不足は出ない
  const swapped = run((s) => {
    for (const r of s.plans.find((p) => p.id === "example-mechanical").rows) {
      if (r.id === "process") r.machines = ["processor-045:1"];
    }
  });
  assert.deepEqual(swapped.errors, []);
  assert.deepEqual(swapped.annual.shortages, []);
  assert.equal(swapped.annual.owned.machines["processor-045"], 1);
  // 班1日あたりの一般管理費 ＝ 年額 ÷ 勤務日数（3人の班も4人の班も同じ）
  const manual = run(() => {}, "example-manual");
  const b = inputFromSaved(exampleSaved(), "example-mechanical").input.business;
  for (const r of [mechanical, manual]) {
    near(r.district.rates.management * r.annual.owned.workers, b.managementTotal / b.workDays, "班1日あたりの一般管理費");
  }
  // 架線系の班も、保有する人と機械に合わせるので年間の値が出る
  const tower = run(() => {}, "example-tower").annual;
  assert.deepEqual(tower.shortages, []);
  assert.ok(tower.required.volume > 0);
});

test("保有する人数と台数を指定したときの余り：機械造材では2人が班に入らず、手造材ではプロセッサを使わない（計算仕様 9章）", () => {
  const mechanical = run(withOwned()).annual;
  assert.equal(mechanical.owned.mode, "entered");
  assert.equal(mechanical.unusedWorkers, 2);
  assert.deepEqual(mechanical.unusedMachines, { chainsaw: 3, backhoe: 1 });
  const manual = run(withOwned(), "example-manual").annual;
  assert.equal(manual.unusedWorkers, 1);
  assert.deepEqual(manual.unusedMachines, { "processor-025": 1, chainsaw: 1, backhoe: 1 });
  // 使わない人と機械の給与・償却は固定費に残る
  assert.equal(mechanical.fixed.total, manual.fixed.total);
});

test("保有数の不足：割り当てが保有数を超えたら施業地の費用は出し、組める班 0・年間能力 0、必要量は出さない", () => {
  const result = run(withOwned(), "example-tower");
  assert.deepEqual(result.errors, []);
  assert.ok(result.district.costs.total > 0);
  const a = result.annual;
  assert.equal(a.teams, 0);
  assert.equal(a.capacity, 0);
  assert.equal(a.required, null);
  assert.equal(a.requiredReason, "shortage");
  assert.deepEqual(a.shortages, [
    { kind: "workers", needed: 6, owned: 5 },
    { kind: "machine", type: "tower", needed: 1, owned: 0 },
    { kind: "machine", type: "processor-045", needed: 1, owned: 0 },
  ]);
  // 作業者を増やしても、保有する台数が足りない機械があれば 0 のまま
  const more = run((s) => { s.business.owned = { workers: 6, machines: { chainsaw: 2, "processor-045": 1 } }; }, "example-tower").annual;
  assert.deepEqual(more.shortages, [{ kind: "machine", type: "tower", needed: 1, owned: 0 }]);
});

test("組める班の数は、人と機械の種類ごとに組める数の小さい方", () => {
  const a = run((s) => {
    s.business.owned = { workers: 7, machines: { chainsaw: 4, "processor-025": 2, grapple: 2, winch: 2, "forwarder-4t": 2 } };
  }).annual;
  assert.equal(a.teams, 2); // 7人 ÷ 3人 ＝ 2、機械はどれも 2組
  near(a.capacity, 2 * a.perTeam);
  assert.equal(a.unusedWorkers, 1);
});

test("林地残材：A＋B＋C の残りは搬出せず、売上と材積に比例する費用だけが減る（計算仕様 3章）", () => {
  const base = run();
  // ヒノキの C材を出さない（30・30・0）。ヒノキの林地残材は 20% → 40%
  const result = run((s) => { s.districts[0].species.hinoki.ratios = { A: 30, B: 30, C: 0 }; });
  assert.deepEqual(result.errors, []);
  const v = result.district.volumes;
  near(v.salesVolume, 800 - 500 * 0.2);
  near(v.residue, 200 + 500 * 0.2);
  near(v.perSpecies.hinoki.residue, 200);
  // 伐倒は立木の全量を扱うので日数は変わらない
  near(row(result, "fell").days, row(base, "fell").days, "伐倒");
  near(result.district.money.sales, 10700000 - 500 * 0.2 * 7000);
  near(result.district.costs.delivery, 700 * 2000);
});

test("A／B／C 32/32/16・補助率 71% の機械造材は、確かめた値と同じになる", () => {
  // 保有5人。計算を変えてこの値が動いたら、動いた理由を確かめる。
  const r = run(withOwned((s) => {
    for (const sp of ["sugi", "hinoki"]) s.districts[0].species[sp].ratios = { A: 32, B: 32, C: 16 };
    s.business.ratios = { sugi: { A: 32, B: 32, C: 16 }, hinoki: { A: 32, B: 32, C: 16 } };
    s.business.subsidyRate = 71;
  }));
  near(r.district.volumes.salesVolume, 800);
  near(r.district.hold.days, 36.371381551637946, "拘束日数");
  near(r.district.costs.total, 7933898.577611179, "費用");
  near(r.district.money.sales, 11040000, "売上");
  near(r.annual.required.volume, 2765.478252725685, "必要量");
  near(r.annual.breakEven.volume, r.annual.required.volume, "目標利益 0 なら損益分岐点と同じ");
});

test("損益分岐点は目標利益を変えても動かず、そのときの利益は 0 になる", () => {
  const zero = run().annual;
  const goal = run((s) => { s.business.targetProfit = 5e6; s.business.annualArea = zero.breakEven.area; }).annual;
  near(goal.breakEven.volume, zero.breakEven.volume);
  near(goal.required.volume - goal.breakEven.volume, 5e6 / goal.margin.total);
  assert.ok(Math.abs(goal.year.secured.profit) < 1e-3);
});

test("A／B／C の合計が 100% を超える、または 0 のときは止める", () => {
  assert.equal(run((s) => { s.districts[0].species.sugi.ratios = { A: 50, B: 40, C: 20 }; }).errors[0].id, "ratioOver100");
  assert.equal(run((s) => { s.districts[0].species.sugi.ratios = { A: 0, B: 0, C: 0 }; }).errors[0].id, "ratioZero");
  // 立木材積が 0 の樹種は、合計が 0 でもよい
  assert.deepEqual(run((s) => { s.districts[0].species.sugi.ratios = { A: 0, B: 0, C: 0 }; s.districts[0].sugiShare = 0; }).errors, []);
  const business = run((s) => { s.business.ratios = { sugi: { A: 60, B: 40, C: 20 }, hinoki: { A: 30, B: 30, C: 20 } }; });
  assert.ok(business.errors.some(({ id }) => id === "businessRatioOver100"));
});

test("樹種構成が空欄なら経営体の混交比。立木材積が空欄なら誤り", () => {
  const total = run((s) => { s.districts[0].sugiShare = null; });
  near(total.district.volumes.perSpecies.sugi.standing, 500);
  const sugi = run((s) => { s.districts[0].sugiShare = 80; });
  near(sugi.district.volumes.perSpecies.sugi.standing, 800);
  near(sugi.district.volumes.perSpecies.hinoki.standing, 200);
  const none = run((s) => { s.districts[0].standingTotal = null; });
  assert.equal(none.errors[0].id, "standingMissing");
});

test("値を出せない入力は止め、理由を id で返す", () => {
  assert.equal(run((s) => { s.business.workDays = 0; }).errors[0].id, "mustBePositive");
  assert.equal(run((s) => { s.business.owned = { workers: 0, machines: {} }; }).errors[0].id, "mustBePositive");
  // チェーンソーの作業は1人1台
  const broken = run((s) => { s.plans[0].rows.find((r) => r.id === "fell").workers = ["A", "D"]; });
  assert.deepEqual(broken.errors, [{ id: "chainsawPerWorker", values: { row: "fell" } }]);
});

test("調整係数 k は式の日生産性に掛ける（計算仕様 5章）", () => {
  const base = run();
  const slow = run((s) => { s.adjustments.k.fell = 0.5; });
  near(row(slow, "fell").days, 2 * row(base, "fell").days);
  near(row(slow, "process").days, row(base, "process").days);
  assert.equal(run((s) => { s.adjustments.k.fell = 0; }).errors[0].id, "mustBePositive");
});

test("実測値を入れた工程は、式と調整係数の代わりにその値を使い、ほかの工程は変わらない（計算仕様 5章）", () => {
  const base = run();
  const set = (edit) => run((s) => { s.adjustments.measured = {}; edit(s.adjustments); });
  const volume = base.district.volumes.salesVolume;
  const fell = set((x) => { x.measured.fell = 20; x.k.fell = 0.5; });
  near(row(fell, "fell").days, volume / (20 * row(base, "fell").workers.length));
  near(row(fell, "process").days, row(base, "process").days);
  near(row(set((x) => { x.measured["forwarder-4t"] = 40; }), "carry").days, volume / 40);
  // 使っていない大きさの機械・人数の実測値は効かない
  near(row(set((x) => { x.measured["forwarder-6t"] = 40; x.measured.winchPair = 5; }), "carry").days, row(base, "carry").days);
  near(row(set((x) => { x.measured.winchPair = 5; }), "winch").days, row(base, "winch").days);
  assert.equal(set((x) => { x.measured.fell = 0; }).errors[0].id, "mustBePositive");
});

test("観測範囲の外でも計算を止めず、注意を出す（スギ 40 cm は stemv の補正で単木材積を出す）", () => {
  const result = run((s) => { s.districts[0].dbh = 40; });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.notes[0], { id: "outOfRange", values: { formula: "fell", dbh: 40 } });
  const far = run((s) => { s.districts[0].distance = 400; });
  assert.ok(far.notes.some(({ values }) => values.formula === "forwarder"));
  assert.ok(stemVolume("sugi", 40, 21) > 0);
});

test("同じ機械を兼用すると日数を合算し、機械がボトルネックになりうる（計算仕様 6章）", () => {
  // 伐倒の A と手造材の B が同じチェーンソー1 を使う
  const result = run((s) => {
    const plan = fellOnePlan("manual");
    plan.rows.find((r) => r.id === "process").workers = ["B"];
    plan.rows.find((r) => r.id === "process").machines = ["chainsaw:1"];
    s.plans = [plan];
  }, "example-manual");
  const { hold } = result.district;
  near(hold.machineDays["chainsaw:1"], row(result, "fell").days + row(result, "process").days);
  assert.deepEqual(hold.bottlenecks.map(({ kind, id }) => [kind, id]), [["machine", "chainsaw:1"]]);
  near(hold.days, hold.machineDays["chainsaw:1"]);
});

test("造材の併用：プロセッサと手造材の日生産性を合算し、直取りは手造材の分だけ（計算仕様 4章）", () => {
  const result = run((s) => {
    const plan = fellOnePlan("manual");
    plan.rows.find((r) => r.id === "process").machines = ["processor-025:1", "chainsaw:2"];
    s.plans = [plan];
  }, "example-manual");
  assert.deepEqual(result.errors, []);
  const process = row(result, "process");
  assert.equal(process.mode, "mixed");
  // 並行作業なので、プロセッサだけ（機械造材の例）より早く終わる
  assert.ok(process.days > 0 && process.days < row(run(), "process").days);
  assert.deepEqual(process.workers, ["B", "C"]);
  // 直取りの材積 ＝ Σ 搬出 × (1 − ウインチ) × 手造材の割合
  assert.ok(row(result, "direct").volume < 800 * 0.9);
});

test("作業道開設は拘束日数に入れず、施業地で開設しても年間の値は変わらない", () => {
  const result = run((s) => {
    s.districts[0].roadLength = 250;
    s.plans[0].rows.find((r) => r.id === "road").workers = ["C"];
    s.plans[0].rows.find((r) => r.id === "road").machines = ["backhoe:1"];
  });
  assert.deepEqual(result.errors, []);
  near(result.district.road.days, 10);
  near(result.district.hold.days, row(run(), "fell").days);
  // 延長は既設の有無と面積、生産性は傾斜で変わるので、施業地の値を1年分に広げない
  assert.deepEqual(result.annual, run().annual);
  // 開設の延長があるのに担当がなければ誤り
  assert.equal(run((s) => { s.districts[0].roadLength = 250; }).errors[0].id, "roadNeedsBackhoe");
});

test("作業道の延長が 0 なら、担当があってもバックホウを保有する人と機械に入れない", () => {
  const result = run();
  assert.ok(result.district.crew.machines.every((a) => !a.startsWith("backhoe")));
  assert.equal(result.district.road.days, 0);
});

test("架線系の例のシナリオ（スイングヤーダ）も計算でき、索線数を切り上げる", () => {
  const result = run(() => {}, "example-swing");
  assert.deepEqual(result.errors, []);
  const setup = row(result, "setup");
  assert.equal(setup.geometry.lines, Math.ceil(10 / (75 * 2 * (10 + 15) / 10000) - 1e-10));
  assert.equal(result.district.system, "cable");
});

test("一般管理費を率で配ると、直接費 × 率 になり、年間では回収できる額と一般管理費の差を出す", () => {
  const result = run((s) => { s.business.overhead = { method: "rate", rate: 20 }; });
  const c = result.district.costs;
  near(c.overhead.amount, c.direct * 0.2);
  assert.ok(result.annual.overheadRecovery.difference < 0);
});

test("入力をそのまま calculate に渡しても同じ結果になる", () => {
  const saved = exampleSaved();
  const { input, plan } = inputFromSaved(saved, "example-manual");
  near(calculate(input, plan).district.costs.total, calculateSaved(saved, "example-manual").district.costs.total);
});

test("年間の売上と利益：必要な年間事業量で働けば利益は目標利益になり、収入から費用を引くと利益になる", () => {
  for (const planId of ["example-mechanical", "example-manual", "example-manualOneFeller", "example-tower", "example-swing"]) {
    const saved = exampleSaved();
    saved.business.targetProfit = 3000000;
    const r = calculateSaved(saved, planId);
    const a = r.annual;
    const y = a.year.capacity;
    assert.ok(y, planId);
    assert.ok(Math.abs(y.revenue - y.sales - y.subsidy) < 1e-6);
    assert.ok(Math.abs(y.revenue - y.ownerDelivery - y.variable - y.fixed - y.profit) < 1e-6);
    assert.ok(Math.abs(y.profitRate - y.profit / y.revenue) < 1e-12); // 割合の分母は収入（木材売上＋補助金）
    // V ＝ 必要な年間事業量なら利益 ＝ 目標利益
    saved.business.annualArea = a.required.area;
    const s2 = calculateSaved(saved, planId).annual.year.secured;
    assert.ok(Math.abs(s2.profit - saved.business.targetProfit) < 1e-3, planId);
  }
  // 年間の事業面積が空欄なら確保済みの列は出さない
  const saved = exampleSaved();
  delete saved.business.annualArea;
  assert.equal(calculateSaved(saved, "example-mechanical").annual.year.secured, null);
});

test("工程別の人件費＋償却費（待ちの分を含む）の和は、費目別の人件費＋償却費に一致する（テンプレートすべて）", () => {
  for (const id of ["mechanical", "manual", "tower", "swing"]) {
    const saved = exampleSaved();
    const c = calculateSaved(saved, `example-${id}`).district.costs;
    const byStage = c.rows.reduce((t, r) => t + r.labor + r.depreciation + r.waitingLabor + r.waitingDepreciation, 0);
    near(byStage, c.byCategory.labor + c.byCategory.depreciation, id);
    near(c.byCategory.labor + c.byCategory.depreciation, c.work.labor + c.work.depreciation + c.waiting.labor + c.waiting.machines, id);
  }
});

test("2つの工程を受け持つ機械の待ちは、工程ごとの作業日数の比で配る", () => {
  const d = calculateSaved(exampleSaved(), "example-manual").district;
  const direct = d.costs.rows.find((r) => r.id === "direct");
  const winch = d.costs.rows.find((r) => r.id === "winch");
  const wait = d.hold.waitingMachines["grapple:1"];
  const days = (id) => d.rows.find((r) => r.id === id).days;
  near(direct.waitingAssets["grapple:1"], wait * days("direct") / (days("direct") + days("winch")), "直取り");
  near(direct.waitingAssets["grapple:1"] + winch.waitingAssets["grapple:1"], wait, "合計");
});

test("架設・撤去は設計基準の人員を下限にし、人を足すと人日が一定のまま日数が縮む", () => {
  const setupDays = (workers) => {
    const saved = exampleSaved();
    const plan = saved.plans.find((p) => p.id === "example-swing");
    plan.rows.find((r) => r.id === "setup").workers = workers;
    const result = calculateSaved(saved, plan.id);
    return result.errors.length ? result.errors[0] : result.district.rows.find((r) => r.id === "setup");
  };
  const three = setupDays(["A", "B", "C"]);
  const five = setupDays(["A", "B", "C", "D", "E"]);
  near(five.days * 5, three.days * 3, "人日");
  near(three.days, three.geometry.days, "設計基準の人員なら設計基準の日数");
  assert.equal(setupDays(["C", "D"]).id, "setupCrewTooSmall");
});

test("3つ目の樹種は作業の日数を変えず、売上だけがその単価で変わる", () => {
  const base = run(withOwned(() => {}));
  const r = run(withOwned((s) => {
    s.districts[0].sugiShare = 50;
    s.districts[0].otherShare = 10;
    s.districts[0].species.other = { ratios: null, prices: { A: 25000, B: 12000, C: 7000 } };
  }));
  near(r.district.hold.days, base.district.hold.days, "拘束日数");
  near(r.district.volumes.perSpecies.other.standing, 100);
  near(r.district.volumes.perSpecies.sugi.standing, 400);
  near(r.district.money.sales - base.district.money.sales, 100 * 0.3 * 10000, "売上の差");
});

test("齢級は林齢から求める（1齢級は5年）。林齢が無ければ保存データの齢級を使う", () => {
  const ageOf = (subsidy) => {
    const saved = fellOneSaved();
    Object.assign(saved.districts[0].subsidy, subsidy);
    return readDistrict(saved.districts[0], readBusiness(saved.business).business).district.subsidy.age;
  };
  assert.equal(ageOf({ standAge: 35 }), 7);
  assert.equal(ageOf({ standAge: 36 }), 8);
  assert.equal(ageOf({ standAge: null, age: 9 }), 9);
});

test("施業地ごとに入れてあったフォワーダの値は、経営体の設定に移し、選んでいるシナリオの結果は変わらない", () => {
  const old = fellOneSaved();
  const district = { ...structuredClone(old.districts[0]), id: "d-old", field: { forwarderCondition: "mie", forwarderLoad: 3, winchShare: 20 } };
  old.districts.push(district);
  old.plans.push({ ...structuredClone(old.plans.find((p) => p.id === "example-mechanical")), id: "p-old", districtId: "d-old" });
  old.selection = { baseId: null, planId: "p-old" };
  const { input } = inputFromSaved(old, "p-old");
  assert.deepEqual(input.business.forwarder, { condition: "mie", loads: { "forwarder-4t": 3 } });
  assert.equal(input.district.field.winchShare, 0.2);
  assert.equal(row(calculateSaved(old, "p-old"), "carry").cycle.volume, 3);
  assert.equal(old.districts.at(-1).field.forwarderLoad, 3, "元のデータは書き換えない");
  assert.equal(calculateSaved({ ...old, business: { forwarder: { loads: { "forwarder-4t": 0 } } } }, "example-mechanical").errors[0].id, "mustBePositive");
});

test("所有者返却金と木材運搬費は、施業地で入れた値を使い、入れなければ経営体の値。年間は経営体の値で計算する", () => {
  const saved = fellOneSaved();
  const before = calculateSaved(saved, "example-mechanical");
  const volume = before.district.volumes.salesVolume;
  Object.assign(saved.districts[0], { ownerPayment: 0, delivery: 3500 });
  const after = calculateSaved(saved, "example-mechanical");
  assert.equal(after.district.money.owner, 0, "0 も入れた値として扱う");
  near(after.district.costs.delivery, 3500 * volume, "木材運搬費");
  near(after.district.money.profit - before.district.money.profit, (1000 - 1500) * volume, "利益の差");
  near(after.annual.required.volume, before.annual.required.volume, "必要な年間事業量");
  saved.districts[0].delivery = -1;
  assert.equal(calculateSaved(saved, "example-mechanical").errors[0].id, "invalidNumber");
});

test("作業道開設だけの担当者は、一般管理費を割る人数に入れない。道を少し開設しても1人日あたりの一般管理費は変わらない", () => {
  const of = (roadLength) => { const s = exampleSaved(); s.districts[0].roadLength = roadLength; return calculateSaved(s, "example-mechanical"); };
  const [none, short] = [of(0), of(1)];
  assert.equal(short.district.crew.workers.length, none.district.crew.workers.length + 1, "例では作業道の専任が1人いる前提");
  near(short.district.rates.management, none.district.rates.management);
  assert.ok(short.district.money.profit < none.district.money.profit);
});

test("立木材積 0 は誤りにする", () => {
  assert.deepEqual(run((s) => { s.districts[0].standingTotal = 0; }).errors.map(({ id }) => id), ["mustBePositive"]);
});

test("購入価格だけを変えると、購入補助も標準値と同じ割合で変わる。補助の無い機械は 0 のまま", () => {
  const machines = (given) => { const s = exampleSaved(); s.business.machines = given; return inputFromSaved(s, "example-mechanical").input.business.machines; };
  assert.equal(machines({ "processor-025": { purchasePrice: 9000000 } })["processor-025"].purchaseSubsidy, 4500000);
  assert.equal(machines({ "processor-025": { purchasePrice: 24000000, purchaseSubsidy: 10000000 } })["processor-025"].purchaseSubsidy, 10000000);
  assert.equal(machines({ grapple: { purchasePrice: 9000000 } }).grapple.purchaseSubsidy, 0);
});

test("年間の作業道開設：費用と補助は事業量に比例し、担当者とバックホウは開設するときだけ固定費に入る", () => {
  const at = (business) => { const s = exampleSaved(); Object.assign(s.business, business); return calculateSaved(s, "example-mechanical"); };
  const [none, r] = [at({ annualArea: 40 }), at({ annualArea: 40, roadLengthPerHectare: 100 })];
  const [x, y] = [none.annual, r.annual];
  assert.equal(y.owned.workers, x.owned.workers + 1);
  assert.equal(y.owned.machines.backhoe, 1);
  assert.equal(x.owned.machines.backhoe, undefined);
  const backhoe = r.district.rates.machines.backhoe;
  const perM3 = 100 / 80; // 1 m³ あたりの延長（m）
  near(y.margin.roadSubsidy, perM3 * 3000 * 0.68);
  near(y.margin.roadRunning, (perM3 / 25) * (backhoe.repairPerDay + backhoe.fuelPerDay));
  near(y.margin.total - x.margin.total, y.margin.roadSubsidy - y.margin.roadRunning);
  near(y.capacity, x.capacity, "生産能力は素材生産の値のまま");
  near(y.fixed.total - x.fixed.total, r.district.rates.labor * 217 + backhoe.depreciation);
  // 40 ha なら 4,000 m。1年分の開設として積み上げた額と同じになる
  near(y.year.secured.profit - x.year.secured.profit,
    4000 * 3000 * 0.68 - (4000 / 25) * (backhoe.repairPerDay + backhoe.fuelPerDay) - (y.fixed.total - x.fixed.total));
  for (const p of [y.year.secured, y.year.capacity]) near(p.revenue - p.ownerDelivery - p.variable - p.fixed, p.profit);
  near(y.breakEven.volume * y.margin.total, y.fixed.total);
  near(at({ annualArea: 60, roadLengthPerHectare: 100 }).annual.breakEven.volume, y.breakEven.volume, "損益分岐点は、確保済みの事業量によらない");
  near(y.road.limitVolume, (25 * 217 / 100) * 80);
  assert.equal(x.road.limitVolume, null);
  assert.deepEqual(r.district, none.district, "施業地の収支は変わらない");
  near(at({ roadLengthPerHectare: 100, roadSubsidyPerMeter: 0 }).annual.margin.roadSubsidy, 0, "0 も入れた値として扱う");
});

// 機械造材の利益は、年間の延長（m/年）で入れていた前の版（計算の版 2026-12-25.4）の結果。固定費・限界利益・損益分岐点は手計算
test("年間の作業道開設を 100 m/ha としたときの、同じ人数の手造材と機械造材の損益分岐点と利益", () => {
  const at = (id, annualArea) => { const s = exampleSaved(); Object.assign(s.business, { annualArea, roadLengthPerHectare: 100 }); return calculateSaved(s, id).annual; };
  const man = (v) => Math.round(v / 1e4);
  const [hand, machine] = [(ha) => at("example-manualOneFeller", ha), (ha) => at("example-mechanical", ha)];
  assert.deepEqual([hand(30), machine(30)].map((a) => [man(a.fixed.total), Math.round(a.margin.total), Math.round(a.breakEven.volume), a.owned.workers]), [[3763, 15903, 2366, 5], [3923, 15798, 2483, 5]]);
  assert.deepEqual([hand(30).year.secured.profit, ...[30, 40, 60].map((ha) => machine(ha).year.secured.profit)].map(man), [54, -131, 1133, 3660]);
  assert.ok(hand(60).salesVolume > hand(60).capacity && machine(60).salesVolume < machine(60).capacity);
});

test("前の版の年間の開設延長は、事業面積で割って ha あたりに直し、面積が無ければ落とす", () => {
  assert.deepEqual(upgradeBusiness({ annualArea: 40, annualRoadLength: 4000 }), { annualArea: 40, roadLengthPerHectare: 100 });
  assert.deepEqual(upgradeBusiness({ salesVolume: 3200, annualRoadLength: 4000 }), { annualArea: 40, roadLengthPerHectare: 100 });
  assert.deepEqual(upgradeBusiness({ annualRoadLength: 4000 }), {});
  assert.deepEqual([{ annualRoadLength: 4000 }, { annualRoadLength: 4000, annualArea: 40 }, { annualRoadLength: 0 }, {}, undefined].map(dropsRoad), [true, false, false, false, false]);
});

test("年間の作業道開設の担当者かバックホウが無ければ不足にし、保有数を入れたときは班の数によらず1組だけ使う", () => {
  const missing = run((s) => { s.business.roadLengthPerHectare = 100; }).annual;
  assert.deepEqual(missing.shortages, [{ kind: "road" }]);
  assert.equal(missing.capacity, 0);
  const saved = exampleSaved();
  Object.assign(saved.business, { roadLengthPerHectare: 100, owned: { workers: 9, machines: { chainsaw: 4, "processor-025": 2, grapple: 2, winch: 2, "forwarder-4t": 2, backhoe: 1 } } });
  const a = calculateSaved(saved, "example-mechanical").annual;
  assert.deepEqual([a.shortages, a.teams, a.unusedWorkers, a.unusedMachines], [[], 2, 0, {}]);
});

test("施業地の作業道開設の生産性は、入れれば経営体の値の代わりに使い、年間の計算には使わない", () => {
  const at = (roadDaily) => { const s = exampleSaved(); Object.assign(s.districts[0], { roadLength: 300, roadDaily }); s.business.roadLengthPerHectare = 100; return calculateSaved(s, "example-mechanical"); };
  near(at(null).district.road.days, 12);
  near(at(50).district.road.days, 6);
  assert.deepEqual(at(50).annual, at(null).annual);
  assert.equal(at(0).errors[0].id, "mustBePositive");
});

test("年間の事業量は面積で入れ、ha あたり販売材積を掛けて販売材積にする。前に入れた販売材積は面積に直す", () => {
  const read = (business) => { const s = exampleSaved(); s.business = business; return inputFromSaved(s, "example-mechanical").input.business; };
  assert.equal(read({ annualArea: 40 }).salesVolume, 3200);
  assert.equal(read({ annualArea: 40, volumePerHectare: 70 }).salesVolume, 2800);
  assert.equal(read({}).salesVolume, null);
  assert.deepEqual([read({ salesVolume: 3000 }).annualArea, read({ salesVolume: 3000 }).salesVolume], [37.5, 3000]);
  assert.equal(read({ salesVolume: 3500, volumePerHectare: 70 }).annualArea, 50);
});

test("ウインチの材積割合が 0% なら、木寄せの担当が残っていても、使わない機械と人の費用を入れない", () => {
  for (const id of ["example-mechanical", "example-manual"]) {
    const at = (clear) => {
      const s = exampleSaved();
      s.districts[0].field.winchShare = 0;
      if (clear) Object.assign(s.plans.find((p) => p.id === id).rows.find((r) => r.id === "winch"), { workers: [], machines: [] });
      return calculateSaved(s, id);
    };
    const [kept, cleared] = [at(false), at(true)];
    assert.deepEqual(kept.errors, []);
    assert.deepEqual([kept.district, kept.annual], [cleared.district, cleared.annual], "担当を外したときと同じ");
    assert.ok(!kept.district.crew.machines.includes("winch:1"));
  }
  assert.ok(calculateSaved(exampleSaved(), "example-mechanical").district.crew.machines.includes("winch:1"));
});

test("経営体の生産性の表：機械の表の全部の機械が出て、使っている工程はシナリオの計算と同じ値になる", () => {
  assert.deepEqual([...new Set(unitRows.flatMap((r) => r.machines))].sort(), Object.keys(defaultMachines).sort());
  assert.deepEqual(unitRows.map((r) => r.id), measuredKeys.map(([id]) => id));
  for (const id of ["example-mechanical", "example-manual"]) {
    const saved = exampleSaved();
    const units = unitProductivity(inputFromSaved(saved, id).input);
    assert.deepEqual(Object.keys(units).sort(), unitRows.map((r) => r.id).filter((x) => x !== "road").sort());
    for (const row of calculateSaved(saved, id).district.rows) for (const [key, unit] of Object.entries(row.units ?? {})) assert.deepEqual(units[key], unit);
  }
});
