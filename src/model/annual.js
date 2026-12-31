// 年間の経営（計算仕様 8章「固定費と変動費」・9章）。
// 保有する人と機械がシナリオの班の組み方で、この施業地と同じ条件の仕事を1年続けたら、として出す。
// 作業道開設だけは、この施業地の値を使わない。延長は既設の有無、生産性は傾斜で施業地ごとに大きく変わり、1年分に広げられないため、
// 経営体の ha あたりの開設延長から求める。延長は事業量に比例させ、費用と補助を 1 m³ あたりに直して限界利益に入れる。

import { countTypes, machineType } from "./estimate.js";
import { sum } from "./math.js";
import { roadDaily } from "./productivity.js";

export function annual(input, district) {
  const { business } = input;
  const { hold, crew, roadCrew, rates: rt, costs, volumes: vol, subsidy } = district;
  const H = hold.days;

  // 年間の作業道開設。開設しない年は、作業道だけの担当者とバックホウを班に入れない。
  const usesRoad = business.roadLengthPerHectare > 0;
  const roadPerM3 = business.roadLengthPerHectare / business.volumePerHectare; // 販売材積 1 m³ あたりの開設延長（m）
  const roadPerDay = input.adjustments.measured.road ?? roadDaily(input.coefficients, input.adjustments.k.road).daily;
  const roadDaysAt = (V) => (V * roadPerM3) / roadPerDay;
  const timberAssets = Object.keys(hold.machineDays);
  const roadWorkers = usesRoad ? roadCrew.workers : [];
  const roadAssets = usesRoad ? roadCrew.machines : [];
  const roadOnlyWorkers = roadWorkers.filter((w) => !crew.timberWorkers.includes(w));
  const roadOnlyAssets = roadAssets.filter((a) => !timberAssets.includes(a));
  const workers = [...crew.timberWorkers, ...roadOnlyWorkers];

  // 保有する人と機械：シナリオの班に合わせるときは班そのもの（組める班は1つ、余りも不足も出ない）。指定したときはその人数と台数。
  const owned = business.owned
    ? { mode: "entered", workers: business.owned.workers, machines: business.owned.machines }
    : { mode: "plan", workers: workers.length, machines: countTypes([...timberAssets, ...roadOnlyAssets]) };
  const N = owned.workers;

  // 作業道だけの担当者とバックホウは、班の数によらず1組。
  const crewSize = workers.length;
  const teamUse = countTypes(timberAssets);
  const roadUse = countTypes(roadOnlyAssets);
  const used = countTypes([...timberAssets, ...roadOnlyAssets]);
  const shortages = [];
  if (usesRoad && (!roadWorkers.length || roadAssets.length !== 1 || machineType(roadAssets[0]) !== "backhoe")) shortages.push({ kind: "road" });
  if (crewSize > N) shortages.push({ kind: "workers", needed: crewSize, owned: N });
  for (const [type, count] of Object.entries(used)) {
    const have = owned.machines[type] ?? 0;
    if (count > have) shortages.push({ kind: "machine", type, needed: count, owned: have });
  }
  const teamSize = crew.timberWorkers.length;
  const teams = shortages.length || !teamSize ? 0 : Math.min(Math.floor((N - roadOnlyWorkers.length) / teamSize),
    ...Object.entries(teamUse).map(([type, count]) => Math.floor((owned.machines[type] - (roadUse[type] ?? 0)) / count)));

  // 班1つの年間能力 C ＝ 販売材積 × 勤務日数 ÷ H。作業道開設の日数は含めない。
  // 機械は年間稼働日数を持たず、班と一緒に勤務日数だけ動くとみなす。
  const minRatio = H > 0 ? business.workDays / H : 0;
  const limitedBy = H > 0 ? [{ kind: "workDays", days: business.workDays }] : [];
  const perTeam = vol.salesVolume * minRatio;
  const capacity = teams * perTeam;
  const districtsPerYear = teams * minRatio; // 年間に伐出する施業地の数（年間能力いっぱい）

  const unusedWorkers = N - teams * teamSize - (teams ? roadOnlyWorkers.length : 0);
  const unusedMachines = Object.fromEntries(Object.entries(owned.machines)
    .map(([type, have]) => [type, have - teams * (teamUse[type] ?? 0) - (teams ? roadUse[type] ?? 0 : 0)]).filter(([, count]) => count > 0));

  const roadDays = roadDaysAt(capacity);
  // 仕事のない人日・機械日（年間能力いっぱいのとき）。施業地の費用と年間の費用の一致に使う（計算仕様 8章）。
  const idlePersonDays = N * business.workDays - districtsPerYear * teamSize * H - roadDays * roadWorkers.length;
  const idleMachineDays = {};
  for (const [type, have] of Object.entries(owned.machines)) {
    const usedDays = districtsPerYear * H * (teamUse[type] ?? 0) + roadDays * roadAssets.filter((a) => machineType(a) === type).length;
    idleMachineDays[type] = have * business.workDays - usedDays;
  }

  const perRoadDay = (key) => sum(roadAssets.map((a) => rt.machines[machineType(a)][key]));
  const road = {
    // 作業道開設の担当者とバックホウ1組が、勤務日数で開設できる延長（m）と、それで足りる事業量。生産能力には含めず、超えたら知らせる
    limit: roadPerDay * business.workDays, limitVolume: usesRoad ? (roadPerDay * business.workDays) / roadPerM3 : null,
    // 販売材積 1 m³ あたりの、燃料油脂費・修理費と補助
    running: roadDaysAt(1) * (perRoadDay("repairPerDay") + perRoadDay("fuelPerDay")),
    subsidy: roadPerM3 * business.roadSubsidyPerMeter,
  };

  const fixed = {
    labor: N * (business.salary + business.benefits),
    depreciation: sum(Object.entries(owned.machines).map(([type, count]) => count * rt.machines[type].depreciation)),
    management: business.managementTotal,
  };
  fixed.total = fixed.labor + fixed.depreciation + fixed.management;

  // 売上・所有者返却金・木材運搬費は経営体の値（この施業地だけの値を1年分に広げない）、作業と間伐の補助はこの施業地の条件（計算仕様 9章）。
  // この施業地の作業道開設の費用・補助と、バックホウの回送費は入れない。
  const perM3 = (amount) => (vol.salesVolume > 0 ? amount / vol.salesVolume : null);
  const roadRow = costs.rows.find(({ id }) => id === "road");
  const roadRunning = roadRow ? roadRow.repair + roadRow.fuel + roadRow.wear : 0;
  const variable = costs.running.repair + costs.running.fuel + costs.running.wear - roadRunning;
  const transport = sum(costs.haul.items.filter(({ asset }) => timberAssets.includes(asset)).map(({ amount }) => amount));
  const margin = vol.salesVolume > 0 ? {
    averagePrice: business.averagePrice,
    subsidy: perM3(subsidy.thinningAmount),
    owner: business.ownerPayment,
    delivery: business.delivery,
    salesExpense: business.salesExpense,
    variable: perM3(variable),
    // 回送費は施業地ごとの額なので、この施業地と同じ大きさの仕事を続けるとみなして 1 m³ あたりに直す。
    transport: perM3(transport),
    roadSubsidy: road.subsidy,
    roadRunning: road.running,
  } : null;
  if (margin) margin.total = margin.averagePrice + margin.subsidy + margin.roadSubsidy
    - margin.owner - margin.delivery - margin.salesExpense - margin.variable - margin.transport - margin.roadRunning;

  const needed = fixed.total + business.targetProfit;
  let required = null;
  let requiredReason = null;
  if (shortages.length) requiredReason = "shortage";
  else if (!margin) requiredReason = "noSalesVolume";
  else if (needed <= 0) required = 0;
  else if (margin.total <= 0) requiredReason = "marginNotPositive";
  else required = needed / margin.total;
  // 損益分岐点は目標利益によらない。限界利益が 0 以下なら、いくら働いても固定費を回収できない。
  const breakEven = shortages.length || !margin ? null
    : fixed.total <= 0 ? 0 : margin.total > 0 ? fixed.total / margin.total : null;

  // 補助金は事業の収入として受けるので、利益の割合は 木材売上 ＋ 補助金（収入）で割る。
  const yearAt = (V) => {
    if (V === null || V === undefined || !margin) return null;
    const sales = V * margin.averagePrice;
    const subsidy = V * (margin.subsidy + margin.roadSubsidy);
    const profit = V * margin.total - fixed.total;
    return {
      volume: V, sales, subsidy, revenue: sales + subsidy,
      ownerDelivery: V * (margin.owner + margin.delivery + margin.salesExpense),
      variable: V * (margin.variable + margin.transport + margin.roadRunning),
      fixed: fixed.total,
      profit,
      profitRate: sales + subsidy > 0 ? profit / (sales + subsidy) : null,
    };
  };
  const year = { secured: yearAt(business.salesVolume), capacity: shortages.length ? null : yearAt(capacity) };

  // 一般管理費を率で配るとき：その率で年間の一般管理費を回収できるか（一致させず、差を出す）。
  let overheadRecovery = null;
  if (business.overhead.method === "rate") {
    const volume = business.salesVolume ?? capacity;
    const roadDirect = roadRow ? roadRow.labor + roadRow.depreciation + roadRunning + costs.haul.total - transport : 0;
    const yearRoad = volume * road.running + roadDaysAt(volume) * (roadWorkers.length * rt.labor + perRoadDay("daily"));
    const recovered = ((perM3(costs.direct - roadDirect) ?? 0) * volume + yearRoad) * business.overhead.rate;
    overheadRecovery = { volume, recovered, management: business.managementTotal, difference: recovered - business.managementTotal };
  }

  return {
    owned, crewSize, used, shortages, teams, road, limitedBy, perTeam, capacity, districtsPerYear,
    holdBottlenecks: hold.bottlenecks,
    unusedWorkers, unusedMachines, idlePersonDays, idleMachineDays,
    fixed, margin, required: required === null ? null : { volume: required, area: required / business.volumePerHectare },
    breakEven: breakEven === null ? null : { volume: breakEven, area: breakEven / business.volumePerHectare },
    requiredReason, salesVolume: business.salesVolume, overheadRecovery, year,
  };
}
