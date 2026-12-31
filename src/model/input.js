// 保存データ（v4）から計算の入力を作る変換と検査（計算仕様 2章）。
// 画面と同じ単位（比率は %）で受け取り、小数への換算はここだけで行う。
// 空欄は 施業地 → 経営体の設定 → 公開版の標準値 の順で埋め、埋めた値と出どころを filled に残す。
// 誤りは { id, values } で返し、日本語の文は画面の側に置く。

import { calcVersion, coefficients } from "./coefficients.js";
import {
  cableDefaults, crewTypes, defaultBusiness, defaultDistrictConditions, defaultField, defaultSubsidy, defaultTree,
  exampleDistrict, grades, planFromCrewType, species, vehicleMachineReach,
} from "./defaults.js";
import { sum } from "./math.js";
import { stemVolume } from "./stem-volume.js";
import { roadUnits } from "./subsidy.js";

export const formatName = "timber-production-cost";
export const formatVersion = 4;

const blank = (value) => value === null || value === undefined || value === "";
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

// 公開版の標準値だけで作った保存データ（例の施業地と、テンプレートごとの例のシナリオ）。
export function exampleSaved() {
  return {
    format: formatName, version: formatVersion, calcVersion,
    business: {},
    districts: [structuredClone(exampleDistrict)],
    plans: Object.keys(crewTypes).map((id) => planFromCrewType(id)),
    adjustments: { k: {} },
    selection: { baseId: null, planId: "example-mechanical" },
  };
}

// 前の保存データの名前を今の名前に読み替える（2026-12-17 にフォワーダを積載 3 t・5 t から 4 t・6 t にした）。
// 版を変えずに読むたびに通す。元のデータは書き換えない。
const renamedMachines = { "forwarder-3t": "forwarder-4t", "forwarder-5t": "forwarder-6t" };
const renameAsset = (asset) => {
  const [type, index] = String(asset).split(":");
  return renamedMachines[type] ? `${renamedMachines[type]}:${index}` : asset;
};
const renameKeys = (obj) => (obj && typeof obj === "object"
  ? Object.fromEntries(Object.entries(obj).map(([key, value]) => [renamedMachines[key] ?? key, value])) : obj);

// v3 は施業地の立木材積・直径・樹高を樹種ごとに持っていた。v4 は1組と、スギの割合（%）で持つ。
// 片方の樹種の直径・樹高が空欄なら v3 の標準値を使い、両方空欄なら空欄のまま（2樹種を合わせると今の標準値に近い）。
// 1樹種だけなら、入れた値か、空欄なら v3 のその樹種の標準値。
const v3Species = ["sugi", "hinoki"];
const v3Trees = { sugi: { dbh: 28, height: 21 }, hinoki: { dbh: 22.4, height: 21 } };
const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

// 2樹種を1組にまとめる。樹高は本数の平均、直径は平均単木材積（総材積 ÷ 総本数）に合う値にする。
// 材積で重み付けして平均すると、太い木に寄って本数が少なく出て、造材などの日数が短くなりすぎる。
function combineTrees(trees) {
  const used = trees.filter(({ weight }) => weight > 0);
  if (used.length === 1) return { dbh: used[0].dbh, height: used[0].height };
  const stems = used.map(({ weight, dbh, height }) => weight / stemVolume("sugi", dbh, height)); // 計算と同じく東京スギの表で求める
  const total = sum(stems);
  // 材積を求められない値が混じるときは空欄に戻し、標準値で計算する
  if (!Number.isFinite(total) || !(total > 0)) return { dbh: null, height: null };
  const height = sum(used.map((tree, i) => stems[i] * tree.height)) / total;
  const target = sum(used.map(({ weight }) => weight)) / total;
  // 細い木のほうが高いと、合う直径が2つの直径の外に出ることがあるので、幅を取って探す
  let low = Math.min(...used.map(({ dbh }) => dbh)) / 2;
  let high = Math.max(...used.map(({ dbh }) => dbh)) * 2;
  for (let i = 0; i < 40; i += 1) {
    const middle = (low + high) / 2;
    if (stemVolume("sugi", middle, height) < target) low = middle;
    else high = middle;
  }
  return { dbh: high, height };
}

function upgradeDistrict(district, mix) {
  if (!district?.species) return district;
  const old = (s) => district.species[s] ?? {};
  const given = v3Species.some((s) => !blank(old(s).standing));
  const standing = (s) => (blank(old(s).standing) ? 0 : old(s).standing);
  const total = given ? sum(v3Species.map(standing)) : district.standingTotal ?? null;
  const sugiShare = given && total > 0 ? round(standing("sugi") / total * 100, 6) : null;
  const weight = (s) => (given && total > 0 ? standing(s) / total : (mix?.[s] ?? 50) / 100);
  const combined = combineTrees(v3Species.map((s) => ({
    weight: weight(s), dbh: blank(old(s).dbh) ? v3Trees[s].dbh : old(s).dbh, height: blank(old(s).height) ? v3Trees[s].height : old(s).height,
  })));
  const value = (key) => (combined[key] === null || (v3Species.every((s) => weight(s) > 0 && blank(old(s)[key]))) ? null : round(combined[key], 1));
  // v3 で書かれていない条件は、保存したときの v3 の標準値で計算していたので、その値を書き込む
  const field = district.field?.direction === "mixed" && blank(district.field.uphillShare) ? { ...district.field, uphillShare: 50 } : district.field ?? {};
  const subsidy = { thinningEligible: false, roadEligible: false, ...district.subsidy };
  return {
    ...district, field, subsidy, standingTotal: total, sugiShare, dbh: value("dbh"), height: value("height"),
    species: Object.fromEntries(species.map((s) => [s, { ratios: old(s).ratios ?? null, prices: old(s).prices ?? null }])),
  };
}

// フォワーダの出典と1回に積む材積は、施業地ごとの値から経営体の値に移した（2026-12-25）。
// 施業地で違う値が入っていたら、選んでいるシナリオA の値を優先する。A が空欄なら標準値で計算していたので、空欄のままにする。
// A がフォワーダを使わないとき（架線系や例のシナリオを選んでいるとき）は、初めに見つかった値にする。
function moveForwarder(saved) {
  const districts = Array.isArray(saved.districts) ? saved.districts : [];
  const has = (d) => d?.field && ("forwarderCondition" in d.field || "forwarderLoad" in d.field);
  if (!districts.some(has)) return saved;
  const plans = Array.isArray(saved.plans) ? saved.plans : [];
  const current = plans.find((p) => p?.id === saved.selection?.planId);
  const typeOf = (plan) => plan?.rows?.find((r) => r.id === "carry")?.machines?.[0]?.split(":")[0];
  const fieldOf = (plan) => districts.find((d) => d?.id === plan.districtId)?.field ?? {};
  const currentType = typeOf(current);
  const forwarder = { ...(saved.business?.forwarder ?? {}) };
  const loads = { ...(forwarder.loads ?? {}) };
  for (const plan of [current, ...plans].filter(Boolean)) {
    const field = fieldOf(plan);
    const type = typeOf(plan);
    const mayFill = !currentType || plan === current;
    if (mayFill && blank(forwarder.condition) && !blank(field.forwarderCondition)) forwarder.condition = field.forwarderCondition;
    if (type && (mayFill || type !== currentType) && blank(loads[type]) && !blank(field.forwarderLoad)) loads[type] = field.forwarderLoad;
  }
  return {
    ...saved, business: { ...(saved.business ?? {}), forwarder: { ...forwarder, loads } },
    districts: districts.map((d) => {
      if (!has(d)) return d;
      const { forwarderCondition, forwarderLoad, ...field } = d.field;
      return { ...d, field };
    }),
  };
}

// 前の版の経営体の値を、今の入れ方に直す。
export function upgradeBusiness(raw) {
  const b = { ...raw };
  // 年間の事業量は、材積で入れていたのを面積に変えた（2026-12-25）。欄で読める桁にするため 0.01 ha に丸める。
  if ("salesVolume" in b) {
    if (blank(b.annualArea) && isNumber(b.salesVolume)) b.annualArea = round(b.salesVolume / (b.volumePerHectare || defaultBusiness.volumePerHectare), 2);
    delete b.salesVolume;
  }
  // 作業道の開設は、年間の延長で入れていたのを ha あたりに変えた（2026-12-31）。面積が無ければ直せないので、値を落とす（dropsRoad で知らせる）。
  if ("annualRoadLength" in b) {
    if (blank(b.roadLengthPerHectare) && isNumber(b.annualRoadLength) && b.annualArea > 0) b.roadLengthPerHectare = round(b.annualRoadLength / b.annualArea, 2);
    delete b.annualRoadLength;
  }
  return b;
}
export const dropsRoad = (raw) => raw?.annualRoadLength > 0 && blank(upgradeBusiness(raw).roadLengthPerHectare);

export function upgradeSaved(saved) {
  if (!saved || typeof saved !== "object") return saved;
  const out = { ...saved };
  if (Array.isArray(saved.plans)) {
    out.plans = saved.plans.map((plan) => (Array.isArray(plan?.rows)
      ? { ...plan, rows: plan.rows.map((row) => ({ ...row, machines: (row.machines ?? []).map(renameAsset) })) } : plan));
  }
  if (saved.business && typeof saved.business === "object") {
    const b = upgradeBusiness(saved.business);
    if (b.machines) b.machines = renameKeys(b.machines);
    if (b.owned?.machines) b.owned = { ...b.owned, machines: renameKeys(b.owned.machines) };
    out.business = b;
  }
  if (saved.format === formatName && saved.version === 3) {
    out.version = formatVersion;
    if (Array.isArray(saved.districts)) out.districts = saved.districts.map((d) => upgradeDistrict(d, saved.business?.mix));
  }
  return moveForwarder(out);
}

// 保存データの形を確かめる。版が v4 でなければ読まない（v3 は upgradeSaved を通してから渡す）。
export function checkSaved(saved) {
  if (!saved || saved.format !== formatName) return [{ id: "notSavedData", values: {} }];
  if (saved.version !== formatVersion) return [{ id: "unsupportedVersion", values: { version: saved.version ?? null } }];
  const errors = [];
  const districtIds = new Set((saved.districts ?? []).map(({ id }) => id));
  if (districtIds.size !== (saved.districts ?? []).length) errors.push({ id: "duplicateDistrictId", values: {} });
  const planIds = new Set((saved.plans ?? []).map(({ id }) => id));
  if (planIds.size !== (saved.plans ?? []).length) errors.push({ id: "duplicatePlanId", values: {} });
  for (const plan of saved.plans ?? []) {
    if (!districtIds.has(plan.districtId)) errors.push({ id: "planDistrictMissing", values: { plan: plan.id, district: plan.districtId } });
  }
  return errors;
}

export function readBusiness(raw = {}) {
  const errors = [];
  const filled = [];
  const pick = (key) => {
    if (!blank(raw[key])) return raw[key];
    filled.push({ path: `business.${key}`, value: defaultBusiness[key], from: "default" });
    return structuredClone(defaultBusiness[key]);
  };
  const nonNegative = (path, value) => {
    if (!isNumber(value) || value < 0) errors.push({ id: "invalidNumber", values: { path } });
    return value;
  };
  const positive = (path, value) => {
    if (!isNumber(value) || value <= 0) errors.push({ id: "mustBePositive", values: { path } });
    return value;
  };

  const salary = nonNegative("business.salary", pick("salary"));
  // 社会保険は空欄なら 給与 × 法定の事業主負担の率（21.0%）。経営体が入れたらその値。
  const benefitsGiven = !blank(raw.benefits);
  const benefits = nonNegative("business.benefits", benefitsGiven ? raw.benefits : salary * defaultBusiness.benefitsRate);
  if (!benefitsGiven) filled.push({ path: "business.benefits", value: benefits, from: "salary × benefitsRate" });
  const workDays = positive("business.workDays", pick("workDays"));
  // 一般管理費は費目ごと。空欄の費目は標準値の同じ費目の年額を使う。
  const managementRaw = Array.isArray(raw.management) ? raw.management : [];
  const managementBase = defaultBusiness.management;
  const management = Array.from({ length: Math.max(managementRaw.length, managementBase.length) }, (_, i) => {
    const given = managementRaw[i] ?? {};
    const base = managementBase[i] ?? { id: null, amount: 0 };
    if (blank(given.amount)) filled.push({ path: `business.management.${i}`, value: base.amount, from: "default" });
    const amount = blank(given.amount) ? base.amount : given.amount;
    // 費目名は、利用者が付けた名前（label）があればそれ、なければ標準値の費目の id。文は画面の側に置く。
    return { id: base.id ?? null, label: given.label ?? null, amount: nonNegative(`business.management.${i}`, amount) };
  });
  const overheadRaw = pick("overhead");
  const overhead = { method: overheadRaw.method === "rate" ? "rate" : "daily", rate: null };
  if (overhead.method === "rate") overhead.rate = nonNegative("business.overhead.rate", overheadRaw.rate) / 100;
  const machines = {};
  const rawMachines = raw.machines ?? {};
  for (const [type, base] of Object.entries(defaultBusiness.machines)) {
    const given = rawMachines[type] ?? {};
    const m = {};
    for (const key of Object.keys(base)) {
      if (!blank(given[key])) m[key] = given[key];
      else {
        m[key] = base[key];
        if (Object.keys(given).length) filled.push({ path: `business.machines.${type}.${key}`, value: base[key], from: "default" });
      }
    }
    // 購入補助は購入価格に対する割合で決まるので、価格だけを変えたら、標準値と同じ割合の額にする
    if (blank(given.purchaseSubsidy) && !blank(given.purchasePrice)) m.purchaseSubsidy = given.purchasePrice * base.purchaseSubsidy / base.purchasePrice;
    // 燃料の消費量と単価を入れたときはその積、入れていなければ円/日の値（設計基準の円/時 × 6時間）。
    const fuelPerDay = !blank(given.fuelLitersPerDay) && !blank(given.fuelPrice) ? given.fuelLitersPerDay * given.fuelPrice
      : !blank(given.fuelPerDay) ? given.fuelPerDay
        : !blank(base.fuelLitersPerDay) && !blank(base.fuelPrice) ? base.fuelLitersPerDay * base.fuelPrice : base.fuelPerDay;
    const path = `business.machines.${type}`;
    nonNegative(`${path}.purchasePrice`, m.purchasePrice);
    if (!isNumber(m.purchaseSubsidy) || m.purchaseSubsidy < 0 || m.purchaseSubsidy > m.purchasePrice) {
      errors.push({ id: "invalidNumber", values: { path: `${path}.purchaseSubsidy` } });
    }
    positive(`${path}.lifeYears`, m.lifeYears);
    positive(`${path}.ratedHours`, m.ratedHours);
    nonNegative(`${path}.repairRate`, m.repairRate);
    nonNegative(`${path}.fuelPerDay`, fuelPerDay);
    nonNegative(`${path}.wearPerM3`, m.wearPerM3);
    machines[type] = {
      purchasePrice: m.purchasePrice, purchaseSubsidy: m.purchaseSubsidy, lifeYears: m.lifeYears,
      repairRate: m.repairRate / 100, ratedHours: m.ratedHours,
      fuelPerDay, wearPerM3: m.wearPerM3, source: m.source, priceSource: m.priceSource, priceConfidence: m.priceConfidence,
    };
  }

  // 保有する人と機械：書かない（null）なら「シナリオの班に合わせる」で、計算のたびにこのシナリオの班から作る（計算仕様 2章）。
  // 書いてあれば「保有する人数と台数を指定する」。
  let owned = null;
  if (!blank(raw.owned)) {
    owned = { workers: raw.owned.workers, machines: { ...(raw.owned.machines ?? {}) } };
    if (!Number.isInteger(owned.workers) || owned.workers <= 0) errors.push({ id: "mustBePositive", values: { path: "business.owned.workers" } });
    for (const [type, count] of Object.entries(owned.machines)) {
      if (!Object.hasOwn(machines, type)) errors.push({ id: "unknownMachine", values: { type } });
      if (!Number.isInteger(count) || count < 0) errors.push({ id: "invalidNumber", values: { path: `business.owned.machines.${type}` } });
    }
  }

  // ヒノキと3つ目の樹種の割合を入れ、スギは残り（保存データにスギの割合があればその値）。
  const mixRaw = pick("mix");
  const hinokiMix = mixRaw.hinoki ?? defaultBusiness.mix.hinoki;
  const otherMix = mixRaw.other ?? 0;
  const mixPercent = { sugi: mixRaw.sugi ?? 100 - hinokiMix - otherMix, hinoki: hinokiMix, other: otherMix };
  const mixTotal = sum(species.map((s) => mixPercent[s]));
  if (Math.abs(mixTotal - 100) > 1e-9 || species.some((s) => mixPercent[s] < 0)) errors.push({ id: "mixNot100", values: { total: mixTotal } });
  const mix = Object.fromEntries(species.map((s) => [s, mixPercent[s] / 100]));
  // 比率と単価は、樹種ごと・材ごとに、空欄なら標準値
  const ratiosRaw = pick("ratios");
  const pricesRaw = pick("prices");
  const filledGrades = (given, key) => Object.fromEntries(species.map((s) => [s,
    Object.fromEntries(grades.map((g) => [g, given[s]?.[g] ?? defaultBusiness[key][s][g]]))]));
  const ratios = {};
  for (const s of species) {
    // A＋B＋C は 100% 以下。残りは林地残材。
    const given = filledGrades(ratiosRaw, "ratios")[s];
    const total = sum(grades.map((g) => given[g]));
    if (grades.some((g) => !isNumber(given[g]) || given[g] < 0)) errors.push({ id: "invalidNumber", values: { path: `business.ratios.${s}` } });
    if (total > 100 + 1e-9) errors.push({ id: "businessRatioOver100", values: { species: s, total } });
    if (!(total > 0)) errors.push({ id: "businessRatioZero", values: { species: s } });
    ratios[s] = Object.fromEntries(grades.map((g) => [g, given[g] / 100]));
  }
  const prices = filledGrades(pricesRaw, "prices");
  for (const s of species) for (const g of grades) nonNegative(`business.prices.${s}.${g}`, prices[s][g]);

  const volumePerHectare = positive("business.volumePerHectare", pick("volumePerHectare"));
  const annualArea = blank(raw.annualArea) ? null : nonNegative("business.annualArea", raw.annualArea);
  const salesVolume = annualArea === null ? null : annualArea * volumePerHectare;
  const roadLengthPerHectare = nonNegative("business.roadLengthPerHectare", pick("roadLengthPerHectare"));
  const ownerPayment = nonNegative("business.ownerPayment", pick("ownerPayment"));
  const delivery = nonNegative("business.delivery", pick("delivery"));
  const salesExpense = nonNegative("business.salesExpense", pick("salesExpense"));
  // 補助率は間伐・作業道で共通の1つ。前の保存データの subsidyRates.thinning は、その値として読む
  const rateRaw = !blank(raw.subsidyRate) ? raw.subsidyRate
    : !blank(raw.subsidyRates?.thinning) ? raw.subsidyRates.thinning : defaultBusiness.subsidyRate;
  const subsidyRate = blank(rateRaw) ? null : rateRaw / 100;
  // 作業道の補助（円/m）。傾斜は施業地で違うので経営体の値として持ち、空欄なら 15度以上の標準単価 × 補助率。
  const roadSubsidyPerMeter = blank(raw.roadSubsidyPerMeter) ? roadUnits.steep * (subsidyRate ?? 0)
    : nonNegative("business.roadSubsidyPerMeter", raw.roadSubsidyPerMeter);
  const targetProfit = nonNegative("business.targetProfit", pick("targetProfit"));
  const forwarder = { condition: raw.forwarder?.condition ?? defaultBusiness.forwarder.condition, loads: {} };
  for (const [type, load] of Object.entries(raw.forwarder?.loads ?? {})) {
    if (!blank(load)) forwarder.loads[type] = positive(`business.forwarder.loads.${type}`, load);
  }

  // 平均単価：販売材積 1 m³ あたり。混交比 × 樹種ごとの A／B／C × 経営体の材種の単価を、販売に回る割合で割る（計算仕様 9章）
  const soldShare = sum(species.flatMap((s) => grades.map((g) => mix[s] * ratios[s][g])));
  const averagePrice = soldShare > 0 ? sum(species.flatMap((s) => grades.map((g) => mix[s] * ratios[s][g] * (prices[s]?.[g] ?? 0)))) / soldShare : 0;

  return {
    business: {
      salary, benefits, benefitsRate: defaultBusiness.benefitsRate, workDays, management, managementTotal: sum(management.map(({ amount }) => amount)), overhead,
      machines, owned, mix, ratios, prices, annualArea, salesVolume, volumePerHectare, roadLengthPerHectare, roadSubsidyPerMeter, ownerPayment, delivery, salesExpense,
      subsidyRate, targetProfit, averagePrice, forwarder,
    },
    filled, errors,
  };
}

export function readDistrict(raw, business) {
  const errors = [];
  const filled = [];
  const path = (key) => `district.${key}`;
  const fromDefault = (key, value) => {
    filled.push({ path: path(key), value, from: "default" });
    return value;
  };

  // 立木材積・直径・樹高は樹種を分けず1組。樹種ごとの材積は、樹種構成（スギの割合）で分ける。
  const standingTotal = blank(raw.standingTotal) ? null : raw.standingTotal;
  if (standingTotal === null) errors.push({ id: "standingMissing", values: {} });
  else if (standingTotal <= 0) errors.push({ id: "mustBePositive", values: { path: path("standingTotal") } });
  else if (!isNumber(standingTotal)) errors.push({ id: "invalidNumber", values: { path: path("standingTotal") } });
  // sugiShare はヒノキ以外の割合（100 − ヒノキの割合）。そのうち otherShare が3つ目の樹種で、残りがスギ。
  let sugiShare = raw.sugiShare;
  if (blank(sugiShare)) {
    sugiShare = (business.mix.sugi + business.mix.other) * 100;
    filled.push({ path: path("sugiShare"), value: sugiShare, from: "business.mix" });
  }
  if (!isNumber(sugiShare) || sugiShare < 0 || sugiShare > 100) errors.push({ id: "invalidNumber", values: { path: path("sugiShare") } });
  let otherShare = raw.otherShare;
  if (blank(otherShare)) {
    const nonHinoki = business.mix.sugi + business.mix.other;
    otherShare = nonHinoki > 0 ? sugiShare * business.mix.other / nonHinoki : 0;
    if (otherShare > 0) filled.push({ path: path("otherShare"), value: otherShare, from: "business.mix" });
  }
  if (!isNumber(otherShare) || otherShare < 0) errors.push({ id: "invalidNumber", values: { path: path("otherShare") } });
  else if (otherShare > sugiShare + 1e-9) errors.push({ id: "shareOver100", values: { total: 100 - sugiShare + otherShare } });
  const total = standingTotal ?? 0;
  const standing = { sugi: total * (sugiShare - otherShare) / 100, hinoki: total * (100 - sugiShare) / 100, other: total * otherShare / 100 };
  const dbh = blank(raw.dbh) ? fromDefault("dbh", defaultTree.dbh) : raw.dbh;
  const height = blank(raw.height) ? fromDefault("height", defaultTree.height) : raw.height;
  if (!(dbh > 0)) errors.push({ id: "mustBePositive", values: { path: path("dbh") } });
  if (!(height > 0)) errors.push({ id: "mustBePositive", values: { path: path("height") } });

  const trees = {};
  for (const s of species) {
    const r = raw.species?.[s] ?? {};
    // A／B／C は樹種ごとに一組。1つでも空欄なら経営体の A／B／C。
    // A＋B＋C は 100% 以下。残り（100% − 合計）は林地残材で、搬出しない。
    const ratioGiven = r.ratios && grades.every((g) => !blank(r.ratios[g]));
    const ratios = ratioGiven ? Object.fromEntries(grades.map((g) => [g, r.ratios[g] / 100])) : { ...business.ratios[s] };
    if (!ratioGiven) filled.push({ path: `district.species.${s}.ratios`, value: business.ratios[s], from: "business" });
    if (grades.some((g) => !isNumber(ratios[g]) || ratios[g] < 0)) errors.push({ id: "invalidNumber", values: { path: `district.species.${s}.ratios` } });
    const used = sum(grades.map((g) => ratios[g]));
    if (used > 1 + 1e-9) errors.push({ id: "ratioOver100", values: { species: s, total: used * 100 } });
    if (!(used > 0) && standing[s] > 0) errors.push({ id: "ratioZero", values: { species: s } });
    const prices = {};
    for (const g of grades) {
      if (blank(r.prices?.[g])) {
        prices[g] = business.prices[s][g];
        filled.push({ path: `district.species.${s}.prices.${g}`, value: prices[g], from: "business" });
      } else prices[g] = r.prices[g];
      if (!isNumber(prices[g]) || prices[g] < 0) errors.push({ id: "invalidNumber", values: { path: `district.species.${s}.prices.${g}` } });
    }
    trees[s] = { standing: standing[s], dbh, height, ratios, used, prices };
  }

  const distance = blank(raw.distance) ? fromDefault("distance", defaultDistrictConditions.distance) : raw.distance;
  if (!isNumber(distance) || distance <= 0) errors.push({ id: "mustBePositive", values: { path: path("distance") } });
  const roadLength = blank(raw.roadLength) ? fromDefault("roadLength", defaultDistrictConditions.roadLength) : raw.roadLength;
  if (!isNumber(roadLength) || roadLength < 0) errors.push({ id: "invalidNumber", values: { path: path("roadLength") } });
  // 作業道開設の日生産性（m/日）は傾斜で変わるので、施業地で変えられる。空欄（null）なら経営体の「生産性」の値。
  const roadDaily = blank(raw.roadDaily) ? null : raw.roadDaily;
  if (roadDaily !== null && (!isNumber(roadDaily) || roadDaily <= 0)) errors.push({ id: "mustBePositive", values: { path: path("roadDaily") } });

  const haulDistance = blank(raw.haulDistance) ? fromDefault("haulDistance", defaultDistrictConditions.haulDistance) : raw.haulDistance;
  if (!isNumber(haulDistance) || haulDistance < 0) errors.push({ id: "invalidNumber", values: { path: path("haulDistance") } });

  // 所有者返却金と木材運搬費は施業地ごとに変えられる。入れなければ経営体の値。
  const perM3 = {};
  for (const key of ["ownerPayment", "delivery"]) {
    perM3[key] = blank(raw[key]) ? business[key] : raw[key];
    if (blank(raw[key])) filled.push({ path: path(key), value: business[key], from: "business" });
    else if (!isNumber(raw[key]) || raw[key] < 0) errors.push({ id: "invalidNumber", values: { path: path(key) } });
  }

  const field = {};
  for (const [key, value] of Object.entries(defaultField)) {
    if (!blank(raw.field?.[key])) field[key] = raw.field[key];
    else {
      field[key] = structuredClone(value);
      if (value !== null) filled.push({ path: `district.field.${key}`, value, from: "default" });
    }
  }
  if (!isNumber(field.winchShare) || field.winchShare < 0 || field.winchShare > 100) errors.push({ id: "invalidNumber", values: { path: "district.field.winchShare" } });
  if (!isNumber(field.uphillShare) || field.uphillShare < 0 || field.uphillShare > 100) errors.push({ id: "invalidNumber", values: { path: "district.field.uphillShare" } });
  field.winchShare /= 100;
  field.uphillShare /= 100;
  const subsidy = { ...defaultSubsidy, ...(raw.subsidy ?? {}) };
  // 齢級は林齢（年）から求める（1齢級は5年）。林齢が無い保存データは、入っている齢級を使う。
  if (!blank(subsidy.standAge)) subsidy.age = Math.ceil(subsidy.standAge / 5);

  const area = blank(raw.area) ? null : raw.area;
  if (area !== null && (!isNumber(area) || area <= 0)) errors.push({ id: "mustBePositive", values: { path: path("area") } });

  return {
    district: { id: raw.id, name: raw.name, example: Boolean(raw.example), area, distance, roadLength, roadDaily, haulDistance, ...perM3, standingTotal, sugiShare, otherShare, dbh, height, species: trees, field, subsidy },
    filled, errors,
  };
}

// 架線の標準値は機種で変わるので、シナリオの機械を見て埋める。
export function fillCableField(district, plan, filled = []) {
  const types = plan.rows.filter(({ id }) => id === "cable").flatMap(({ machines }) => machines.map((m) => m.split(":")[0]));
  const type = types.find((t) => t === "tower" || t === "swing");
  const field = { ...district.field };
  for (const key of ["cableDistance", "machineReach"]) {
    if (field[key] !== null) continue;
    field[key] = type ? cableDefaults[type][key] : key === "machineReach" ? vehicleMachineReach : null;
    if (field[key] !== null) filled.push({ path: `district.field.${key}`, value: field[key], from: "default" });
  }
  return { ...district, field };
}

export function readPlan(raw) {
  const errors = [];
  if (!raw || !Array.isArray(raw.rows)) return { plan: null, errors: [{ id: "planMissing", values: {} }] };
  if (!Object.hasOwn(crewTypes, raw.crewTypeId)) errors.push({ id: "crewTypeMissing", values: { crewType: raw.crewTypeId ?? null } });
  const rowIds = new Set();
  for (const row of raw.rows) {
    if (rowIds.has(row.id)) errors.push({ id: "duplicateRow", values: { row: row.id } });
    rowIds.add(row.id);
    if (new Set(row.machines).size !== row.machines.length) errors.push({ id: "duplicateMachine", values: { row: row.id } });
    for (const asset of row.machines) {
      const [type, index] = asset.split(":");
      if (!Object.hasOwn(defaultBusiness.machines, type) || !(Number(index) >= 1) || !Number.isInteger(Number(index))) {
        errors.push({ id: "unknownMachine", values: { row: row.id, asset } });
      }
    }
  }
  return {
    plan: { id: raw.id, name: raw.name, districtId: raw.districtId, crewTypeId: raw.crewTypeId,
      rows: raw.rows.map((row) => ({ id: row.id, workers: [...row.workers], machines: [...row.machines] })) },
    errors,
  };
}

// 会社ごとの補正（計算仕様 5章）。調整係数の空欄は 1、実測値の空欄は null（式を使う）。
export const adjustmentKeys = ["fell", "handBuck", "processor-025", "processor-045", "direct", "winch", "forwarder", "tower", "swing", "road", "stack"];
// 実測値は生産性そのものなので、調整係数と違って機械の大きさと人数ごとに分ける。[実測値の key, 調整係数の key]
export const measuredKeys = [["road", "road"], ["fell", "fell"], ["direct", "direct"], ["winch", "winch"], ["winchPair", "winch"], ["tower", "tower"], ["swing", "swing"],
  ["processor-025", "processor-025"], ["processor-045", "processor-045"], ["handBuck", "handBuck"], ["forwarder-4t", "forwarder"], ["forwarder-6t", "forwarder"], ["stack", "stack"]];

export function readAdjustments(raw = {}) {
  const errors = [];
  const k = {};
  for (const key of adjustmentKeys) {
    const value = raw.k?.[key];
    k[key] = blank(value) ? 1 : value;
    if (!isNumber(k[key]) || k[key] <= 0) errors.push({ id: "mustBePositive", values: { path: `adjustments.k.${key}` } });
  }
  const measured = {};
  for (const [key] of measuredKeys) {
    const value = raw.measured?.[key];
    measured[key] = blank(value) ? null : value;
    if (measured[key] !== null && (!isNumber(value) || value <= 0)) errors.push({ id: "mustBePositive", values: { path: `adjustments.measured.${key}` } });
  }
  return { adjustments: { k, measured }, errors };
}

export function inputFromSaved(original, planId) {
  const saved = upgradeSaved(original);
  const shapeErrors = checkSaved(saved);
  if (shapeErrors.length) return { input: null, plan: null, filled: [], errors: shapeErrors };
  const rawPlan = saved.plans.find(({ id }) => id === planId);
  if (!rawPlan) return { input: null, plan: null, filled: [], errors: [{ id: "planMissing", values: { plan: planId } }] };
  const rawDistrict = saved.districts.find(({ id }) => id === rawPlan.districtId);
  const b = readBusiness(saved.business);
  const d = readDistrict(rawDistrict, b.business);
  const p = readPlan(rawPlan);
  const a = readAdjustments(saved.adjustments);
  const filled = [...d.filled, ...b.filled];
  const district = p.plan ? fillCableField(d.district, p.plan, filled) : d.district;
  return {
    input: { district, business: b.business, coefficients, adjustments: a.adjustments, calcVersion },
    plan: p.plan,
    filled,
    errors: [...d.errors, ...b.errors, ...p.errors, ...a.errors],
  };
}
