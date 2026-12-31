// シナリオ・施業地・作業班・経営体の操作。保存データ（saved）を書き換えるだけで、画面にも保存先にも触れない。
// 操作したものだけを変える。一覧にあるのは利用者が作ったものだけで、どれも同じように扱う。
// 見ること（どれを開くか）は画面だけの状態で、ここには持たない（main.js）。

import { exampleSaved, systemOf } from "../src/model/index.js";
import { crewTypeName, t } from "./text.js";

export const kinds = ["district", "crew", "business"];
export const listKey = { scenario: "scenarios", district: "districts", crew: "crews", business: "businesses" };
export const refKey = { district: "districtId", crew: "crewId", business: "businessId" };
export const pairKey = (districtId, crewId) => `${districtId}|${crewId}`;

export const listOf = (saved, kind) => saved[listKey[kind]];
export const find = (saved, kind, id) => listOf(saved, kind).find((x) => x.id === id) ?? null;

// 新しく作るものの初めの中身。経営体は空欄で、標準値で計算する。作業班は、テンプレートを省くと担当のいない班になる。
export function initialValues(kind, template = null) {
  const base = exampleSaved();
  if (kind === "business") return { values: {}, adjustments: { k: {} } };
  if (kind === "district") {
    const { id, name, example, field, ...values } = base.districts[0];
    return values;
  }
  const plan = base.plans.find((x) => x.crewTypeId === template);
  return plan ? { workers: plan.workers, rows: plan.rows } : { workers: ["A"], rows: [] };
}

// 表示中のシナリオ（右に結果を出すもの。1つか2つ。シナリオが無ければ空）。並びは一覧の順で、上が A、下が B。
export const shown = (saved) => saved.scenarios.filter((s) => saved.selection.scenarioIds.includes(s.id));
export const refsOf = (saved, side = "a") => shown(saved)[side === "a" ? 0 : 1] ?? null;

// 表示中のシナリオがなくなったら、一覧の一番上を出す。どの操作の後にも通す。
export function normalize(saved) {
  const ids = shown(saved).map((s) => s.id);
  saved.selection.scenarioIds = ids.length ? ids : saved.scenarios.slice(0, 1).map((s) => s.id);
  return saved;
}
export function show(saved, ids) {
  saved.selection.scenarioIds = ids;
  return normalize(saved);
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
const namesOf = (saved, kind) => listOf(saved, kind).map((x) => x.name);
const isNumbered = (name) => new RegExp(`^${t("plan.numbered", { n: "\\d+" })}$`).test(name);
export function copyName(saved, kind, source) {
  // 「シナリオ1」のような番号の名前は、「シナリオ1（2）」とせずに次の番号にする
  if (kind === "scenario" && isNumbered(source.name)) return newName(kind, namesOf(saved, kind));
  return uniqueName(source.name, namesOf(saved, kind));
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

function copyObject(saved, kind, id, name = copyName(saved, kind, find(saved, kind, id))) {
  const copy = { ...structuredClone(find(saved, kind, id)), id: newId(kind[0]), name };
  saved[listKey[kind]].push(copy);
  copyMethods(saved, kind, id, copy.id);
  return copy;
}

const pairOf = (s) => pairKey(s.districtId, s.crewId);

// 施業地・作業班・経営体の値を書き換える。change には書き換えてよい記録を渡す。
// 返すのは、書き換えたものの id と、一緒に変わったシナリオの id。
export function edit(saved, kind, id, change) {
  change(find(saved, kind, id));
  return { kind, id, users: usersOf(saved, kind, id).map((s) => s.id) };
}

// 作業方法は施業地と作業班の組に付くので、同じ組を使うシナリオに一緒に効く。
export function editMethod(saved, scenarioId, change) {
  const scenario = find(saved, "scenario", scenarioId);
  const pair = pairOf(scenario);
  const field = structuredClone(saved.methods[pair] ?? {});
  change(field);
  setMethod(saved, pair, field);
  return { kind: "crew", id: scenario.crewId, users: saved.scenarios.filter((s) => pairOf(s) === pair).map((s) => s.id) };
}

function setMethod(saved, key, field) {
  if (Object.keys(field).length) saved.methods[key] = field;
  else delete saved.methods[key];
}

export function rename(saved, kind, id, name) {
  find(saved, kind, id).name = name;
}

// 「○○だけにする」：変える前（base）に戻し、scenarioId のシナリオだけが、変えた後の値を持つ写しを使う。返すのは新しい保存データ。
export function split(saved, { kind, id, scenarioId, base }) {
  const now = structuredClone(saved);
  const out = structuredClone(base);
  const source = find(now, kind, id);
  const copy = { ...source, id: newId(kind[0]), name: copyName(out, kind, source) };
  out[listKey[kind]].push(copy);
  out.selection = now.selection;
  for (const [key, value] of Object.entries(now.methods)) {
    const [d, c] = key.split("|");
    if (kind === "district" && d === id) out.methods[pairKey(copy.id, c)] = value;
    if (kind === "crew" && c === id) out.methods[pairKey(d, copy.id)] = value;
  }
  find(out, "scenario", scenarioId)[refKey[kind]] = copy.id;
  return { saved: normalize(out), id: copy.id };
}

// シナリオが使う施業地・作業班・経営体を選び替える。
export function chooseRef(saved, scenarioId, kind, id) {
  find(saved, "scenario", scenarioId)[refKey[kind]] = id;
}

// 施業地・作業班・経営体の新規。返すのは足したものの id。足しただけではどのシナリオも使わない。
// template は作業班だけで使う。どのテンプレートから作ったかは持たない（組み替えると中身と食い違うため）。
export function create(saved, kind, template = null) {
  const names = namesOf(saved, kind);
  const name = template ? crewTypeName(template) : newName(kind, names);
  const id = newId(kind[0]);
  saved[listKey[kind]].push({ id, name: names.includes(name) ? uniqueName(name, names) : name, ...initialValues(kind, template) });
  return id;
}

// シナリオの新規。作業班は選んだものを使い、施業地と経営体は、表示中の A のもの、無ければ最後に作ったもの、それも無ければ新しく作る。
// 作るだけの操作なので、いくつ表示していても新しいものだけを表示する。1つだけ変えて比べるときは複製する。
export function createScenario(saved, crewId) {
  const base = refsOf(saved);
  const pick = (kind) => base?.[refKey[kind]] ?? listOf(saved, kind).at(-1)?.id ?? create(saved, kind);
  const scenario = { id: newId("s"), name: newName("scenario", namesOf(saved, "scenario")), districtId: pick("district"), crewId, businessId: pick("business") };
  saved.scenarios.push(scenario);
  show(saved, [scenario.id]);
  return scenario.id;
}

// シナリオは、写してから1つを替えて比べる。もとの名前に番号を付けると、替えた後の中身と食い違う（「機械造材（2）」が手造材の班を使う）ので、通し番号にする
const copyScenario = (saved, id) => copyObject(saved, "scenario", id, newName("scenario", namesOf(saved, "scenario")));

// 複製した直後は、コピーとコピー元が一致する。シナリオの複製では、施業地・作業班・経営体は元と共有し、元と並べて表示する。
export function duplicate(saved, kind, id) {
  if (kind !== "scenario") return copyObject(saved, kind, id).id;
  const copy = copyScenario(saved, id);
  show(saved, [id, copy.id]);
  return copy.id;
}

// もとにするシナリオ（base）を写し、1つだけを替えたシナリオを作って、もとと並べて表示する。返すのは作ったシナリオの id。
export function makeScenario(saved, base, kind, id) {
  const copy = copyScenario(saved, base);
  copy[refKey[kind]] = id;
  show(saved, [base, copy.id]);
  return copy.id;
}

export const usersOf = (saved, kind, id) => (kind === "scenario" ? [] : saved.scenarios.filter((s) => s[refKey[kind]] === id));

// 使っているシナリオも一緒に削除する。
export function remove(saved, kind, id) {
  const gone = new Set(kind === "scenario" ? [id] : usersOf(saved, kind, id).map((s) => s.id));
  saved.scenarios = saved.scenarios.filter((s) => !gone.has(s.id));
  if (kind !== "scenario") {
    saved[listKey[kind]] = saved[listKey[kind]].filter((x) => x.id !== id);
    for (const key of Object.keys(saved.methods)) if (kind !== "business" && key.split("|")[kind === "district" ? 0 : 1] === id) delete saved.methods[key];
  }
  return normalize(saved);
}

// 作業方法のうち、両方の班に効く項目。片方にしか効かない項目は、そろえても相手の結果が変わらない。
export function sharedMethods(crewA, crewB) {
  const both = (system) => [crewA, crewB].every((c) => systemOf(c) === system);
  return ["direction", "uphillShare", ...(both("vehicle") ? ["winchShare", "soloWinch"] : []),
    ...(both("cable") ? ["cableDistance", "machineReach", "fellReach"] : [])];
}

// 表示中の B を A にそろえる。target は district・business・method。返すのは、書き換えたものと、一緒に変わったシナリオの id。
export function align(saved, target) {
  const a = refsOf(saved, "a");
  const b = refsOf(saved, "b");
  if (target !== "method") {
    b[refKey[target]] = a[refKey[target]];
    return { kind: target, id: b[refKey[target]], users: [] };
  }
  const [crewA, crewB] = [a, b].map((s) => find(saved, "crew", s.crewId));
  const from = saved.methods[pairOf(a)] ?? {};
  return editMethod(saved, b.id, (field) => {
    for (const key of sharedMethods(crewA, crewB)) {
      if (from[key] === undefined || from[key] === null) delete field[key];
      else field[key] = structuredClone(from[key]);
    }
  });
}
