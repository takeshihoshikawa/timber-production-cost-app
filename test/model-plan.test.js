// シナリオの編集の規則（src/model/plan.js）。組み替えたシナリオが計算の検査を通ることも確かめる。

import assert from "node:assert/strict";
import test from "node:test";
import {
  addWorker, calculateSaved, chooseMachine, exampleSaved, orderWorkers, planFromCrewType, workerRoles, planWorkers, processChoice, removeWorker,
  setSystem, systemOf, systemRows, toggleWorker,
} from "../src/model/index.js";
import { fellOnePlan } from "./fixtures/fell-one.js";

// 編集の規則は伐倒1人の車両系の班で確かめる。テンプレートそのものは最後のテストで確かめる。

const row = (plan, id) => plan.rows.find((r) => r.id === id);

// シナリオを例の施業地で計算し、誤りが無いことを確かめる。
function calculates(plan) {
  const saved = exampleSaved();
  saved.plans = [plan];
  const result = calculateSaved(saved, plan.id);
  assert.deepEqual(result.errors, [], `${plan.id} の計算に誤り：${JSON.stringify(result.errors)}`);
}

test("伐倒に作業者を足すと、チェーンソーをほかの行と重ならない番号で1人1台にする", () => {
  const plan = fellOnePlan("manual"); // 造材が chainsaw:2・3
  toggleWorker(plan, "fell", "D");
  assert.deepEqual(row(plan, "fell").workers, ["A", "D"]);
  assert.deepEqual(row(plan, "fell").machines, ["chainsaw:1", "chainsaw:4"]);
  calculates(plan);
});

test("担当者がいなくなった行は機械も外す", () => {
  const plan = fellOnePlan("mechanical");
  toggleWorker(plan, "carry", "C");
  assert.deepEqual(row(plan, "carry"), { id: "carry", workers: [], machines: [] });
});

test("行が無ければ作り、工程ごとの既定の機械を入れる", () => {
  const plan = fellOnePlan("mechanical");
  toggleWorker(plan, "road", "A");
  assert.deepEqual(row(plan, "road").machines, ["backhoe:1"]);
  toggleWorker(plan, "stack", "C");
  assert.deepEqual(row(plan, "stack"), { id: "stack", workers: ["C"], machines: ["grapple:1"] });
  calculates(plan);
});

test("併用の造材は、プロセッサ1台と残りの人数分のチェーンソー", () => {
  const plan = fellOnePlan("mechanical");
  chooseMachine(plan, "process", "mixed-025");
  assert.deepEqual(row(plan, "process").machines, ["processor-025:1", "chainsaw:2"]);
  assert.equal(processChoice(plan), "mixed-025");
  toggleWorker(plan, "process", "C");
  toggleWorker(plan, "process", "A");
  assert.deepEqual(row(plan, "process").workers, ["A", "B", "C"]);
  assert.deepEqual(row(plan, "process").machines, ["processor-025:1", "chainsaw:2", "chainsaw:3"]);
  toggleWorker(plan, "direct", "C"); // 手造材の分は直取りの担当が要る（計算の検査 directMissing）
  assert.deepEqual(row(plan, "direct").machines, ["grapple:1"]);
  calculates(plan);
});

test("造材の機械の選び方：チェーンソー・プロセッサ", () => {
  const plan = fellOnePlan("manual");
  assert.equal(processChoice(plan), "chainsaw");
  chooseMachine(plan, "process", "processor-045");
  assert.deepEqual(row(plan, "process").machines, ["processor-045:1"]);
  assert.equal(processChoice(plan), "processor-045");
  chooseMachine(plan, "process", "chainsaw");
  assert.deepEqual(row(plan, "process").machines, ["chainsaw:2", "chainsaw:3"]);
});

test("集材と架線集材の機械を替える。架線は架設・撤去の行も同じ機械にする", () => {
  const vehicle = fellOnePlan("mechanical");
  chooseMachine(vehicle, "carry", "forwarder-6t");
  assert.deepEqual(row(vehicle, "carry").machines, ["forwarder-6t:1"]);
  const cable = planFromCrewType("tower");
  chooseMachine(cable, "cable", "swing");
  assert.deepEqual([row(cable, "cable").machines, row(cable, "setup").machines], [["swing:1"], ["swing:1"]]);
  calculates(cable);
});

test("架線の行に担当を入れ直すと、もう一方の行のヤーダを使う", () => {
  const plan = planFromCrewType("swing");
  for (const w of ["A", "B", "C", "D", "E"]) toggleWorker(plan, "setup", w);
  assert.deepEqual(row(plan, "setup").machines, []);
  // 架設・撤去は設計基準の人員（スイングヤーダ 3人）から組める
  for (const w of ["A", "B", "E"]) toggleWorker(plan, "setup", w);
  assert.deepEqual(row(plan, "setup").machines, ["swing:1"]);
  calculates(plan);
});

test("車両系と架線系を切り替えると、共通の工程の担当と機械だけが残る", () => {
  const plan = planFromCrewType("mechanical");
  const kept = structuredClone(["road", "fell", "process"].map((id) => row(plan, id)));
  setSystem(plan, "cable");
  assert.equal(systemOf(plan), "cable");
  assert.deepEqual(["road", "fell", "process"].map((id) => row(plan, id)), kept);
  assert.deepEqual(plan.rows.map((r) => r.id).sort(), ["cable", "fell", "process", "road", "setup"]);
  for (const w of ["C", "D"]) toggleWorker(plan, "cable", w);
  for (const w of ["A", "B", "C", "D"]) toggleWorker(plan, "setup", w);
  calculates(plan);
  // 担当を全部外しても架線系のまま。切り替えて戻すと、架線の工程が外れる
  for (const id of ["cable", "setup"]) for (const w of [...row(plan, id).workers]) toggleWorker(plan, id, w);
  assert.equal(systemOf(plan), "cable");
  setSystem(plan, "vehicle");
  assert.deepEqual([systemOf(plan), plan.rows.length], ["vehicle", 3]);
});

test("担当のいない班に印を付けて組んでも、テンプレートと同じ結果になる", () => {
  for (const type of ["mechanical", "manual", "manualOneFeller", "tower", "swing"]) {
    const want = planFromCrewType(type);
    const plan = { id: "p", name: null, districtId: "example", workers: [...want.workers], rows: [] };
    setSystem(plan, systemOf(want));
    for (const r of want.rows) for (const w of r.workers) toggleWorker(plan, r.id, w);
    chooseMachine(plan, "process", processChoice(want));
    if (systemOf(want) === "cable") chooseMachine(plan, "cable", type);
    const profit = (p) => calculateSaved({ ...exampleSaved(), plans: [p] }, p.id).district.money.profit;
    assert.equal(profit(plan), profit(want), type);
  }
});

test("作業者を足す・減らす。減らした人の割り当ては外し、機械を合わせる", () => {
  const plan = fellOnePlan("manual");
  addWorker(plan);
  assert.deepEqual(planWorkers(plan), ["A", "B", "C", "D", "E"]);
  toggleWorker(plan, "fell", "E");
  assert.deepEqual(row(plan, "fell").machines, ["chainsaw:1", "chainsaw:4"]);
  removeWorker(plan);
  assert.deepEqual(planWorkers(plan), ["A", "B", "C", "D"]);
  assert.deepEqual(row(plan, "fell"), { id: "fell", workers: ["A"], machines: ["chainsaw:1"] });
  removeWorker(plan); // D（集材）を外すと、集材の機械も外れる
  assert.deepEqual(row(plan, "carry").machines, []);
});

test("どの作業者でも減らせる。最後の1人は減らせない", () => {
  const plan = fellOnePlan("manual"); // A 伐倒、B 木寄せ・造材、C 造材、D 集材
  removeWorker(plan, "B");
  assert.deepEqual(planWorkers(plan), ["A", "C", "D"]);
  assert.deepEqual(row(plan, "winch"), { id: "winch", workers: [], machines: [] });
  assert.deepEqual(row(plan, "process").workers, ["C"]);
  assert.equal(row(plan, "process").machines.length, 1); // チェーンソーも1台に
  const one = fellOnePlan("mechanical");
  for (const w of ["A", "B"]) removeWorker(one, w);
  removeWorker(one, "C");
  assert.deepEqual(planWorkers(one), ["C"]);
});

test("作業者を担当する最初の工程の順に並べ直し、A から振り直す（作業道開設だけの人と担当のない人は後ろ）", () => {
  const plan = fellOnePlan("manual"); // A 伐倒、B 木寄せ・造材、C 造材、D 集材
  addWorker(plan);
  toggleWorker(plan, "fell", "E"); // 2人目の伐倒が集材の D より右にいる
  addWorker(plan); // F（担当なし）
  addWorker(plan);
  toggleWorker(plan, "road", "G"); // 作業道開設だけ
  assert.equal(orderWorkers(plan), true);
  assert.deepEqual(planWorkers(plan), ["A", "B", "C", "D", "E", "F", "G"]);
  assert.deepEqual(row(plan, "fell").workers, ["A", "B"]);
  assert.deepEqual(row(plan, "process").workers, ["C", "D"]);
  assert.deepEqual(row(plan, "carry").workers, ["E"]);
  assert.deepEqual(row(plan, "road").workers, ["F"]);
  // 並びが変わらなければ何もしない
  assert.equal(orderWorkers(plan), false);
  assert.equal(orderWorkers(planFromCrewType("tower")), false);
});

test("作業者の一覧が無いシナリオは、割り当てから作業者を作る", () => {
  const plan = fellOnePlan("mechanical");
  delete plan.workers;
  assert.deepEqual(planWorkers(plan), ["A", "B", "C"]);
});

test("工程の行は、車両系と架線系で分ける", () => {
  assert.ok(systemRows(fellOnePlan("mechanical")).includes("carry"));
  assert.ok(systemRows(planFromCrewType("tower")).includes("cable"));
  assert.ok(!systemRows(planFromCrewType("tower")).includes("carry"));
});

test("車両系のテンプレートは伐倒2人で始め、組み替えた順の規則にも合う", () => {
  for (const id of ["mechanical", "manual"]) {
    const plan = planFromCrewType(id);
    assert.deepEqual(row(plan, "fell").workers, ["A", "B"], id);
    assert.deepEqual(row(plan, "fell").machines, ["chainsaw:1", "chainsaw:2"], id);
    assert.equal(orderWorkers(plan), false, `${id} は担当する最初の工程の順に並んでいる`);
    calculates(plan);
  }
  assert.deepEqual(planWorkers(planFromCrewType("mechanical")), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(planWorkers(planFromCrewType("manual")), ["A", "B", "C", "D", "E", "F"]);
});

test("作業者ごとの受け持つ工程は、工程の並びの順で出る（工程の日数の行の名前に使う）", () => {
  const roles = (type) => workerRoles(planFromCrewType(type), { road: false }).map((x) => [x.worker, x.rows.join("+")]);
  assert.deepEqual(roles("mechanical"), [["A", "fell"], ["B", "fell"], ["C", "winch+process"], ["D", "carry"], ["E", ""]]);
  assert.deepEqual(roles("manual"), [["A", "fell"], ["B", "fell"], ["C", "direct+winch+process"], ["D", "process"], ["E", "carry"], ["F", ""]]);
});

test("担当を全員外して付け直すと、選んでいた機械に戻る", () => {
  const plan = fellOnePlan("mechanical");
  chooseMachine(plan, "process", "processor-045");
  chooseMachine(plan, "carry", "forwarder-6t");
  for (const id of ["process", "carry"]) {
    const [worker] = row(plan, id).workers;
    const { machines } = row(plan, id);
    toggleWorker(plan, id, worker);
    assert.deepEqual(row(plan, id).machines, []);
    toggleWorker(plan, id, worker);
    assert.deepEqual(row(plan, id).machines, machines);
  }
  calculates(plan);
  const manual = fellOnePlan("manual");
  for (const w of ["B", "C"]) toggleWorker(manual, "process", w);
  toggleWorker(manual, "process", "C");
  assert.deepEqual(row(manual, "process").machines, ["chainsaw:2"], "手造材は担当者の数にそろえる");
});
