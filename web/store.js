// 保存データ（v6）の読み書きと、ファイルのエクスポートとインポート。前の版の形を直すのは upgrade.js。
// 保存データには、利用者が作ったシナリオ・施業地・作業班・経営体と、試算（trial）、比較に載せた2つ（compare）だけを持つ。

import { calcVersion, checkSaved, dropsRoad, exampleSaved, formatName, upgradeBusiness, upgradeSaved } from "../src/model/index.js";
import { computeRefs } from "./compute.js";
import { copyName, create, emptySlots, emptyTrial, find, kinds, listKey, listOf, refKey, refsOf } from "./objects.js";
import { blankV5, fromV4, fromV5, isObject, upgradeEarly } from "./upgrade.js";

const version = 6;
const KEY = "timber-production-cost:v6";
// 前の版の保存先（新しい順）。読むだけで、書き換えも削除もしない。
const oldKeys = ["v5", "v4", "v3"].map((v) => `timber-production-cost:${v}`);

export function blankSaved() {
  return { format: formatName, version, calcVersion, districts: [], crews: [], businesses: [], scenarios: [], trial: emptyTrial(), compare: [null, null] };
}

// 作業道の開設延長を ha あたりに直せず、値を落としたか（知らせるため）
const roadDropped = (original) => [original?.business, ...(original?.businesses ?? []).map((b) => b?.values)].some(dropsRoad);

// 保存データ・ファイルを今の形にする。読めないときは誤りを返し、壊れていれば例外にする。
function upgrade(original) {
  if (original?.format !== formatName) return { errors: [{ id: "notSavedData", values: {} }] };
  if (original.version === version) {
    const saved = { ...blankSaved(), ...structuredClone(original) };
    if (!isIntact(saved)) throw new Error("broken file");
    return { saved, errors: [], split: [], soloDropped: false };
  }
  if (original.version === 5) {
    const v5 = { ...blankV5(), ...structuredClone(original) };
    upgradeEarly(v5);
    if (Array.isArray(v5.businesses)) v5.businesses = v5.businesses.map((b) => (isObject(b?.values) ? { ...b, values: upgradeBusiness(b.values) } : b));
    if (!isIntactV5(v5)) throw new Error("broken file");
    return { ...fromV5(v5), errors: [] };
  }
  const v4 = upgradeSaved(original);
  const base = exampleSaved();
  const errors = checkSaved({ ...v4, districts: [...base.districts, ...(v4.districts ?? [])], plans: [...(v4.plans ?? []), ...base.plans] });
  if (errors.length) return { errors };
  if (!isIntactV4(v4)) throw new Error("broken file");
  return { ...fromV4(v4), errors: [] };
}

// ファイルの中身を画面に出しても安全か。利用者が自由に書く欄（画面でエスケープする）のほかに、HTML になる文字があれば読まない。
const freeText = ["name", "label", "otherName", "memo", "evidence"];
const isPlain = (value, key = "") => {
  if (typeof value === "string") return freeText.includes(key) || !/[&<>"']/.test(value);
  if (Array.isArray(value)) return value.every((x) => isPlain(x));
  if (value && typeof value === "object") return Object.entries(value).every(([k, x]) => isPlain(k) && isPlain(x, k));
  return true;
};
const hasRows = (p) => isObject(p) && Array.isArray(p.rows)
  && p.rows.every((r) => isObject(r) && Array.isArray(r.workers) && Array.isArray(r.machines));
const isIntactV4 = (file) => Array.isArray(file.districts) && file.districts.every(isObject)
  && Array.isArray(file.plans) && file.plans.every(hasRows) && isPlain(file);

// 参照先のない id や重なった id があると、計算が止まるか、別のものの値を使ってしまう。
function hasIntactLists(saved) {
  return Object.values(listKey).every((k) => Array.isArray(saved[k]) && saved[k].every((x) => isObject(x) && typeof x.id === "string" && typeof x.name === "string" && !x.id.includes("|"))
    && new Set(saved[k].map((x) => x.id)).size === saved[k].length)
    && saved.crews.every((c) => hasRows(c) && (c.workers === undefined || Array.isArray(c.workers)))
    && saved.businesses.every((b) => isObject(b.values) && isObject(b.adjustments))
    && saved.scenarios.every((s) => kinds.every((kind) => find(saved, kind, s[refKey[kind]])))
    && isPlain(saved);
}
const isIntact = (saved) => hasIntactLists(saved)
  && saved.districts.every((d) => d.field === undefined || isObject(d.field))
  && isObject(saved.trial) && kinds.every((kind) => saved.trial[refKey[kind]] === null || find(saved, kind, saved.trial[refKey[kind]]))
  && Array.isArray(saved.compare) && saved.compare.length === 2 && saved.compare.every((id) => id === null || find(saved, "scenario", id));
const isIntactV5 = (saved) => hasIntactLists(saved)
  && isObject(saved.methods) && Object.entries(saved.methods).every(([key, field]) => {
    const [d, c, ...rest] = key.split("|");
    return isObject(field) && !rest.length && find(saved, "district", d) && find(saved, "crew", c);
  })
  && Array.isArray(saved.selection?.scenarioIds) && saved.selection.scenarioIds.length <= 2;

// 分けた施業地の名前の組（知らせるため）
const splitNames = (saved, split, idOf = (id) => id) => split.map((ids) => ids.map((id) => find(saved, "district", idOf(id)).name));

// 読み込んだ保存データと、引き継いだときに知らせること。
// fromV3：計算が変わった版からか。split：作業方法の違いで分けた施業地の名前の組。soloDropped：ウインチ1人の日生産性を、roadDropped：作業道の開設延長を落としたか。
export function load(storage = globalThis.localStorage) {
  const nothing = { saved: blankSaved(), upgraded: false, fromV3: false, split: [], soloDropped: false, roadDropped: false };
  for (const key of [KEY, ...oldKeys]) {
    try {
      const text = storage?.getItem(key);
      if (!text) continue;
      const original = JSON.parse(text);
      const { saved, errors, split, soloDropped } = upgrade(original);
      if (errors.length) return nothing;
      return { saved, upgraded: key !== KEY, fromV3: key === oldKeys.at(-1), split: splitNames(saved, split), soloDropped, roadDropped: key !== KEY && roadDropped(original) };
    } catch {
      return nothing;
    }
  }
  return nothing;
}

export function save(saved, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

// 省くと全部。target（{ kind, id }）を渡すとその1件だけで、シナリオなら使っている施業地・作業班・経営体も入れ、試算もその3つにする。
export function exportFile(saved, target = null) {
  if (!target) return { ...structuredClone(saved), calcVersion, includesBusiness: true };
  const { kind, id } = target;
  const file = { ...blankSaved(), includesBusiness: true };
  const x = structuredClone(find(saved, kind, id));
  file[listKey[kind]].push(x);
  if (kind !== "scenario") return file;
  for (const k of includedIn(saved, target)) file[listKey[k.kind]].push(structuredClone(k.item));
  file.trial = refsOf(x);
  return file;
}

// シナリオと一緒にファイルに入るもの
export const includedIn = (saved, { kind, id }) => (kind !== "scenario" ? [] : kinds
  .map((k) => ({ kind: k, item: find(saved, k, find(saved, "scenario", id)[refKey[k]]) })));

// ファイルに経営体の設定が入っているか。印の無い前の版のファイルは、中身があるかで判断する。
const hasBusiness = (file) => file.includesBusiness
  ?? [file.businesses, file.business, file.adjustments?.k, file.adjustments?.measured].some((x) => Object.keys(x ?? {}).length > 0);

// 壊れたファイルは途中で例外になることがある。写しにインポートし、終わりまで済んだときだけ今の保存データに移す。
export function importFile(saved, original) {
  const draft = structuredClone(saved);
  try {
    const result = addFile(draft, original);
    if (!result.errors.length) Object.assign(saved, draft);
    return result;
  } catch {
    return { errors: [{ id: "brokenFile", values: {} }], calcVersionDiffers: false };
  }
}

// ファイルの中身は、今のものを変えずに足す。ファイルの id は今の id と重なりうるので付け替える。
function addFile(saved, original) {
  const { saved: file, errors, split, soloDropped } = upgrade(original);
  if (errors.length) return { errors, calcVersionDiffers: false };
  for (const s of file.scenarios) computeRefs(file, s); // 計算で例外になる中身なら、ここで止める
  const noBusiness = !hasBusiness(original);
  // 試算や比較に何も無いときだけ、ファイルのものを使う。別の PC へ移したときに、すぐ結果が出るようにするため
  const takesTrial = emptySlots(saved).length === kinds.length;
  const takesCompare = saved.compare.every((id) => id === null);
  // 経営体の入っていないファイルは、試算の経営体、無ければ最後に作ったもの、それも無ければ新しく作ったもので計算する
  const before = saved.businesses.length;
  const currentBusiness = !noBusiness || !file.scenarios.length ? null
    : saved.trial.businessId ?? saved.businesses.at(-1)?.id ?? create(saved, "business");
  const madeBusinesses = saved.businesses.length - before;
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const ids = {};
  const mapped = (kind, id) => (kind === "business" && noBusiness ? id && currentBusiness : ids[kind]?.[id] ?? null);
  const add = (kind, items, changes = () => ({})) => {
    ids[kind] = {};
    items.forEach((x, i) => {
      const names = listOf(saved, kind).map((y) => y.name);
      const copy = { ...structuredClone(x), id: `${kind[0]}-${stamp}${i}`, ...changes(x) };
      if (names.includes(copy.name)) copy.name = copyName(saved, kind, copy);
      ids[kind][x.id] = copy.id;
      saved[listKey[kind]].push(copy);
    });
  };
  const mappedRefs = (refs) => Object.fromEntries(kinds.map((kind) => [refKey[kind], mapped(kind, refs[refKey[kind]])]));
  add("district", file.districts);
  add("crew", file.crews);
  add("business", noBusiness ? [] : file.businesses);
  add("scenario", file.scenarios, mappedRefs);
  if (takesTrial) saved.trial = mappedRefs(file.trial);
  if (takesCompare) saved.compare = file.compare.map((id) => mapped("scenario", id));
  return { errors: [], roadDropped: !noBusiness && roadDropped(original), soloDropped, split: splitNames(saved, split, (id) => mapped("district", id)),
    calcVersionDiffers: original.calcVersion !== calcVersion, usedBusiness: currentBusiness && !madeBusinesses ? find(saved, "business", currentBusiness).name : null,
    counts: { scenario: file.scenarios.length, district: file.districts.length, crew: file.crews.length, business: noBusiness ? madeBusinesses : file.businesses.length } };
}
