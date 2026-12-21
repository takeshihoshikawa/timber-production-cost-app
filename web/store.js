// 例の団地とテンプレートごとの例のシナリオは保存せず、いつも標準値から作る（書き換えない）。
// 保存データ（saved）には、利用者が作った団地・シナリオと、経営体の値・補正・選んでいる2つのシナリオだけを持つ。

import { calcVersion, checkSaved, exampleSaved, formatName, formatVersion, planFromCrewType, upgradeSaved } from "../src/model/index.js";
import { crewTypeName, t } from "./text.js";

const KEY = "timber-production-cost:v4";
// 前の版の保存先。読むだけで、書き換えも削除もしない。
const OLD_KEY = "timber-production-cost:v3";

// 前の版の保存データを引き継いで開くとき true（計算が変わったことを知らせる）。
export function loadsOld(storage = globalThis.localStorage) {
  try { return !storage?.getItem(KEY) && Boolean(storage?.getItem(OLD_KEY)); } catch { return false; }
}

// 例の団地と例のシナリオ。名前は文言の表から付ける（計算は名前を持たない）。
export const examples = () => {
  const base = exampleSaved();
  return {
    districts: base.districts.map((d) => ({ ...d, name: t("example.district") })),
    plans: base.plans.map((p) => ({ ...p, name: t("example.planName", { name: crewTypeName(p.crewTypeId) }) })),
  };
};

export function blankSaved() {
  return {
    format: formatName, version: formatVersion, calcVersion,
    business: {}, districts: [], plans: [], adjustments: { k: {} },
    selection: { baseId: null, planId: "example-mechanical" },
  };
}

export function load(storage = globalThis.localStorage) {
  try {
    const text = storage?.getItem(KEY) ?? storage?.getItem(OLD_KEY);
    if (!text) return blankSaved();
    const saved = upgradeSaved(JSON.parse(text));
    return checkSaved(full(saved)).length ? blankSaved() : { ...blankSaved(), ...saved };
  } catch {
    return blankSaved();
  }
}

export function save(saved, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

// 計算に渡す、例を含めた保存データ。
export function full(saved) {
  const ex = examples();
  return { ...saved, districts: [...ex.districts, ...(saved.districts ?? [])], plans: [...(saved.plans ?? []), ...ex.plans] };
}

export const isExamplePlan = (id) => id?.startsWith("example-");
export const isExampleDistrict = (id) => id === "example";
export const findPlan = (saved, id) => full(saved).plans.find((p) => p.id === id) ?? null;
export const findDistrict = (saved, id) => full(saved).districts.find((d) => d.id === id) ?? null;

const newId = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function uniqueName(name, taken) {
  const [before, after] = t("copy.name").split("{n}").map((part) => part.replace("{name}", "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const root = name.replace(new RegExp(`${before}\\d+${after}$`), "");
  for (let i = 2; ; i += 1) {
    const candidate = t("copy.name", { name: root, n: i });
    if (!taken.includes(candidate)) return candidate;
  }
}

// 利用者のシナリオの名前は「シナリオ1、2…」。テンプレートは途中で替えられるので、名前に使わない。
const isNumberedName = (name) => new RegExp(`^${t("plan.numbered", { n: "\\d+" })}(${t("copy.name", { name: "", n: "\\d+" })})?$`).test(name);

export function numberedName(taken) {
  for (let n = 1; ; n += 1) {
    const candidate = t("plan.numbered", { n });
    if (!taken.includes(candidate)) return candidate;
  }
}

export function duplicatePlan(saved, planId, changes = {}) {
  const source = findPlan(saved, planId);
  const taken = full(saved).plans.map((p) => p.name);
  const name = isExamplePlan(planId) || isNumberedName(source.name) ? numberedName(taken) : uniqueName(source.name, taken);
  const copy = { ...structuredClone(source), id: newId("p"), name, ...changes };
  saved.plans.push(copy);
  return copy;
}

// 例のシナリオを書き換えようとしたら複製し、選んでいるシナリオをそちらに付け替える。
export function editablePlan(saved, planId) {
  if (!isExamplePlan(planId)) return saved.plans.find((p) => p.id === planId);
  const copy = duplicatePlan(saved, planId);
  if (saved.selection.planId === planId) saved.selection.planId = copy.id;
  else if (saved.selection.baseId === planId) saved.selection.baseId = copy.id;
  return copy;
}

export function duplicateDistrict(saved, districtId) {
  const source = findDistrict(saved, districtId);
  const copy = { ...structuredClone(source), id: newId("d"), example: false,
    name: uniqueName(source.name, full(saved).districts.map((d) => d.name)) };
  saved.districts.push(copy);
  return copy;
}

// 団地を書き換える前に呼ぶ。onlyThis なら「シナリオAだけ変える」（シナリオAだけを複製した団地へ）。
// 例の団地なら、同じ団地を使う保存したシナリオと比較中の2つのシナリオをまとめて新しい団地へ付け替える。
export function editableDistrict(saved, { onlyThis = false } = {}) {
  const plan = editablePlan(saved, saved.selection.planId);
  const districtId = plan.districtId;
  if (!onlyThis && !isExampleDistrict(districtId)) return saved.districts.find((d) => d.id === districtId);
  const copy = duplicateDistrict(saved, districtId);
  if (onlyThis) {
    plan.districtId = copy.id;
    return copy;
  }
  const baseId = saved.selection.baseId;
  if (baseId && findPlan(saved, baseId)?.districtId === districtId) {
    const base = editablePlan(saved, baseId);
    base.districtId = copy.id;
  }
  for (const p of saved.plans) if (p.districtId === districtId) p.districtId = copy.id;
  return copy;
}

export function newPlanFromType(saved, crewTypeId, districtId) {
  const plan = planFromCrewType(crewTypeId, districtId, newId("p"));
  plan.name = numberedName(full(saved).plans.map((p) => p.name));
  saved.plans.push(plan);
  return plan;
}

export function removePlan(saved, planId) {
  saved.plans = saved.plans.filter((p) => p.id !== planId);
  if (saved.selection.planId === planId) saved.selection.planId = saved.selection.baseId ?? "example-mechanical";
  if (saved.selection.baseId === planId || saved.selection.baseId === saved.selection.planId) saved.selection.baseId = null;
}

export function removeDistrict(saved, districtId) {
  for (const p of saved.plans.filter((plan) => plan.districtId === districtId)) removePlan(saved, p.id);
  saved.districts = saved.districts.filter((d) => d.id !== districtId);
}

// 画面に出ている（シナリオAとBに選んでいる）保存したシナリオ。
export const shownPlans = (saved) => saved.plans.filter((p) => p.id === saved.selection.planId || p.id === saved.selection.baseId);

// 画面に出ているシナリオと、それだけが使っていた団地を消し、最初の選び方に戻す。ほかのシナリオと経営体の設定は残す。
export function clearShown(saved) {
  const shown = shownPlans(saved);
  saved.plans = saved.plans.filter((p) => !shown.includes(p));
  const unused = new Set(shown.map((p) => p.districtId).filter((id) => !saved.plans.some((p) => p.districtId === id)));
  saved.districts = saved.districts.filter((d) => !unused.has(d.id));
  saved.selection = blankSaved().selection;
}

export function exportFile(saved, { planIds = null, business = true } = {}) {
  const plans = (planIds ? saved.plans.filter((p) => planIds.includes(p.id)) : saved.plans);
  const districtIds = new Set(plans.map((p) => p.districtId));
  return {
    format: formatName, version: formatVersion, calcVersion,
    business: business ? saved.business : {},
    districts: saved.districts.filter((d) => districtIds.has(d.id)),
    plans, adjustments: business ? saved.adjustments : { k: {} },
    selection: saved.selection,
  };
}

// 読み込んだ団地・シナリオは今のものを上書きせずに足す。ファイルの id は今の id と重なりうるので付け替える。
// useBusiness なら経営体の設定と補正も読み込んだ値にする（「ファイルの経営体の設定を使う」）。
export function importFile(saved, original, { useBusiness = false } = {}) {
  const file = upgradeSaved(original);
  const errors = checkSaved(full(file));
  if (errors.length) return { errors, calcVersionDiffers: false };
  const ids = new Map();
  for (const d of file.districts) {
    const copy = { ...structuredClone(d), id: newId("d") };
    if (full(saved).districts.some((x) => x.name === copy.name)) copy.name = uniqueName(copy.name, full(saved).districts.map((x) => x.name));
    ids.set(d.id, copy.id);
    saved.districts.push(copy);
  }
  const planIds = new Map();
  for (const p of file.plans) {
    const copy = { ...structuredClone(p), id: newId("p"), districtId: ids.get(p.districtId) ?? p.districtId };
    const taken = full(saved).plans.map((x) => x.name);
    if (taken.includes(copy.name)) copy.name = isNumberedName(copy.name) ? numberedName(taken) : uniqueName(copy.name, taken);
    planIds.set(p.id, copy.id);
    saved.plans.push(copy);
  }
  if (useBusiness) {
    saved.business = structuredClone(file.business ?? {});
    saved.adjustments = structuredClone(file.adjustments ?? { k: {} });
  }
  const sel = file.selection ?? {};
  const map = (id) => planIds.get(id) ?? (isExamplePlan(id) ? id : null);
  if (map(sel.planId)) saved.selection = { planId: map(sel.planId), baseId: map(sel.baseId) };
  return { errors: [], calcVersionDiffers: file.calcVersion !== calcVersion };
}
