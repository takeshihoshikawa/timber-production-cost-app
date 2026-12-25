// 施業地の見積（計算仕様 3章・4章・6章・8章）。

import { standardHours as hours } from "./coefficients.js";
import { grades, species } from "./defaults.js";
import {
  cableGeometry, directDaily, fellPerPerson, forwarderDaily, handBuckPerPerson, processorDaily, roadDaily, stackDaily,
  swingDaily, towerDaily, treeVolume, winchDaily,
} from "./productivity.js";
import { sum } from "./math.js";
import { subsidyEstimate } from "./subsidy.js";

export const machineType = (asset) => asset.split(":")[0];
// assets は1台ごとの id（"種類:番号"）の並び。
export function countTypes(assets) {
  const counts = {};
  for (const asset of assets) counts[machineType(asset)] = (counts[machineType(asset)] ?? 0) + 1;
  return counts;
}
const eps = 1e-9;

// 素材生産の工程（班の拘束日数に入る行）。作業道開設（road）は入らない。
export const timberRows = ["fell", "direct", "winch", "cable", "setup", "process", "carry", "stack"];
export const rowOrder = ["road", ...timberRows];

export function volumes(district) {
  // 販売材積 ＝ 立木材積 × (A＋B＋C)。残りは林地残材で搬出しない。
  const perSpecies = {};
  for (const s of species) {
    const t = district.species[s];
    const exported = t.standing * t.used;
    const residue = t.standing - exported;
    const sales = sum(grades.map((g) => t.standing * t.ratios[g] * t.prices[g]));
    perSpecies[s] = { standing: t.standing, exported, residue, sales };
  }
  const standing = sum(species.map((s) => perSpecies[s].standing));
  const salesVolume = sum(species.map((s) => perSpecies[s].exported));
  return {
    perSpecies,
    standing,
    salesVolume,
    residue: sum(species.map((s) => perSpecies[s].residue)),
    // 樹種をまとめて扱う工程（直取り・ウインチ）の、立木材積で重み付けした利用の割合
    used: standing > 0 ? salesVolume / standing : 0,
    sales: sum(species.map((s) => perSpecies[s].sales)),
  };
}

function rowDays(row, ctx) {
  const { c, district, vol, k, measured, forwarder } = ctx;
  const { field } = district;
  const types = row.machines.map(machineType);
  const n = row.workers.length;
  const tree = (s) => district.species[s];
  const count = (type) => types.filter((t) => t === type).length;
  const out = (days, volume, extra = {}) => ({ days, volume, ...extra });
  const fail = (id, values = {}) => ({ error: { id, values: { row: row.id, ...values } } });
  const notes = [];
  // units は、補正の欄に出す1人・1台あたりの日生産性（id は実測値の key、k は調整係数の key）。
  // 実測値があれば式の代わりにそのまま使い、調整係数も式の適用範囲の注意も掛けない。
  const units = {};
  const unit = (id, key, r, s = "all") => {
    const used = measured[id] === null ? r : { ...r, daily: measured[id], notes: [] };
    if (used) (units[id] ??= { k: key, daily: {} }).daily[s] = used.daily;
    return used;
  };

  switch (row.id) {
    case "road": {
      if (district.roadLength === 0) return out(0, 0);
      if (!n || count("backhoe") !== 1 || types.length !== 1) return fail("roadNeedsBackhoe");
      const daily = district.roadDaily ?? unit("road", "road", roadDaily(c, k.road)).daily;
      return out(district.roadLength / daily, 0, { units, daily, length: district.roadLength });
    }
    case "fell": {
      if (!n || count("chainsaw") !== types.length || types.length !== n) return fail("chainsawPerWorker");
      let days = 0;
      const daily = {};
      for (const s of species) {
        const r = unit("fell", "fell", fellPerPerson(c, s, tree(s), field, tree(s).used, k.fell), s);
        // 直径は樹種で同じなので、範囲の注意は1回だけ出す。
        if (s === species[0]) notes.push(...r.notes);
        daily[s] = r.daily * n;
        if (vol.perSpecies[s].exported > 0) days += vol.perSpecies[s].exported / daily[s];
      }
      return out(days, vol.salesVolume, { units, daily, notes });
    }
    case "process": {
      const saws = count("chainsaw");
      const processors = types.filter((t) => t.startsWith("processor-"));
      if (!n || saws + processors.length !== types.length || processors.length > 1) return fail("processMachines");
      // プロセッサは最初の担当者が運転し、残りがチェーンソーで手造材（1人1台）。チェーンソーがなければ残りは補助者。
      if (processors.length ? saws > 0 && saws !== n - 1 : saws !== n) return fail("chainsawPerWorker");
      let days = 0;
      const handShare = {};
      const daily = {};
      for (const s of species) {
        const proc = processors.length ? unit(processors[0], processors[0], processorDaily(c, processors[0], s, tree(s), tree(s).used, k[processors[0]]), s).daily : 0;
        let hand = 0;
        if (saws > 0) {
          const r = unit("handBuck", "handBuck", handBuckPerPerson(c, s, tree(s), tree(s).used, k.handBuck), s);
          notes.push(...r.notes);
          hand = r.daily * saws;
        }
        daily[s] = proc + hand;
        handShare[s] = hand / daily[s];
        if (vol.perSpecies[s].exported > 0) days += vol.perSpecies[s].exported / daily[s];
      }
      return out(days, vol.salesVolume, { units, daily, handShare, notes, mode: processors.length ? (saws ? "mixed" : "processor") : "hand" });
    }
    case "direct": {
      if (!n || count("grapple") !== 1 || types.length !== 1) return fail("directNeedsGrapple");
      const r = unit("direct", "direct", directDaily(c, vol.used, k.direct));
      const volume = sum(species.map((s) => vol.perSpecies[s].exported * (1 - field.winchShare) * (ctx.handShare?.[s] ?? 1)));
      return out(volume / r.daily, volume, { units, daily: r.daily });
    }
    case "winch": {
      const volume = vol.salesVolume * field.winchShare;
      if (volume === 0 && !n) return out(0, 0);
      if (!n || count("winch") !== 1) return fail("winchMachines");
      const r = unit(n >= 2 ? "winchPair" : "winch", "winch", winchDaily(c, n, field, vol.used, k.winch));
      if (!r) return fail("soloWinchInput");
      return out(volume / r.daily, volume, { units, daily: r.daily, source: r.source });
    }
    case "carry": {
      const type = types[0];
      if (!n || types.length !== 1 || !type.startsWith("forwarder-")) return fail("carryNeedsForwarder");
      const r = unit(type, "forwarder", forwarderDaily(c, type, district.distance, forwarder.condition, forwarder.loads[type] ?? null, k.forwarder));
      if (!r) return fail("carryNeedsForwarder");
      notes.push(...r.notes);
      return out(vol.salesVolume / r.daily, vol.salesVolume, { units, daily: r.daily, cycle: r.cycle, notes });
    }
    case "cable": {
      const type = types[0];
      if (!n || types.length !== 1 || !["tower", "swing"].includes(type)) return fail("cableNeedsYarder");
      if (type === "tower") {
        const r = unit("tower", "tower", towerDaily(c, k.tower));
        return out(vol.salesVolume / r.daily, vol.salesVolume, { units, daily: r.daily, type });
      }
      let days = 0;
      const daily = {};
      for (const s of species) {
        daily[s] = unit("swing", "swing", swingDaily(c, s, tree(s), tree(s).used, k.swing), s).daily;
        if (vol.perSpecies[s].exported > 0) days += vol.perSpecies[s].exported / daily[s];
      }
      return out(days, vol.salesVolume, { units, daily, type });
    }
    case "setup": {
      const type = types[0];
      if (!n || types.length !== 1 || !["tower", "swing"].includes(type)) return fail("cableNeedsYarder");
      const crew = c.setup[type].crew;
      if (n < crew) return fail("setupCrewTooSmall", { crew });
      const geometry = cableGeometry(c, type, field, ctx.area);
      if (!(geometry.lineArea > 0)) return fail("cableWidthZero");
      // 設計基準の人員での日数を、人日一定で担当人数に配り直す。
      return out(geometry.days * crew / n, 0, { geometry, type, crew });
    }
    case "stack": {
      if (!n && !types.length) return out(0, 0);
      if (!n || count("grapple") !== 1 || types.length !== 1) return fail("stackNeedsGrapple");
      const r = unit("stack", "stack", stackDaily(c, k.stack));
      return out(vol.salesVolume / r.daily, vol.salesVolume, { units, daily: r.daily });
    }
    default:
      return fail("unknownRow");
  }
}

// 補正の欄に出す、工程と機械の組。どのシナリオも使っていない機械の生産性も、経営体の値として先に決められるように、割り当てによらず全部を並べる。
// id は実測値の key。
export const unitRows = [
  { id: "road", row: "road", machines: ["backhoe"] },
  { id: "fell", row: "fell", machines: ["chainsaw"] },
  { id: "direct", row: "direct", machines: ["grapple"] },
  { id: "winch", row: "winch", machines: ["grapple", "winch"] },
  { id: "winchPair", row: "winch", machines: ["grapple", "winch"], workers: 2 },
  { id: "tower", row: "cable", machines: ["tower"] },
  { id: "swing", row: "cable", machines: ["swing"] },
  { id: "processor-025", row: "process", machines: ["processor-025"] },
  { id: "processor-045", row: "process", machines: ["processor-045"] },
  { id: "handBuck", row: "process", machines: ["chainsaw"] },
  { id: "forwarder-4t", row: "carry", machines: ["forwarder-4t"] },
  { id: "forwarder-6t", row: "carry", machines: ["forwarder-6t"] },
  { id: "stack", row: "stack", machines: ["grapple"] },
];

// この施業地の条件での、1人・1台あたりの日生産性（unitRows の id ごとに { daily }）。作業道開設は施業地の値によらないので入れない。
export function unitProductivity({ district, business, coefficients: c, adjustments }) {
  if (treeVolume(species[0], district.species[species[0]]) === null) return {};
  const ctx = { c, district, vol: volumes(district), k: adjustments.k, measured: adjustments.measured, forwarder: business.forwarder };
  return Object.assign({}, ...unitRows.filter(({ id }) => id !== "road").map(({ row, machines, workers = 1 }) =>
    rowDays({ id: row, workers: Array(workers).fill("A"), machines: machines.map((type) => `${type}:1`) }, ctx).units ?? {}));
}

// 機械1台を施業地へ搬入して搬出する費用。車種の無い機械は 0。
export function haulCost(haul, type, distance) {
  const truck = haul.trucks[haul.machines[type]];
  return truck ? truck.hourly * (haul.beta * distance + truck.alpha) / 60 * haul.oversize * haul.trips : 0;
}

// N は保有する作業者の人数（保有する人と機械をシナリオの班に合わせるときは、このシナリオの素材生産の班の人数）。
export function rates(business, N) {
  const personDay = (amount) => (N > 0 ? amount / (business.workDays * N) : 0);
  const machines = {};
  for (const [type, m] of Object.entries(business.machines)) {
    const net = m.purchasePrice - m.purchaseSubsidy;
    const depreciation = net / m.lifeYears;
    machines[type] = {
      depreciation, daily: depreciation / business.workDays,
      // 修理費は機械そのものに掛かるので、購入補助を引かない購入価格に掛ける（補助で下がるのは買う側の負担だけ）。
      repairPerDay: m.purchasePrice * m.repairRate / m.ratedHours * hours, fuelPerDay: m.fuelPerDay, wearPerM3: m.wearPerM3,
    };
  }
  return {
    labor: (business.salary + business.benefits) / business.workDays,
    management: personDay(business.managementTotal),
    machines,
  };
}

// 伐倒と、チェーンソーだけの造材は、担当者が1人1台で別々に進められる。ほかの工程を兼ねて忙しい人の分を
// 手の空いている人が受け持つとみなし、担当者の日数がそろうように人日を配る。人日の合計と費用は変わらない。
export const splittable = (row) => timberRows.includes(row.id) && row.workers.length > 1
  && (row.id === "fell" || (row.id === "process" && row.mode === "hand"));

// 水位を合わせる：ほかの仕事 load[w] に、この工程の人日 total を足して、担当者の日数をそろえる。
function level(total, loads) {
  const sorted = [...loads].sort((a, b) => a - b);
  let level = 0;
  for (let k = 1; k <= sorted.length; k += 1) {
    level = (total + sum(sorted.slice(0, k))) / k;
    if (k === sorted.length || level <= sorted[k]) break;
  }
  return loads.map((load) => Math.max(0, level - load));
}

export function splitWork(rows) {
  const timber = rows.filter((row) => timberRows.includes(row.id));
  const split = timber.filter(splittable);
  if (!split.length) return;
  const fixed = {};
  for (const row of timber) if (!split.includes(row)) for (const w of row.workers) fixed[w] = (fixed[w] ?? 0) + row.days;
  for (const row of split) {
    row.personDays = row.days * row.workers.length;
    row.shares = Object.fromEntries(row.workers.map((w) => [w, row.days]));
  }
  // 2つの分業する工程を兼ねる人がいると互いに効くので、変わらなくなるまで繰り返す。
  for (let round = 0; round < 200; round += 1) {
    let change = 0;
    for (const row of split) {
      const loads = row.workers.map((w) => (fixed[w] ?? 0) + sum(split.filter((r) => r !== row && r.workers.includes(w)).map((r) => r.shares[w])));
      const shares = level(row.personDays, loads);
      row.workers.forEach((w, i) => { change = Math.max(change, Math.abs(shares[i] - row.shares[w])); row.shares[w] = shares[i]; });
    }
    if (change < 1e-12) break;
  }
  for (const row of split) {
    // チェーンソーは並びの順に担当者1人1台（plan.js）。工程の日数は、最後の人が終わるまで。
    row.assetDays = Object.fromEntries(row.machines.map((m, i) => [m, row.shares[row.workers[i]] ?? row.days]));
    row.days = Math.max(...Object.values(row.shares));
  }
}

export function holding(rows) {
  const timber = rows.filter((row) => timberRows.includes(row.id));
  const workerDays = {};
  const machineDays = {};
  for (const row of timber) {
    for (const w of row.workers) workerDays[w] = (workerDays[w] ?? 0) + (row.shares?.[w] ?? row.days);
    for (const m of row.machines) machineDays[m] = (machineDays[m] ?? 0) + (row.assetDays?.[m] ?? row.days);
  }
  const maxStage = Math.max(0, ...timber.map(({ days }) => days));
  const maxWorker = Math.max(0, ...Object.values(workerDays));
  const maxMachine = Math.max(0, ...Object.values(machineDays));
  const H = Math.max(maxStage, maxWorker, maxMachine);
  const bottlenecks = [];
  if (H > 0) {
    if (maxStage >= H - eps) {
      for (const row of timber) if (row.days >= H - eps) bottlenecks.push({ kind: "stage", id: row.id, days: row.days });
    }
    // 兼務が原因：作業者の日数が最長の工程より長い。兼用が原因：機械の日数が最長の工程より長い。
    if (maxWorker > maxStage + eps && maxWorker >= H - eps) {
      for (const [w, d] of Object.entries(workerDays)) {
        if (d >= H - eps) bottlenecks.push({ kind: "worker", id: w, days: d, rows: timber.filter((r) => r.workers.includes(w)).map((r) => r.id) });
      }
    }
    if (maxMachine > maxStage + eps && maxMachine >= H - eps) {
      for (const [m, d] of Object.entries(machineDays)) {
        if (d >= H - eps) bottlenecks.push({ kind: "machine", id: m, days: d, rows: timber.filter((r) => r.machines.includes(m)).map((r) => r.id) });
      }
    }
  }
  // 拘束日数は工程と作業者のボトルネックの長い方（機械の兼用ならその機械）で決まる。両方を返すのは、画面で並べて見せるため。
  const stageBottlenecks = maxStage > 0 ? timber.filter((r) => r.days >= maxStage - eps).map((r) => r.id) : [];
  const workerBottlenecks = maxWorker > 0 ? Object.keys(workerDays).filter((w) => workerDays[w] >= maxWorker - eps) : [];
  const heldBy = H <= 0 ? null : maxStage >= H - eps ? "stage" : maxWorker >= H - eps ? "worker" : "machine";
  const timberWorkers = Object.keys(workerDays);
  return {
    days: H, bottlenecks, stageBottlenecks, workerBottlenecks, heldBy, workerDays, machineDays, timberWorkers,
    waitingWorkers: Object.fromEntries(Object.entries(workerDays).map(([w, d]) => [w, H - d])),
    waitingMachines: Object.fromEntries(Object.entries(machineDays).map(([m, d]) => [m, H - d])),
  };
}

export function estimate(input, plan) {
  const { district, business, coefficients: c, adjustments } = input;
  const errors = [];
  const notes = [];
  const filled = [];
  if (treeVolume(species[0], district.species[species[0]]) === null) errors.push({ id: "treeVolumeUnavailable", values: {} });
  if (errors.length) return { errors, notes, filled };

  const vol = volumes(district);
  const area = district.area ?? vol.salesVolume / business.volumePerHectare;
  if (district.area === null) filled.push({ path: "district.area", value: area, from: "salesVolume/volumePerHectare" });
  const ctx = { c, district, vol, k: adjustments.k, measured: adjustments.measured, forwarder: business.forwarder, area };

  // 造材を先に求め、直取りの材積（手造材の分だけ）に使う。
  const byId = Object.fromEntries(plan.rows.map((row) => [row.id, row]));
  const ordered = [...plan.rows].sort((a, b) => (a.id === "process" ? -1 : 0) - (b.id === "process" ? -1 : 0));
  const computed = {};
  for (const row of ordered) {
    // 作業道を開設しないときは、担当があっても作業道開設の人と機械を班に入れない。
    if (row.id === "road" && !(district.roadLength > 0)) continue;
    // ウインチで寄せる材が無いときも同じ。入れると、使わないグラップルとウインチが拘束日数のあいだ待つ費用が載る。
    if (row.id === "winch" && district.field.winchShare === 0) continue;
    if (!row.workers.length && !row.machines.length && ["road", "stack", "direct", "winch", "setup"].includes(row.id)) {
      // 空の行。作業道開設延長があるのに担当がないときは誤り。
      if (row.id === "road") errors.push({ id: "roadNeedsBackhoe", values: { row: "road" } });
      continue;
    }
    const r = rowDays(row, ctx);
    if (r.error) { errors.push(r.error); continue; }
    if (row.id === "process" && r.handShare) ctx.handShare = r.handShare;
    notes.push(...(r.notes ?? []));
    computed[row.id] = { ...row, ...r, notes: undefined };
  }
  if (!computed.process && !errors.some(({ values }) => values.row === "process")) errors.push({ id: "processMissing", values: {} });
  // 車両系では、ウインチの材積と手造材の直取りの材積に担当が要る（架線系は木寄せを使わない）。
  if (computed.process && !byId.cable) {
    if (vol.salesVolume * district.field.winchShare > 0 && !computed.winch) errors.push({ id: "winchMissing", values: {} });
    const directVolume = sum(species.map((s) => vol.perSpecies[s].exported * (1 - district.field.winchShare) * (ctx.handShare[s] ?? 0)));
    if (directVolume > 0 && !computed.direct) errors.push({ id: "directMissing", values: {} });
  }
  if (errors.length) return { errors, notes: dedupe(notes), filled, volumes: vol };

  const rows = rowOrder.filter((id) => computed[id]).map((id) => computed[id]);
  splitWork(rows);
  for (const row of rows) row.personDays ??= row.days * row.workers.length;
  const hold = holding(rows);
  const H = hold.days;
  const road = computed.road ?? { days: 0, workers: [], machines: [], personDays: 0 };
  const crewWorkers = [...new Set(rows.flatMap(({ workers }) => workers))];
  const crewMachines = [...new Set(rows.flatMap(({ machines }) => machines))];
  const timberCrew = hold.timberWorkers.length;

  // 保有する人と機械を書いていなければ、このシナリオの班の人と機械そのもの（計算仕様 2章）。
  const owned = business.owned
    ? { mode: "entered", workers: business.owned.workers, machines: business.owned.machines }
    : { mode: "plan", workers: crewWorkers.length, machines: countTypes(crewMachines) };

  // 一般管理費を割る人数。作業道開設だけの担当者を入れると、道を少し開設するだけで1人日あたりの一般管理費が下がり、利益が増えてしまう。
  const rt = rates(business, owned.mode === "plan" ? timberCrew : owned.workers);
  const m = (asset) => rt.machines[machineType(asset)];
  const costRows = rows.map((row) => {
    const labor = row.personDays * rt.labor;
    const used = (a) => row.assetDays?.[a] ?? row.days;
    const depreciation = sum(row.machines.map((a) => used(a) * m(a).daily));
    const repair = sum(row.machines.map((a) => used(a) * m(a).repairPerDay));
    const fuel = sum(row.machines.map((a) => used(a) * m(a).fuelPerDay));
    // 機械消耗品費は機械の種類ごとに、その種類が扱った材積 × 円/m³（台数では掛けない）。
    // 造材でプロセッサとチェーンソーを併用するときは、手造材の割合で材積を分ける。
    const handled = (type) => {
      if (row.id !== "process" || !row.handShare) return row.volume;
      const hand = sum(species.map((s) => vol.perSpecies[s].exported * row.handShare[s]));
      return type === "chainsaw" ? hand : row.volume - hand;
    };
    const wear = sum([...new Set(row.machines.map(machineType))].map((type) => handled(type) * rt.machines[type].wearPerM3));
    return { id: row.id, labor, depreciation, repair, fuel, wear };
  });
  // 待ちは、待たされた人・機械が受け持つ工程に付ける。2つ以上の工程を受け持つときは、工程ごとの作業日数の比で配る
  // （作業日数がどれも 0 なら等分）。作業道開設には付けない。
  const waitShares = (days, rowsOf) => {
    const parts = rowsOf.map((row) => [row, days(row)]);
    const total = sum(parts.map(([, d]) => d));
    return parts.map(([row, d]) => [row, total > 0 ? d / total : 1 / parts.length]);
  };
  const timber = rows.filter((row) => timberRows.includes(row.id));
  const waitOf = Object.fromEntries(timber.map((row) => [row.id, { workers: {}, assets: {} }]));
  for (const [w, wait] of Object.entries(hold.waitingWorkers)) {
    const own = timber.filter((row) => row.workers.includes(w));
    for (const [row, share] of waitShares((r) => r.shares?.[w] ?? r.days, own)) waitOf[row.id].workers[w] = wait * share;
  }
  for (const [a, wait] of Object.entries(hold.waitingMachines)) {
    const own = timber.filter((row) => row.machines.includes(a));
    for (const [row, share] of waitShares((r) => r.assetDays?.[a] ?? r.days, own)) waitOf[row.id].assets[a] = wait * share;
  }
  for (const r of costRows) {
    const w = waitOf[r.id] ?? { workers: {}, assets: {} };
    r.waitingWorkers = w.workers;
    r.waitingAssets = w.assets;
    r.waitingLabor = sum(Object.values(w.workers)) * rt.labor;
    r.waitingDepreciation = sum(Object.entries(w.assets).map(([a, d]) => d * m(a).daily));
  }
  const waitingLabor = sum(Object.values(hold.waitingWorkers)) * rt.labor;
  const waitingMachines = sum(Object.entries(hold.waitingMachines).map(([a, d]) => d * m(a).daily));
  const crewPersonDays = timberCrew * H + road.personDays;
  // 回送費は日数によらず、班で使う機械1台につき施業地ごとに1回。
  const haulItems = crewMachines.map((asset) => ({ asset, amount: haulCost(c.haul, machineType(asset), district.haulDistance) }))
    .filter(({ amount }) => amount > 0);
  const transport = sum(haulItems.map(({ amount }) => amount));
  const work = { labor: sum(costRows.map((r) => r.labor)), depreciation: sum(costRows.map((r) => r.depreciation)) };
  const running = { repair: sum(costRows.map((r) => r.repair)), fuel: sum(costRows.map((r) => r.fuel)), wear: sum(costRows.map((r) => r.wear)) };
  const direct = work.labor + work.depreciation + waitingLabor + waitingMachines + running.repair + running.fuel + running.wear + transport;
  const overheadAmount = business.overhead.method === "rate" ? direct * business.overhead.rate : rt.management * crewPersonDays;
  const delivery = district.delivery * vol.salesVolume;
  const salesExpense = business.salesExpense * vol.salesVolume;
  const total = direct + overheadAmount + delivery + salesExpense;
  const costs = {
    rows: costRows,
    work,
    waiting: { labor: waitingLabor, machines: waitingMachines, workers: hold.waitingWorkers, assets: hold.waitingMachines },
    running,
    haul: { total: transport, distance: district.haulDistance, items: haulItems },
    personDays: crewPersonDays,
    overhead: { method: business.overhead.method, amount: overheadAmount, rate: direct > 0 ? overheadAmount / direct : null },
    delivery, salesExpense,
    direct, total,
    // 費目別は、2つのシナリオの差を費目ごとに出すため（計算仕様 8章）。人件費と償却費は待ちの分を含む（うちの額は waiting）。
    byCategory: {
      labor: work.labor + waitingLabor, depreciation: work.depreciation + waitingMachines,
      repairWear: running.repair + running.wear, fuel: running.fuel, transport,
      overhead: overheadAmount, delivery, salesExpense,
    },
  };

  const cableRow = computed.cable;
  const system = cableRow ? (computed.process.mode === "hand" ? "manual" : "cable") : "vehicle";
  const subsidy = subsidyEstimate({
    ...district.subsidy,
    thinningRate: business.subsidyRate,
    roadRate: business.subsidyRate,
  }, system, { area, volume: vol.salesVolume, road: district.roadLength });
  const owner = district.ownerPayment * vol.salesVolume;
  const money = {
    sales: vol.sales, subsidy: subsidy.amount, cost: total, owner,
    profit: vol.sales + subsidy.amount - total - owner,
    costPerM3: vol.salesVolume > 0 ? total / vol.salesVolume : null,
  };

  return {
    errors: [],
    notes: dedupe(notes),
    filled,
    volumes: vol,
    area,
    system,
    rows: rows.map(({ id, workers, machines, days, personDays, shares, assetDays, volume, daily, mode, source, geometry, type, cycle, crew, units }) =>
      ({ id, workers, machines, days, personDays, shares, assetDays, volume, daily, mode, source, geometry, type, cycle, crew, units })),
    road: { days: road.days, workers: road.workers, machines: road.machines },
    // 作業道開設の担当と機械。この施業地で開設しなくても、年間の計算で使う（計算仕様 9章）
    roadCrew: { workers: byId.road?.workers ?? [], machines: byId.road?.machines ?? [] },
    hold,
    crew: { workers: crewWorkers, machines: crewMachines, timberWorkers: hold.timberWorkers },
    owned,
    rates: rt,
    costs,
    subsidy,
    money,
  };
}

function dedupe(notes) {
  const seen = new Set();
  return notes.filter((note) => {
    const key = JSON.stringify(note);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
