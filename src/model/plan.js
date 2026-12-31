// シナリオの編集の規則。画面はここを呼んでシナリオを組み替える。
// シナリオ（保存データの plans の1つ）をその場で書き換える。組み替えたシナリオが計算の検査（estimate.js）を通るようにする。

import { machineType, rowOrder } from "./estimate.js";

const vehicleRows = ["road", "fell", "direct", "winch", "process", "carry", "stack"];
const cableRows = ["road", "fell", "cable", "setup", "process", "stack"];

// 作業班の作業システム（車両系・架線系）。担当がいなくても、架線集材か架設・撤去の行があれば架線系
export const systemOf = (plan) => (plan.rows.some((r) => r.id === "cable" || r.id === "setup") ? "cable" : "vehicle");
export const systemRows = (plan) => (systemOf(plan) === "cable" ? cableRows : vehicleRows);

// 作業者の一覧が無いシナリオは、割り当てから作る。
export const planWorkers = (plan) => plan.workers ?? [...new Set(plan.rows.flatMap((r) => r.workers))].sort();

export function processChoice(plan) {
  const process = plan.rows.find((r) => r.id === "process");
  const types = process?.machines.map(machineType) ?? [];
  const processor = types.find((x) => x.startsWith("processor"));
  if (!processor) return "chainsaw";
  return types.includes("chainsaw") ? "mixed-025" : processor;
}

// チェーンソーは担当者1人に1台。番号はシナリオの中で重ならないように振る。
function chainsaws(plan, row, count) {
  const others = plan.rows.filter((r) => r !== row).flatMap((r) => r.machines).filter((m) => m.startsWith("chainsaw:")).map((m) => Number(m.split(":")[1]));
  const out = [];
  for (let i = 1; out.length < count; i += 1) if (!others.includes(i)) out.push(`chainsaw:${i}`);
  return out;
}

const defaultRowMachines = { road: ["backhoe:1"], direct: ["grapple:1"], winch: ["grapple:1", "winch:1"], carry: ["forwarder-4t:1"], stack: ["grapple:1"], process: ["processor-025:1"] };

// 担当がいなくなる前の機械（無ければ工程ごとの初めの機械）。担当を付け直したときに、選んでいた機械へ戻すために使う。
const earlierMachines = (plan, row) => plan.lastMachines?.[row.id] ?? defaultRowMachines[row.id] ?? [];

// 担当者を変えた行の機械を合わせる。担当がいなければ機械も外し、チェーンソーは担当者の数にそろえる。
export function fitMachines(plan, row) {
  const n = row.workers.length;
  if (!n) {
    if (row.machines.length) plan.lastMachines = { ...plan.lastMachines, [row.id]: row.machines };
    row.machines = [];
    return;
  }
  if (row.id === "fell") { row.machines = chainsaws(plan, row, n); return; }
  if (row.id === "process") {
    if (!row.machines.length) row.machines = [...earlierMachines(plan, row)];
    const types = row.machines.map(machineType);
    const proc = row.machines.find((m) => m.startsWith("processor"));
    if (proc && types.includes("chainsaw")) row.machines = [proc, ...chainsaws(plan, row, Math.max(0, n - 1))];
    else if (!proc) row.machines = chainsaws(plan, row, n);
    return;
  }
  if (!row.machines.length) {
    if (row.id === "cable" || row.id === "setup") {
      // ヤーダは架線集材と架設・撤去で同じ1台を使う
      const yarder = plan.rows.find((r) => (r.id === "cable" || r.id === "setup") && r.machines.length)?.machines;
      row.machines = [...(yarder ?? plan.lastMachines?.cable ?? plan.lastMachines?.setup ?? ["tower:1"])];
    } else row.machines = [...earlierMachines(plan, row)];
  }
}

export function toggleWorker(plan, rowId, worker) {
  let row = plan.rows.find((r) => r.id === rowId);
  if (!row) { row = { id: rowId, workers: [], machines: [] }; plan.rows.push(row); }
  row.workers = row.workers.includes(worker) ? row.workers.filter((w) => w !== worker) : [...row.workers, worker].sort();
  fitMachines(plan, row);
}

// kind は工程（造材・集材・架線集材）、value は機械の種類か併用（mixed-025）。
export function chooseMachine(plan, kind, value) {
  if (kind === "process") {
    const row = plan.rows.find((r) => r.id === "process");
    const n = row.workers.length;
    if (value === "chainsaw") row.machines = chainsaws(plan, row, n);
    else if (value === "mixed-025") row.machines = ["processor-025:1", ...chainsaws(plan, row, Math.max(1, n - 1))];
    else row.machines = [`${value}:1`];
  } else if (kind === "carry") {
    const row = plan.rows.find((r) => r.id === "carry");
    row.machines = [`${value}:1`];
  } else if (kind === "cable") {
    for (const row of plan.rows.filter((r) => r.id === "cable" || r.id === "setup")) row.machines = row.machines.map((m) => (/^(tower|swing):/.test(m) ? `${value}:1` : m));
  }
}

// 車両系と架線系を切り替える。共通の工程の担当と機械は残し、片方にしかない工程は外す。
export function setSystem(plan, system) {
  if (systemOf(plan) === system) return;
  const ids = system === "cable" ? cableRows : vehicleRows;
  plan.rows = plan.rows.filter((r) => ids.includes(r.id));
  if (system === "cable") plan.rows.push(...["cable", "setup"].map((id) => ({ id, workers: [], machines: [] })));
}

export function addWorker(plan) {
  const workers = planWorkers(plan);
  let code = 65;
  while (workers.includes(String.fromCharCode(code))) code += 1;
  plan.workers = [...workers, String.fromCharCode(code)];
}

// worker を省くと最後の作業者。
export function removeWorker(plan, worker = planWorkers(plan).at(-1)) {
  const workers = planWorkers(plan);
  if (!workers.includes(worker) || workers.length <= 1) return;
  plan.workers = workers.filter((w) => w !== worker);
  for (const row of plan.rows) if (row.workers.includes(worker)) { row.workers = row.workers.filter((w) => w !== worker); fitMachines(plan, row); }
}

// 作業者を、担当する最初の工程の順に並べ直し、文字を A から振り直す。
// 作業道開設だけの人、担当のない人は後ろ。同じ順位のあいだは今の並びのまま。並びか文字が変わったら true を返す。
export function orderWorkers(plan) {
  const workers = planWorkers(plan);
  const rows = systemRows(plan).filter((id) => id !== "road");
  const has = (id, w) => plan.rows.find((r) => r.id === id)?.workers.includes(w) ?? false;
  const rank = (w) => {
    const i = rows.findIndex((id) => has(id, w));
    if (i >= 0) return i;
    return has("road", w) ? rows.length : rows.length + 1;
  };
  const sorted = [...workers].sort((a, b) => rank(a) - rank(b) || workers.indexOf(a) - workers.indexOf(b));
  const name = Object.fromEntries(sorted.map((w, i) => [w, String.fromCharCode(65 + i)]));
  if (sorted.every((w, i) => w === workers[i] && name[w] === w)) return false;
  plan.workers = sorted.map((w) => name[w]);
  for (const row of plan.rows) row.workers = row.workers.map((w) => name[w]).sort();
  return true;
}

// 作業者ごとの受け持つ工程（工程の並びの順）。road を false にすると、拘束に含めない作業道開設を除く。
export function workerRoles(plan, { road = true } = {}) {
  const ids = rowOrder.filter((id) => road || id !== "road");
  return planWorkers(plan).map((worker) => ({
    worker, rows: ids.filter((id) => plan.rows.find((r) => r.id === id)?.workers.includes(worker)),
  }));
}
