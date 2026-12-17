// 年間の経営（計算仕様 8章「固定費と変動費」・9章）。
// 手持ちの人と機械がシナリオの班の組み方で、この団地と同じ条件の仕事を1年続けたら、として出す。

import { countTypes, machineType } from "./estimate.js";
import { sum } from "./math.js";

export function annual(input, district) {
  const { business } = input;
  const { hold, crew, road, rates: rt, costs, volumes: vol, subsidy, owned } = district;
  const H = hold.days;
  // 手持ち：シナリオの班に合わせるときは班そのもの（組める班は1つ、余りも不足も出ない）。入れたときは入れた人と機械。
  const N = owned.workers;

  const crewSize = crew.workers.length;
  const used = countTypes(crew.machines);
  const shortages = [];
  if (crewSize > N) shortages.push({ kind: "workers", needed: crewSize, owned: N });
  for (const [type, count] of Object.entries(used)) {
    const have = owned.machines[type] ?? 0;
    if (count > have) shortages.push({ kind: "machine", type, needed: count, owned: have });
  }
  const teams = shortages.length || !crewSize ? 0 : Math.min(Math.floor(N / crewSize),
    ...Object.entries(used).map(([type, count]) => Math.floor(owned.machines[type] / count)));

  // 団地1つで使う日数 T。素材生産の班は H ＋ 作業道開設の日数、作業道開設だけの人と機械は開設の日数。
  const roadDays = road.days;
  const T = (inTimber, inRoad) => (inTimber ? H : 0) + (inRoad ? roadDays : 0);
  const workerUse = Object.fromEntries(crew.workers.map((w) => [w, T(crew.timberWorkers.includes(w), road.workers.includes(w))]));
  const timberAssets = Object.keys(hold.machineDays);
  const machineUse = Object.fromEntries(crew.machines.map((a) => [a, T(timberAssets.includes(a), road.machines.includes(a))]));

  // 班1つの年間能力 C ＝ 販売材積 × 勤務日数 ÷ max T。機械は年間稼働日数を持たず、班と一緒に勤務日数だけ動くとみなす。
  // 素材生産の作業と作業道開設を別の人が受け持ち、同じ機械が両方に入るときだけ、機械の T が作業者の T より長くなる。
  const limits = [
    ...Object.entries(workerUse).filter(([, t]) => t > 0).map(([w, t]) => ({ kind: "worker", id: w, days: business.workDays, ratio: business.workDays / t })),
    ...Object.entries(machineUse).filter(([, t]) => t > 0).map(([a, t]) => ({ kind: "machine", id: a, days: business.workDays, ratio: business.workDays / t })),
  ];
  const minRatio = limits.length ? Math.min(...limits.map(({ ratio }) => ratio)) : 0;
  const limitedBy = limits.length ? [{ kind: "workDays", days: business.workDays }] : [];
  const perTeam = vol.salesVolume * minRatio;
  const capacity = teams * perTeam;
  const districtsPerYear = teams * minRatio; // 年間に伐出する団地の数（年間能力いっぱい）

  const unusedWorkers = N - teams * crewSize;
  const unusedMachines = Object.fromEntries(Object.entries(owned.machines)
    .map(([type, have]) => [type, have - teams * (used[type] ?? 0)]).filter(([, count]) => count > 0));

  // 仕事のない人日・機械日（年間能力いっぱいのとき）。団地の費用と年間の費用の一致に使う（計算仕様 8章）。
  const idlePersonDays = N * business.workDays - districtsPerYear * sum(Object.values(workerUse));
  const idleMachineDays = {};
  for (const [type, have] of Object.entries(owned.machines)) {
    const usedDays = districtsPerYear * sum(Object.entries(machineUse).filter(([a]) => machineType(a) === type).map(([, t]) => t));
    idleMachineDays[type] = have * business.workDays - usedDays;
  }

  const fixed = {
    labor: N * (business.salary + business.benefits),
    depreciation: sum(Object.entries(owned.machines).map(([type, count]) => count * rt.machines[type].depreciation)),
    management: business.managementTotal,
    supplies: business.supplies,
    transport: business.transport,
  };
  fixed.total = fixed.labor + fixed.depreciation + fixed.management + fixed.supplies + fixed.transport;

  // 売上は経営体の平均単価、作業と補助はこの団地の条件（計算仕様 9章）。
  const perM3 = (amount) => (vol.salesVolume > 0 ? amount / vol.salesVolume : null);
  const variable = costs.running.repair + costs.running.fuel + costs.running.wear;
  const margin = vol.salesVolume > 0 ? {
    averagePrice: business.averagePrice,
    subsidy: perM3(subsidy.amount),
    owner: business.ownerPayment,
    delivery: business.delivery,
    salesExpense: business.salesExpense,
    variable: perM3(variable),
  } : null;
  if (margin) margin.total = margin.averagePrice + margin.subsidy - margin.owner - margin.delivery - margin.salesExpense - margin.variable;

  const needed = fixed.total + business.targetProfit;
  let required = null;
  let requiredReason = null;
  if (shortages.length) requiredReason = "shortage";
  else if (!margin) requiredReason = "noSalesVolume";
  else if (needed === 0) required = 0;
  else if (margin.total <= 0) requiredReason = "marginNotPositive";
  else required = needed / margin.total;

  // 補助金は事業の収入として受けるので、利益の割合は 木材売上 ＋ 補助金（収入）で割る。
  const yearAt = (V) => {
    if (V === null || V === undefined || !margin) return null;
    const sales = V * margin.averagePrice;
    const subsidy = V * margin.subsidy;
    const profit = V * margin.total - fixed.total;
    return {
      volume: V, sales, subsidy, revenue: sales + subsidy,
      ownerDelivery: V * (margin.owner + margin.delivery + margin.salesExpense),
      variable: V * margin.variable,
      fixed: fixed.total,
      profit,
      profitRate: sales + subsidy > 0 ? profit / (sales + subsidy) : null,
    };
  };
  const year = { secured: yearAt(business.salesVolume), capacity: shortages.length ? null : yearAt(capacity) };

  // 一般管理費を率で配るとき：その率で年間の管理費を回収できるか（一致させず、差を出す）。
  let overheadRecovery = null;
  if (business.overhead.method === "rate") {
    const volume = business.salesVolume ?? capacity;
    const recovered = (perM3(costs.direct) ?? 0) * volume * business.overhead.rate;
    overheadRecovery = { volume, recovered, management: business.managementTotal, difference: recovered - business.managementTotal };
  }

  return {
    owned, crewSize, used, shortages, teams,
    workerUse, machineUse, limits, limitedBy, perTeam, capacity, districtsPerYear,
    holdBottlenecks: hold.bottlenecks,
    unusedWorkers, unusedMachines, idlePersonDays, idleMachineDays,
    fixed, margin, required: required === null ? null : { volume: required, area: required / business.volumePerHectare },
    requiredReason, salesVolume: business.salesVolume, overheadRecovery, year,
  };
}
