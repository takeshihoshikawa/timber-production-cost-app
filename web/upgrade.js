// 前の版（v3・v4・v5）の保存データとファイルを、今の形（v6）に直す。
// v3 は計算の側の upgradeSaved で v4 に、v4 はここで v5 に、v5 は作業方法を施業地に移して v6 にする。

import { calcVersion, crewTypes, exampleSaved, formatName, systemOf } from "../src/model/index.js";
import { emptyTrial, find, initialValues, kinds, listKey, listOf, namesOf, newName, refKey, refsOf, uniqueName } from "./objects.js";
import { crewTypeName, t } from "./text.js";

// v5 は、作業方法を施業地と作業班の組ごとに（methods）、右に出すシナリオを1つか2つ（selection）持っていた。
const pairKey = (districtId, crewId) => `${districtId}|${crewId}`;
export const blankV5 = () => ({
  format: formatName, version: 5, calcVersion, districts: [], crews: [], businesses: [], scenarios: [], methods: {}, selection: { scenarioIds: [] },
});
// 右に出していたシナリオ。無くなっていれば一覧の一番上
function keepShown(saved) {
  const ids = saved.selection.scenarioIds.filter((id) => find(saved, "scenario", id));
  saved.selection.scenarioIds = ids.length ? ids : saved.scenarios.slice(0, 1).map((s) => s.id);
  return saved;
}

export const isObject = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const hasValues = (x) => Object.values(x ?? {}).some((v) => (isObject(v) ? hasValues(v) : v !== null && v !== undefined));

// v4 は、シナリオが作業班の割り当てを持ち、施業地が作業方法を持ち、経営体が1つだった。例はどのブラウザにもあり、保存していなかった。
function v4ToV5(v4) {
  const saved = { ...blankV5(), calcVersion: v4.calcVersion };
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
  return keepShown(saved);
}

// 公開していない途中の版の v5。例を保存せずに id で指し、開いているシナリオと比べる相手を持っていた時期もある。
// 例は同じ中身の自分のものに、1つだけ替えた相手は本物のシナリオにする。
const exampleIds = { district: ["example"], business: ["example"], crew: Object.keys(crewTypes).map((id) => `example-${id}`) };
export function upgradeEarly(saved) {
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

// ---- v5 から v6 ----

const isBlank = (x) => x === null || x === undefined || x === "";

// 作業方法の値のうち、その班の計算に効くもの。空欄も1つの値（null）とする。
// ウインチ1人の日生産性（soloWinch）は引き継がない。経営体の実測値で入れられるため。
function effective(crew, field) {
  const keys = ["direction", ...(field.direction === "mixed" ? ["uphillShare"] : []),
    ...(systemOf(crew) === "cable" ? ["cableDistance", "machineReach", "fellReach"] : ["winchShare"])];
  return Object.fromEntries(keys.map((key) => [key, isBlank(field[key]) ? null : field[key]]));
}

// 組ごとの作業方法を施業地に移す。同じ施業地を使うシナリオで、どちらの班にも効く値がぶつかるときだけ、施業地を写して分ける。
// 空欄を値に数えないと、値を入れていないシナリオまで、入れたシナリオの値で計算してしまう。
// どのシナリオも使っていない組の値は、画面に出ていなかったので移さない。
// 返すのは、今の形の保存データ、分けた施業地の id の組（元と写し）、ウインチ1人の日生産性を落としたか。
export function fromV5(v5) {
  const { methods, selection, ...rest } = keepShown(structuredClone(v5));
  const saved = { ...rest, version: 6, trial: emptyTrial(), compare: [null, null] };
  const split = [];
  let soloDropped = false;
  for (const d of [...saved.districts]) {
    const groups = [];
    for (const s of saved.scenarios.filter((x) => x.districtId === d.id)) {
      const field = methods[pairKey(d.id, s.crewId)] ?? {};
      soloDropped ||= field.soloWinch?.source === "input";
      const values = effective(find(saved, "crew", s.crewId), field);
      let group = groups.find((g) => Object.entries(values).every(([key, v]) => !(key in g.values) || g.values[key] === v));
      if (!group) groups.push(group = { values: {}, scenarios: [] });
      Object.assign(group.values, values);
      group.scenarios.push(s);
    }
    const ids = groups.map(({ values, scenarios }, i) => {
      const id = i ? `${d.id}-${i + 1}` : d.id;
      const target = i ? { ...structuredClone(d), id, name: uniqueName(d.name, namesOf(saved, "district")) } : d;
      target.field = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null));
      if (i) saved.districts.push(target);
      for (const s of scenarios) s.districtId = id;
      return id;
    });
    if (ids.length > 1) split.push(ids);
  }
  const [a = null, b = null] = selection.scenarioIds;
  if (a) saved.trial = refsOf(find(saved, "scenario", a));
  if (b) saved.compare = [a, b];
  return { saved, split, soloDropped };
}

// v4 を今の形にする
export const fromV4 = (v4) => fromV5(v4ToV5(v4));
