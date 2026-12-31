// シナリオ・施業地・作業班・経営体の操作。保存データ（saved）を書き換えるだけで、画面にも保存先にも触れない。
// 操作したものだけを変える。例は書き換えず、写しに移ってから変える。
// 見ること（どれを開くか）は画面だけの状態で、ここには持たない（main.js）。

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

// 表示中のシナリオ（右に結果を出すもの。1つか2つ）。並びは一覧の順で、上が A、下が B。
export const shown = (saved) => listOf(saved, "scenario").filter((s) => saved.selection.scenarioIds.includes(s.id));
export const refsOf = (saved, side = "a") => shown(saved)[side === "a" ? 0 : 1] ?? null;

// 表示中のシナリオがなくなったら例を出す。どの操作の後にも通す。
export function normalize(saved) {
  const ids = shown(saved).map((s) => s.id);
  saved.selection.scenarioIds = ids.length ? ids : ["example"];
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

function copyObject(saved, kind, id, name = copyName(saved, kind, find(saved, kind, id))) {
  const copy = { ...structuredClone(find(saved, kind, id)), id: newId(kind[0]), name };
  delete copy.example;
  saved[listKey[kind]].push(copy);
  copyMethods(saved, kind, id, copy.id);
  return copy;
}

// 例のシナリオを変えようとしたら、写した自分のシナリオに移る。表示中なら、表示も写しに替える。
function ownScenario(saved, id) {
  if (!isExample(id)) return saved.scenarios.find((s) => s.id === id);
  const copy = copyObject(saved, "scenario", id);
  saved.selection.scenarioIds = saved.selection.scenarioIds.map((x) => (x === id ? copy.id : x));
  return copy;
}

const pairOf = (s) => pairKey(s.districtId, s.crewId);

// 施業地・作業班・経営体の値を書き換える。change には書き換えてよい記録を渡す。
// 返すのは、書き換えたもの（例なら写し）の id と、一緒に変わったシナリオの id。
export function edit(saved, kind, id, change) {
  const key = refKey[kind];
  if (!isExample(id)) {
    change(find(saved, kind, id));
    return { kind, id, users: saved.scenarios.filter((s) => s[key] === id).map((s) => s.id) };
  }
  const [only, second] = shown(saved);
  const copy = copyObject(saved, kind, id);
  // 例のシナリオだけを表示しているときは、それを写しに移す。ほかのシナリオは、表示していないものを黙って変えないように動かさない
  const users = !second && isExample(only.id) && only[key] === id ? [ownScenario(saved, only.id)] : saved.scenarios.filter((s) => s[key] === id);
  for (const s of users) s[key] = copy.id;
  change(copy);
  normalize(saved);
  return { kind, id: copy.id, users: users.map((s) => s.id) };
}

// 作業方法は施業地と作業班の組に付くので、同じ組を使うシナリオに一緒に効く。
export function editMethod(saved, scenarioId, change) {
  const fromExample = isExample(scenarioId);
  const scenario = ownScenario(saved, scenarioId);
  const pair = pairOf(scenario);
  const users = [scenario, ...(fromExample ? [] : saved.scenarios.filter((s) => s !== scenario && pairOf(s) === pair))];
  // 例どうしの組に書くと例の結果が変わるので、作業班を写す
  if (isExample(scenario.districtId) && isExample(scenario.crewId)) {
    const copy = copyObject(saved, "crew", scenario.crewId);
    for (const s of users) s.crewId = copy.id;
  }
  const field = structuredClone(saved.methods[pairOf(scenario)] ?? {});
  change(field);
  setMethod(saved, pairOf(scenario), field);
  normalize(saved);
  return { kind: "crew", id: scenario.crewId, scenarioId: scenario.id, users: users.map((s) => s.id) };
}

function setMethod(saved, key, field) {
  if (Object.keys(field).length) saved.methods[key] = field;
  else delete saved.methods[key];
}

// 名前の変更は結果を変えないので、例を使うシナリオは写しに移さない。返すのは名前を付けたものの id。
export function rename(saved, kind, id, name) {
  const x = !isExample(id) ? find(saved, kind, id) : kind === "scenario" ? ownScenario(saved, id) : copyObject(saved, kind, id);
  x.name = name;
  normalize(saved);
  return x.id;
}

// 「○○だけにする」：変える前（base）に戻し、scenarioId のシナリオだけが、変えた後の値を持つ写しを使う。返すのは新しい保存データ。
export function split(saved, { kind, id, scenarioId, base }) {
  const now = structuredClone(saved);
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
  // 例から写したばかりのシナリオは、変える前には無い
  if (!out.scenarios.some((s) => s.id === scenarioId)) out.scenarios.push(structuredClone(find(now, "scenario", scenarioId)));
  out.scenarios.find((s) => s.id === scenarioId)[refKey[kind]] = copy.id;
  return { saved: normalize(out), id: copy.id };
}

// シナリオが使う施業地・作業班・経営体を選び替える。返すのはシナリオの id（例なら写し）。
export function chooseRef(saved, scenarioId, kind, id) {
  const scenario = ownScenario(saved, scenarioId);
  scenario[refKey[kind]] = id;
  normalize(saved);
  return scenario.id;
}

// 新規。返すのは足したものの id。施業地・作業班・経営体は、足しただけではどのシナリオも使わない。
export function create(saved, kind) {
  const name = newName(kind, listOf(saved, kind).map((x) => x.name));
  if (kind === "scenario") {
    const { businessId } = refsOf(saved); // 経営体は1つを使い続けるのがふつうなので引き継ぐ
    const scenario = copyObject(saved, "scenario", "example");
    scenario.businessId = businessId;
    show(saved, [scenario.id]);
    return scenario.id;
  }
  const copy = copyObject(saved, kind, examples().scenarios[0][refKey[kind]]);
  copy.name = name; // 作業班は後でテンプレートを選び替えるので、写した班の名前（機械造材など）を付けない
  return copy.id;
}

// 複製した直後は、コピーとコピー元が一致する。シナリオの複製では、施業地・作業班・経営体は元と共有し、元と並べて表示する。
export function duplicate(saved, kind, id) {
  const copy = copyObject(saved, kind, id);
  if (kind === "scenario") show(saved, [id, copy.id]);
  return copy.id;
}

// もとにするシナリオ（base）を写し、1つだけを替えたシナリオを作って、もとと並べて表示する。返すのは作ったシナリオの id。
export function makeScenario(saved, base, kind, id) {
  // もとの名前に番号を付けると、替えた後の中身と食い違う（「機械造材（2）」が手造材の班を使う）ので、通し番号にする
  const copy = copyObject(saved, "scenario", base, newName("scenario", listOf(saved, "scenario").map((s) => s.name)));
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
const systemOf = (crew) => (crew.rows.some((r) => r.id === "cable") ? "cable" : "vehicle");
export function sharedMethods(crewA, crewB) {
  const both = (system) => [crewA, crewB].every((c) => systemOf(c) === system);
  return ["direction", "uphillShare", ...(both("vehicle") ? ["winchShare", "soloWinch"] : []),
    ...(both("cable") ? ["cableDistance", "machineReach", "fellReach"] : [])];
}

// 表示中の B を A にそろえる。target は district・business・method。返すのは、書き換えたものと、一緒に変わったシナリオの id。
export function align(saved, target) {
  const a = refsOf(saved, "a");
  const b = ownScenario(saved, refsOf(saved, "b").id);
  if (target !== "method") {
    b[refKey[target]] = a[refKey[target]];
    normalize(saved);
    return { kind: target, id: b[refKey[target]], users: [] };
  }
  const [crewA, crewB] = [a, b].map((s) => find(saved, "crew", s.crewId));
  const from = saved.methods[pairOf(a)] ?? {};
  const { kind, id, users } = editMethod(saved, b.id, (field) => {
    for (const key of sharedMethods(crewA, crewB)) {
      if (from[key] === undefined || from[key] === null) delete field[key];
      else field[key] = structuredClone(from[key]);
    }
  });
  return { kind, id, users };
}
