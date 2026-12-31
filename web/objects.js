// シナリオ・施業地・作業班・経営体の操作。保存データ（saved）を書き換えるだけで、画面にも保存先にも触れない。
// 操作したものだけを変える。例は書き換えず、写しに移ってから変える。

import { exampleSaved } from "../src/model/index.js";
import { crewTypeName, t } from "./text.js";

export const kinds = ["district", "crew", "business"];
export const listKey = { scenario: "scenarios", district: "districts", crew: "crews", business: "businesses" };
export const refKey = { district: "districtId", crew: "crewId", business: "businessId" };
export const isExample = (id) => id === "example" || Boolean(id?.startsWith("example-"));
export const pairKey = (districtId, crewId) => `${districtId}|${crewId}`;

// 例は保存せず、いつも標準値から作る。名前は文言の表から付ける（計算は名前を持たない）。
export function examples() {
  const base = exampleSaved();
  return {
    districts: base.districts.map((d) => ({ ...d, name: t("example.district") })),
    crews: base.plans.map(({ id, crewTypeId, workers, rows }) => ({ id, name: crewTypeName(crewTypeId), crewTypeId, workers, rows })),
    businesses: [{ id: "example", name: t("example.business"), values: {}, adjustments: { k: {} } }],
    scenarios: [{ id: "example", name: t("example.scenario"), districtId: "example", crewId: "example-mechanical", businessId: "example" }],
  };
}

export const listOf = (saved, kind) => [...saved[listKey[kind]], ...examples()[listKey[kind]]];
export const find = (saved, kind, id) => listOf(saved, kind).find((x) => x.id === id) ?? null;
export const openScenario = (saved) => find(saved, "scenario", saved.selection.scenarioId);

// A（開いているシナリオ）と B（比べる相手）の、施業地・作業班・経営体の組み合わせ。
export function refsOf(saved, side = "a") {
  const a = openScenario(saved);
  if (side === "a") return a;
  const p = saved.selection.partner;
  if (!p) return null;
  if (p.kind === "scenario") return find(saved, "scenario", p.id);
  const other = find(saved, p.kind, p.id);
  return other && { ...a, id: `${p.kind}:${p.id}`, name: t("partner.replaced", { name: other.name }), [refKey[p.kind]]: p.id };
}

// 相手がなくなったか、開いているものと同じになったら「なし」にする。どの操作の後にも通す。
export function normalize(saved) {
  const sel = saved.selection;
  if (!openScenario(saved)) sel.scenarioId = "example";
  const p = sel.partner;
  if (p && (!find(saved, p.kind, p.id) || (p.kind === "scenario" ? sel.scenarioId : openScenario(saved)[refKey[p.kind]]) === p.id)) sel.partner = null;
  return saved;
}

const newId = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function uniqueName(name, taken) {
  const [before, after] = t("copy.name").split("{n}").map((part) => part.replace("{name}", "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const root = name.replace(new RegExp(`${before}\\d+${after}$`), "");
  for (let i = 2; ; i += 1) {
    const candidate = t("copy.name", { name: root, n: i });
    if (!taken.includes(candidate)) return candidate;
  }
}

// 新しく作ったものの名前。シナリオは試算で決まった名前がないので通し番号にし、ほかは名前を付けるよう促す。
export function newName(kind, taken) {
  if (kind !== "scenario") {
    const name = t("unnamed", { kind: t(`object.${kind}`) });
    return taken.includes(name) ? uniqueName(name, taken) : name;
  }
  for (let n = 1; ; n += 1) {
    const candidate = t("plan.numbered", { n });
    if (!taken.includes(candidate)) return candidate;
  }
}
const isNumbered = (name) => new RegExp(`^${t("plan.numbered", { n: "\\d+" })}$`).test(name);
export function copyName(saved, kind, source) {
  const taken = listOf(saved, kind).map((x) => x.name);
  // シナリオは写すたびに中身が変わっていくので、元の名前でなく通し番号にする
  if (kind !== "crew" && (isExample(source.id) || (kind === "scenario" && isNumbered(source.name)))) return newName(kind, taken);
  return uniqueName(source.name, taken);
}

// 施業地か作業班を写したら、元を含む組の作業方法も写す。写さないと、変えていない作業方法が標準値に戻って結果が動く。
function copyMethods(saved, kind, from, to) {
  if (kind !== "district" && kind !== "crew") return;
  for (const [key, value] of Object.entries(saved.methods)) {
    const [d, c] = key.split("|");
    if ((kind === "district" ? d : c) !== from) continue;
    saved.methods[kind === "district" ? pairKey(to, c) : pairKey(d, to)] = structuredClone(value);
  }
}

function copyObject(saved, kind, id) {
  const source = find(saved, kind, id);
  const copy = { ...structuredClone(source), id: newId(kind[0]), name: copyName(saved, kind, source) };
  delete copy.example;
  saved[listKey[kind]].push(copy);
  copyMethods(saved, kind, id, copy.id);
  return copy;
}

// 例のシナリオを変えようとしたら、写した自分のシナリオに移る。
function ownScenario(saved, side = "a") {
  const sel = saved.selection;
  const id = side === "a" ? sel.scenarioId : sel.partner.id;
  if (!isExample(id)) return saved.scenarios.find((s) => s.id === id);
  const copy = copyObject(saved, "scenario", id);
  if (side === "a") sel.scenarioId = copy.id;
  else sel.partner = { kind: "scenario", id: copy.id };
  return copy;
}

const pairOf = (s) => pairKey(s.districtId, s.crewId);

// 開いているシナリオの施業地・作業班・経営体・作業方法を書き換える。change には書き換えてよい記録を渡す。
// 返すのは、書き換えたものの種類と、一緒に変わったほかのシナリオの id。
export function edit(saved, target, change) {
  const fromExample = isExample(saved.selection.scenarioId);
  const scenario = ownScenario(saved);
  const others = saved.scenarios.filter((s) => s !== scenario);
  const kind = target === "method" ? "crew" : target;
  const key = refKey[kind];
  const samePair = others.filter((s) => pairOf(s) === pairOf(scenario));
  const users = target === "method" ? samePair : others.filter((s) => s[key] === scenario[key]);
  // 例の組に作業方法を書くと例の結果が変わるので、作業班を写す。片方が自分のものなら、例のシナリオとは別の組になる。
  const mustCopy = isExample(scenario[key]) && (target !== "method" || isExample(scenario.districtId));
  const affected = mustCopy && fromExample ? [] : users;
  if (mustCopy) {
    const copy = copyObject(saved, kind, scenario[key]);
    for (const s of [scenario, ...affected]) s[key] = copy.id;
  }
  if (target === "method") {
    const field = structuredClone(saved.methods[pairOf(scenario)] ?? {});
    change(field);
    setMethod(saved, pairOf(scenario), field);
  } else change(find(saved, kind, scenario[key]));
  normalize(saved);
  return { kind, id: scenario[key], others: affected.map((s) => s.id) };
}

function setMethod(saved, key, field) {
  if (Object.keys(field).length) saved.methods[key] = field;
  else delete saved.methods[key];
}

// 名前の変更は結果を変えないので、例を使うほかのシナリオは写しに移さない。
export function rename(saved, kind, name) {
  const scenario = ownScenario(saved);
  if (kind === "scenario") scenario.name = name;
  else {
    if (isExample(scenario[refKey[kind]])) scenario[refKey[kind]] = copyObject(saved, kind, scenario[refKey[kind]]).id;
    find(saved, kind, scenario[refKey[kind]]).name = name;
  }
  return normalize(saved);
}

// 「このシナリオだけにする」：変える前（base）に戻し、side のシナリオだけが、変えた後の値を持つ写しを使う。
export function split(saved, { kind, side = "a", base }) {
  const now = structuredClone(saved);
  const refs = refsOf(now, side);
  const id = refs[refKey[kind]];
  const out = structuredClone(base);
  const source = find(now, kind, id);
  const isNew = !find(out, kind, id); // 例から写しに移ったものは、ほかのシナリオが例に戻るので、写しをそのまま使う
  const copy = { ...structuredClone(source), id: isNew ? id : newId(kind[0]), name: isNew ? source.name : copyName(out, kind, source) };
  out[listKey[kind]].push(copy);
  out.selection = structuredClone(now.selection);
  for (const [key, value] of Object.entries(now.methods)) {
    const [d, c] = key.split("|");
    if (kind === "district" && d === id) out.methods[pairKey(copy.id, c)] = value;
    if (kind === "crew" && c === id) out.methods[pairKey(d, copy.id)] = value;
  }
  const p = out.selection.partner;
  if (side === "b" && p?.kind === kind) p.id = copy.id;
  else {
    const scenarioId = side === "b" && p?.kind === "scenario" ? p.id : out.selection.scenarioId;
    let scenario = out.scenarios.find((s) => s.id === scenarioId);
    if (!scenario) { scenario = structuredClone(find(now, "scenario", scenarioId)); out.scenarios.push(scenario); }
    scenario[refKey[kind]] = copy.id;
  }
  return normalize(out);
}

export function choose(saved, kind, id) {
  if (kind === "scenario") saved.selection.scenarioId = id;
  else if (openScenario(saved)[refKey[kind]] !== id) ownScenario(saved)[refKey[kind]] = id;
  return normalize(saved);
}

// 新規。施業地・作業班・経営体は、使わないと左で直せないので、開いているシナリオで使う。
export function create(saved, kind) {
  if (kind === "scenario") {
    const { businessId } = openScenario(saved); // 経営体は1つを使い続けるのがふつうなので引き継ぐ
    const scenario = copyObject(saved, "scenario", "example");
    scenario.businessId = businessId;
    return choose(saved, "scenario", scenario.id);
  }
  const name = newName(kind, listOf(saved, kind).map((x) => x.name));
  const copy = copyObject(saved, kind, examples().scenarios[0][refKey[kind]]);
  copy.name = name; // 作業班は後でテンプレートを選び替えるので、写した班の名前（機械造材など）を付けない
  return choose(saved, kind, copy.id);
}

// 複製した直後は、コピーとコピー元が一致する。シナリオの複製では、施業地・作業班・経営体は元と共有する。
export function duplicate(saved, kind, id) {
  const copy = copyObject(saved, kind, id);
  if (kind === "scenario") {
    saved.selection = { scenarioId: copy.id, partner: { kind, id } };
    return normalize(saved);
  }
  return choose(saved, kind, copy.id);
}

export const usersOf = (saved, kind, id) => (kind === "scenario" ? [] : saved.scenarios.filter((s) => s[refKey[kind]] === id));

// 使っているシナリオも一緒に削除する。消すものを先に決めてから、開くシナリオを選ぶ。
export function remove(saved, kind, id) {
  const gone = new Set(kind === "scenario" ? [id] : usersOf(saved, kind, id).map((s) => s.id));
  saved.scenarios = saved.scenarios.filter((s) => !gone.has(s.id));
  if (kind !== "scenario") {
    saved[listKey[kind]] = saved[listKey[kind]].filter((x) => x.id !== id);
    for (const key of Object.keys(saved.methods)) if (kind !== "business" && key.split("|")[kind === "district" ? 0 : 1] === id) delete saved.methods[key];
  }
  const { scenarioId, partner } = saved.selection;
  if (gone.has(scenarioId)) saved.selection.scenarioId = partner?.kind === "scenario" && !gone.has(partner.id) ? partner.id : "example";
  return normalize(saved);
}

export function setPartner(saved, partner) {
  saved.selection.partner = partner;
  return normalize(saved);
}

export function swap(saved) {
  const { scenarioId, partner } = saved.selection;
  if (partner.kind === "scenario") saved.selection = { scenarioId: partner.id, partner: { kind: "scenario", id: scenarioId } };
  else {
    const scenario = ownScenario(saved);
    const old = scenario[refKey[partner.kind]];
    scenario[refKey[partner.kind]] = partner.id;
    partner.id = old;
  }
  return normalize(saved);
}

// 作業方法のうち、両方の班に効く項目。片方にしか効かない項目は、そろえても相手の結果が変わらない。
const systemOf = (crew) => (crew.rows.some((r) => r.id === "cable") ? "cable" : "vehicle");
export function sharedMethods(crewA, crewB) {
  const both = (system) => [crewA, crewB].every((c) => systemOf(c) === system);
  return ["direction", "uphillShare", ...(both("vehicle") ? ["winchShare", "soloWinch"] : []),
    ...(both("cable") ? ["cableDistance", "machineReach", "fellReach"] : [])];
}

// B を A にそろえる。target は district・business・method。
export function align(saved, target) {
  const partner = saved.selection.partner;
  if (partner.kind === "scenario") ownScenario(saved, "b");
  const a = refsOf(saved, "a");
  if (target !== "method") {
    saved.scenarios.find((s) => s.id === saved.selection.partner.id)[refKey[target]] = a[refKey[target]];
    normalize(saved);
    return { kind: target, others: [] };
  }
  const [crewA, crewB] = [a, refsOf(saved, "b")].map((r) => find(saved, "crew", r.crewId));
  const from = saved.methods[pairOf(a)] ?? {};
  let b = refsOf(saved, "b");
  const pair = pairOf(b);
  const others = saved.scenarios.filter((s) => pairOf(s) === pair && s.id !== b.id);
  if (isExample(b.districtId) && isExample(b.crewId)) {
    const copy = copyObject(saved, "crew", b.crewId);
    if (partner.kind === "crew") saved.selection.partner.id = copy.id;
    // 施業地か経営体を替えた相手は A の作業班を使うので、A も同じ写しに移す
    else if (partner.kind !== "scenario") ownScenario(saved).crewId = copy.id;
    for (const s of saved.scenarios) if (pairOf(s) === pair) s.crewId = copy.id;
    b = refsOf(saved, "b");
  }
  const field = structuredClone(saved.methods[pairOf(b)] ?? {});
  for (const key of sharedMethods(crewA, crewB)) {
    if (from[key] === undefined || from[key] === null) delete field[key];
    else field[key] = structuredClone(from[key]);
  }
  setMethod(saved, pairOf(b), field);
  normalize(saved);
  return { kind: "crew", id: b.crewId, others: others.map((s) => s.id) };
}
