// 保存データ（v5）の読み書きと、前の版（v3・v4）からの引き継ぎ、ファイルのエクスポートとインポート。
// 保存データには、利用者が作ったシナリオ・施業地・作業班・経営体と、組ごとの作業方法、選んでいる2つだけを持つ。

import { calcVersion, checkSaved, crewTypes, dropsRoad, exampleSaved, formatName, upgradeBusiness, upgradeSaved } from "../src/model/index.js";
import { computeRefs } from "./compute.js";
import { copyName, find, isExample, kinds, listKey, listOf, newName, normalize, pairKey, refKey, refsOf, uniqueName } from "./objects.js";
import { t } from "./text.js";

const version = 5;
const KEY = "timber-production-cost:v5";
// 前の版の保存先。読むだけで、書き換えも削除もしない。
const V4_KEY = "timber-production-cost:v4";
const V3_KEY = "timber-production-cost:v3";

// v3 の保存データを引き継いで開くとき true（計算が変わったことを知らせる）。v4 からは計算が変わらないので知らせない。
export function loadsOld(storage = globalThis.localStorage) {
  try { return !storage?.getItem(KEY) && !storage?.getItem(V4_KEY) && Boolean(storage?.getItem(V3_KEY)); } catch { return false; }
}

export function blankSaved() {
  return {
    format: formatName, version, calcVersion, districts: [], crews: [], businesses: [], scenarios: [], methods: {},
    selection: { scenarioIds: ["example"] },
  };
}

const isObject = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const hasValues = (x) => Object.values(x ?? {}).some((v) => (isObject(v) ? hasValues(v) : v !== null && v !== undefined));

// v4 は、シナリオが作業班の割り当てを持ち、施業地が作業方法を持ち、経営体が1つだった。
export function fromV4(v4) {
  const saved = { ...blankSaved(), calcVersion: v4.calcVersion };
  const values = v4.business ?? {};
  const adjustments = { ...v4.adjustments, k: v4.adjustments?.k ?? {} };
  let businessId = "example";
  if (hasValues(values) || hasValues(adjustments)) {
    businessId = "b-1";
    saved.businesses.push({ id: businessId, name: newName("business", []), values: structuredClone(values), adjustments: structuredClone(adjustments) });
  }
  const oldDistricts = v4.districts ?? [];
  saved.districts = oldDistricts.map(({ field, example, ...d }) => structuredClone(d));
  const templates = exampleSaved().plans;
  // 計算と編集に使う中身が全部テンプレートのままのときだけ、例の作業班とみなす
  const body = ({ workers, rows, lastMachines }) => JSON.stringify([workers ?? [], rows.map((r) => [r.id, r.workers, r.machines]), lastMachines ?? null]);
  const add = (plan) => {
    const template = templates.find((x) => x.crewTypeId === plan.crewTypeId);
    let crewId = template?.id;
    if (!template || body(template) !== body(plan)) {
      crewId = `c-${plan.id}`;
      const { crewTypeId, workers, rows, lastMachines } = structuredClone(plan);
      const source = find(saved, "crew", template?.id ?? templates[0].id);
      saved.crews.push({ id: crewId, name: copyName(saved, "crew", source), crewTypeId, workers, rows, ...(lastMachines ? { lastMachines } : {}) });
    }
    const { id, name, districtId, memo } = plan;
    saved.scenarios.push({ id, name, districtId, crewId, businessId, ...(memo ? { memo } : {}) });
    const field = oldDistricts.find((d) => d.id === districtId)?.field;
    if (Object.keys(field ?? {}).length) saved.methods[pairKey(districtId, crewId)] = structuredClone(field);
  };
  (v4.plans ?? []).forEach(add);
  // 前の版で例を選んでいて、今の例と同じ計算にならないときは、同じ計算になるシナリオを足す
  const opened = (id) => {
    if (saved.scenarios.some((s) => s.id === id)) return id;
    const template = templates.find((x) => x.id === id);
    if (!template) return null;
    if (businessId === "example" && template.crewTypeId === "mechanical") return "example";
    add({ ...template, id: `s-${id}`, name: newName("scenario", listOf(saved, "scenario").map((s) => s.name)) });
    return `s-${id}`;
  };
  const a = opened(v4.selection?.planId) ?? "example";
  const b = v4.selection?.baseId ? opened(v4.selection.baseId) : null;
  saved.selection = { scenarioIds: [...new Set([a, b].filter(Boolean))] };
  // 前の版では施業地の名前を画面に出さず、「例の施業地（2）」のように自動で付けていた。1つのシナリオだけが使うものは、その名前で付け直す。
  // 2つ以上が使うものに片方の名前を付けると、もう片方では別の施業地に見えるので「名称未設定」にする
  // さらに前の版（v3）では「例の団地（2）」だった
  const automaticNames = ["example.district", "example.districtBefore"].map((key) => t("copy.name", { name: t(key) }).split("{n}"));
  for (const d of saved.districts) {
    const automatic = !d.name || automaticNames.some(([head, tail]) => d.name.startsWith(head) && d.name.endsWith(tail));
    if (!automatic) continue;
    const users = saved.scenarios.filter((s) => s.districtId === d.id);
    const taken = saved.districts.filter((x) => x !== d).map((x) => x.name);
    const name = users.length === 1 ? t("district.ofScenario", { name: users[0].name }) : newName("district", taken);
    d.name = taken.includes(name) ? uniqueName(name, taken) : name;
  }
  return normalize(saved);
}

// 公開していない途中の版は、開いているシナリオと比べる相手を持っていた。1つだけ替えた相手は、本物のシナリオにする。
function upgradeSelection(saved) {
  const { scenarioId, partner } = saved.selection ?? {};
  if (typeof scenarioId !== "string") return;
  const ids = [scenarioId];
  const base = find(saved, "scenario", scenarioId);
  if (partner?.kind === "scenario") ids.push(partner.id);
  else if (partner && base && refKey[partner.kind]) {
    const id = `s-${partner.id}`;
    saved.scenarios.push({ ...structuredClone(base), id, name: newName("scenario", listOf(saved, "scenario").map((s) => s.name)), [refKey[partner.kind]]: partner.id });
    ids.push(id);
  }
  saved.selection = { scenarioIds: ids };
}

// 作業道の開設延長を ha あたりに直せず、値を落としたか（知らせるため）
const roadDropped = (original) => [original?.business, ...(original?.businesses ?? []).map((b) => b?.values)].some(dropsRoad);

// 保存データ・ファイルを v5 にする。読めないときは誤りを返す。
function toV5(original) {
  if (original?.format !== formatName) return { errors: [{ id: "notSavedData", values: {} }] };
  if (original.version === version) {
    const saved = { ...blankSaved(), ...structuredClone(original) };
    upgradeSelection(saved);
    if (Array.isArray(saved.businesses)) saved.businesses = saved.businesses.map((b) => (isObject(b?.values) ? { ...b, values: upgradeBusiness(b.values) } : b));
    return { saved, errors: [] };
  }
  const v4 = upgradeSaved(original);
  const base = exampleSaved();
  const errors = checkSaved({ ...v4, districts: [...base.districts, ...(v4.districts ?? [])], plans: [...(v4.plans ?? []), ...base.plans] });
  if (errors.length) return { errors };
  if (!isIntactV4(v4)) throw new Error("broken file");
  return { saved: fromV4(v4), errors: [] };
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
function isIntact(saved) {
  const lists = ["districts", "crews", "businesses", "scenarios"];
  if (!lists.every((k) => Array.isArray(saved[k]) && saved[k].every((x) => isObject(x) && typeof x.id === "string" && typeof x.name === "string" && !isExample(x.id) && !x.id.includes("|"))
    && new Set(saved[k].map((x) => x.id)).size === saved[k].length)) return false;
  return saved.crews.every((c) => hasRows(c) && Object.hasOwn(crewTypes, c.crewTypeId) && (c.workers === undefined || Array.isArray(c.workers)))
    && saved.businesses.every((b) => isObject(b.values) && isObject(b.adjustments))
    && saved.scenarios.every((s) => find(saved, "district", s.districtId) && find(saved, "crew", s.crewId) && find(saved, "business", s.businessId))
    && isObject(saved.methods) && Object.entries(saved.methods).every(([key, field]) => {
      const [d, c, ...rest] = key.split("|");
      return isObject(field) && !rest.length && find(saved, "district", d) && find(saved, "crew", c) && !(isExample(d) && isExample(c));
    })
    && Array.isArray(saved.selection?.scenarioIds) && saved.selection.scenarioIds.length <= 2 && isPlain(saved);
}

// 引き継ぐときに、作業道の開設延長を落とすか
export function loadsRoadDropped(storage = globalThis.localStorage) {
  try { return roadDropped(JSON.parse([KEY, V4_KEY, V3_KEY].map((key) => storage?.getItem(key)).find(Boolean) ?? "null")); } catch { return false; }
}

export function load(storage = globalThis.localStorage) {
  for (const key of [KEY, V4_KEY, V3_KEY]) {
    try {
      const text = storage?.getItem(key);
      if (!text) continue;
      const { saved, errors } = toV5(JSON.parse(text));
      return errors.length || !isIntact(saved) ? blankSaved() : normalize(saved);
    } catch {
      return blankSaved();
    }
  }
  return blankSaved();
}

export function save(saved, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

// 省くと全部。target（{ kind, id }）を渡すとその1件だけで、シナリオなら使っている施業地・作業班・経営体・作業方法も入れる。
// 例はどのブラウザにもあるので、入れずに id で指す。
export function exportFile(saved, target = null) {
  if (!target) return { ...structuredClone(saved), calcVersion, includesBusiness: true };
  const { kind, id } = target;
  const file = { ...blankSaved(), includesBusiness: true };
  const x = structuredClone(find(saved, kind, id));
  file[listKey[kind]].push(x);
  if (kind !== "scenario") return file;
  file.selection.scenarioIds = [id];
  for (const k of includedIn(saved, target)) file[listKey[k.kind]].push(structuredClone(k.item));
  const key = pairKey(x.districtId, x.crewId);
  if (saved.methods[key]) file.methods[key] = structuredClone(saved.methods[key]);
  return file;
}

// シナリオと一緒にファイルに入るもの
export const includedIn = (saved, { kind, id }) => (kind !== "scenario" ? [] : kinds
  .map((k) => ({ kind: k, item: find(saved, k, find(saved, "scenario", id)[refKey[k]]) })).filter(({ item }) => !isExample(item.id)));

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
  const { saved: file, errors } = toV5(original);
  if (errors.length) return { errors, calcVersionDiffers: false };
  if (!isIntact(file)) throw new Error("broken file");
  for (const s of file.scenarios) computeRefs(file, s); // 計算で例外になる中身なら、ここで止める
  const noBusiness = !hasBusiness(original);
  const currentBusiness = refsOf(saved).businessId;
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const ids = {};
  const mapped = (kind, id) => (isExample(id) ? id : ids[kind]?.[id]);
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
  add("district", file.districts);
  add("crew", file.crews);
  add("business", noBusiness ? [] : file.businesses);
  add("scenario", file.scenarios, (s) => ({ districtId: mapped("district", s.districtId), crewId: mapped("crew", s.crewId),
    businessId: noBusiness ? currentBusiness : mapped("business", s.businessId) }));
  for (const [key, field] of Object.entries(file.methods)) {
    const [d, c] = key.split("|");
    saved.methods[pairKey(mapped("district", d), mapped("crew", c))] = structuredClone(field);
  }
  // シナリオの無いファイル（施業地だけなど）は一覧に加えるだけで、表示中のシナリオを変えない
  if (file.scenarios.length) saved.selection = { scenarioIds: file.selection.scenarioIds.map((id) => mapped("scenario", id)).filter(Boolean) };
  normalize(saved);
  return { errors: [], roadDropped: !noBusiness && roadDropped(original), calcVersionDiffers: original.calcVersion !== calcVersion, noBusiness: noBusiness && file.scenarios.length > 0,
    counts: { scenario: file.scenarios.length, district: file.districts.length, crew: file.crews.length, business: noBusiness ? 0 : file.businesses.length } };
}
