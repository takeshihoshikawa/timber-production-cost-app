// 保存データ（v5）の読み書きと、前の版（v3・v4）からの引き継ぎ、ファイルのエクスポートとインポート。
// 保存データには、利用者が作ったシナリオ・施業地・作業班・経営体と、組ごとの作業方法、選んでいる2つだけを持つ。

import { calcVersion, checkSaved, crewTypes, dropsRoad, exampleSaved, formatName, upgradeBusiness, upgradeSaved } from "../src/model/index.js";
import { computeRefs } from "./compute.js";
import { copyName, create, find, initialValues, kinds, listKey, listOf, newName, normalize, pairKey, refKey, refsOf, uniqueName } from "./objects.js";
import { crewTypeName, t } from "./text.js";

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
    selection: { scenarioIds: [] },
  };
}

const isObject = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const hasValues = (x) => Object.values(x ?? {}).some((v) => (isObject(v) ? hasValues(v) : v !== null && v !== undefined));

// v4 は、シナリオが作業班の割り当てを持ち、施業地が作業方法を持ち、経営体が1つだった。例はどのブラウザにもあり、保存していなかった。
export function fromV4(v4) {
  const saved = { ...blankSaved(), calcVersion: v4.calcVersion };
  const example = exampleSaved();
  const values = structuredClone(v4.business ?? {});
  const adjustments = structuredClone({ ...v4.adjustments, k: v4.adjustments?.k ?? {} });
  const plans = v4.plans ?? [];
  const oldDistricts = v4.districts ?? [];
  const isEmpty = !plans.length && !oldDistricts.length && !hasValues(values) && !hasValues(adjustments);
  if (isEmpty) return saved;
  const businessId = "b-1";
  const addDistrict = ({ field, example: isExample, ...d }) => { saved.districts.push(structuredClone(d)); };
  oldDistricts.forEach(addDistrict);
  // 計算と編集に使う中身が全部テンプレートのままの班は、同じテンプレートのままのシナリオと一緒に使う
  const body = ({ workers, rows, lastMachines }) => JSON.stringify([workers ?? [], rows.map((r) => [r.id, r.workers, r.machines]), lastMachines ?? null]);
  const addCrew = (plan) => {
    const template = example.plans.find((x) => x.crewTypeId === plan.crewTypeId);
    const id = template && body(template) === body(plan) ? `c-${plan.crewTypeId}` : `c-${plan.id}`;
    if (find(saved, "crew", id)) return id;
    const names = saved.crews.map((c) => c.name);
    const name = crewTypeName(plan.crewTypeId) || newName("crew", names);
    const { workers, rows, lastMachines } = structuredClone(plan);
    saved.crews.push({ id, name: names.includes(name) ? uniqueName(name, names) : name, workers, rows, ...(lastMachines ? { lastMachines } : {}) });
    return id;
  };
  const add = (plan) => {
    const { id, name, memo } = plan;
    // 例の施業地を使っていたら、同じ値の自分の施業地にする
    const usesExample = !oldDistricts.some((d) => d.id === plan.districtId);
    const districtId = usesExample ? "d-example" : plan.districtId;
    if (usesExample && !find(saved, "district", districtId)) addDistrict({ ...example.districts[0], id: districtId });
    const crewId = addCrew(plan);
    saved.scenarios.push({ id, name, districtId, crewId, businessId, ...(memo ? { memo } : {}) });
    const field = oldDistricts.find((d) => d.id === districtId)?.field;
    if (Object.keys(field ?? {}).length) saved.methods[pairKey(districtId, crewId)] = structuredClone(field);
  };
  plans.forEach(add);
  // 前の版で例のシナリオを選んでいたら、同じ計算になるシナリオを足す
  const opened = (id) => {
    if (saved.scenarios.some((s) => s.id === id)) return id;
    const template = example.plans.find((x) => x.id === id);
    if (!template) return null;
    add({ ...template, id: `s-${id}`, name: newName("scenario", saved.scenarios.map((s) => s.name)) });
    return `s-${id}`;
  };
  const selected = [...new Set([v4.selection?.planId, v4.selection?.baseId].map((id) => id && opened(id)).filter(Boolean))];
  saved.selection = { scenarioIds: selected };
  if (saved.scenarios.length || hasValues(values) || hasValues(adjustments)) saved.businesses.push({ id: businessId, name: newName("business", []), values, adjustments });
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

// 公開していない途中の版の v5。例を保存せずに id で指し、開いているシナリオと比べる相手を持っていた時期もある。
// 例は同じ中身の自分のものに、1つだけ替えた相手は本物のシナリオにする。
const exampleIds = { district: ["example"], business: ["example"], crew: Object.keys(crewTypes).map((id) => `example-${id}`) };
function upgradeEarly(saved) {
  const { scenarioId, partner } = saved.selection ?? {};
  const own = (kind, id) => {
    if (!exampleIds[kind].includes(id)) return id;
    const made = `own-${id}`;
    if (find(saved, kind, made)) return made;
    const template = kind === "crew" ? id.replace("example-", "") : null;
    const names = listOf(saved, kind).map((x) => x.name);
    const name = template ? crewTypeName(template) : newName(kind, names);
    saved[listKey[kind]].push({ id: made, name: names.includes(name) ? uniqueName(name, names) : name, ...initialValues(kind, template) });
    return made;
  };
  const add = (id, refs) => {
    saved.scenarios.push({ ...refs, id, name: newName("scenario", listOf(saved, "scenario").map((s) => s.name)) });
    return id;
  };
  const exampleRefs = { districtId: "example", crewId: "example-mechanical", businessId: "example" };
  const isEmpty = ["scenario", ...kinds].every((kind) => !listOf(saved, kind).length) && !partner;
  const scenario = (id) => (id !== "example" ? id : isEmpty ? null : find(saved, "scenario", "own-example") ? "own-example" : add("own-example", exampleRefs));
  if (typeof scenarioId === "string") {
    const ids = [scenario(scenarioId)];
    const base = find(saved, "scenario", ids[0]);
    if (partner?.kind === "scenario") ids.push(scenario(partner.id));
    else if (partner && base && refKey[partner.kind]) ids.push(add(`s-${partner.id}`, { ...structuredClone(base), [refKey[partner.kind]]: partner.id }));
    saved.selection = { scenarioIds: ids.filter(Boolean) };
  } else if (Array.isArray(saved.selection?.scenarioIds)) saved.selection.scenarioIds = saved.selection.scenarioIds.map(scenario).filter(Boolean);
  for (const s of saved.scenarios) for (const kind of kinds) s[refKey[kind]] = own(kind, s[refKey[kind]]);
  // 例を含む組の作業方法も移す。どのシナリオも使っていない例の組は、見えないので残さない
  for (const [key, field] of Object.entries(saved.methods)) {
    const ids = key.split("|");
    const isOld = ["district", "crew"].map((kind, i) => exampleIds[kind].includes(ids[i]));
    if (!isOld.some(Boolean)) continue;
    delete saved.methods[key];
    const [d, c] = ids.map((id, i) => (isOld[i] ? `own-${id}` : id));
    if (find(saved, "district", d) && find(saved, "crew", c)) saved.methods[pairKey(d, c)] = field;
  }
  for (const crew of saved.crews) delete crew.crewTypeId;
}

// 作業道の開設延長を ha あたりに直せず、値を落としたか（知らせるため）
const roadDropped = (original) => [original?.business, ...(original?.businesses ?? []).map((b) => b?.values)].some(dropsRoad);

// 保存データ・ファイルを v5 にする。読めないときは誤りを返す。
function toV5(original) {
  if (original?.format !== formatName) return { errors: [{ id: "notSavedData", values: {} }] };
  if (original.version === version) {
    const saved = { ...blankSaved(), ...structuredClone(original) };
    upgradeEarly(saved);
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
  if (!lists.every((k) => Array.isArray(saved[k]) && saved[k].every((x) => isObject(x) && typeof x.id === "string" && typeof x.name === "string" && !x.id.includes("|"))
    && new Set(saved[k].map((x) => x.id)).size === saved[k].length)) return false;
  return saved.crews.every((c) => hasRows(c) && (c.workers === undefined || Array.isArray(c.workers)))
    && saved.businesses.every((b) => isObject(b.values) && isObject(b.adjustments))
    && saved.scenarios.every((s) => find(saved, "district", s.districtId) && find(saved, "crew", s.crewId) && find(saved, "business", s.businessId))
    && isObject(saved.methods) && Object.entries(saved.methods).every(([key, field]) => {
      const [d, c, ...rest] = key.split("|");
      return isObject(field) && !rest.length && find(saved, "district", d) && find(saved, "crew", c);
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
  const { saved: file, errors } = toV5(original);
  if (errors.length) return { errors, calcVersionDiffers: false };
  if (!isIntact(file)) throw new Error("broken file");
  for (const s of file.scenarios) computeRefs(file, s); // 計算で例外になる中身なら、ここで止める
  const noBusiness = !hasBusiness(original);
  // 経営体の入っていないファイルは、表示中のシナリオの経営体、無ければ最後に作ったもの、それも無ければ新しく作ったもので計算する
  const before = saved.businesses.length;
  const currentBusiness = !noBusiness || !file.scenarios.length ? null
    : refsOf(saved)?.businessId ?? saved.businesses.at(-1)?.id ?? create(saved, "business");
  const madeBusinesses = saved.businesses.length - before;
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const ids = {};
  const mapped = (kind, id) => ids[kind]?.[id];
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
  return { errors: [], roadDropped: !noBusiness && roadDropped(original), calcVersionDiffers: original.calcVersion !== calcVersion, usedBusiness: currentBusiness && !madeBusinesses ? find(saved, "business", currentBusiness).name : null,
    counts: { scenario: file.scenarios.length, district: file.districts.length, crew: file.crews.length, business: noBusiness ? madeBusinesses : file.businesses.length } };
}
