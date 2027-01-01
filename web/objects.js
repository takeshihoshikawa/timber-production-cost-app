// シナリオ・施業地・作業班・経営体の操作と、試算・比較の選択。保存データ（saved）を書き換えるだけで、画面にも保存先にも触れない。
// 操作したものだけを変える。一覧にあるのは利用者が作ったものだけで、どれも同じように扱う。
// 試算（saved.trial）は、今の結果を出すための施業地・作業班・経営体の組み合わせ。値は持たず、空の枠は null。
// 左で開くのはいつも試算が使っているものなので、開くことは試算を替えることになる。シナリオの組み合わせは変わらない。

import { exampleSaved } from "../src/model/index.js";
import { crewTypeName, t } from "./text.js";

export const kinds = ["district", "crew", "business"];
export const listKey = { scenario: "scenarios", district: "districts", crew: "crews", business: "businesses" };
export const refKey = { district: "districtId", crew: "crewId", business: "businessId" };
export const emptyTrial = () => ({ districtId: null, crewId: null, businessId: null });

export const listOf = (saved, kind) => saved[listKey[kind]];
export const find = (saved, kind, id) => listOf(saved, kind).find((x) => x.id === id) ?? null;
export const refsOf = ({ districtId, crewId, businessId }) => ({ districtId, crewId, businessId });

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

// ---- 試算 ----

export const emptySlots = (saved) => kinds.filter((kind) => saved.trial[refKey[kind]] === null);

const isSame = (a, b) => kinds.every((kind) => a[refKey[kind]] === b[refKey[kind]]);

// 試算と3つが同じシナリオ。2つ以上あれば、最後に開いたもの（lastId）、なければ一覧で一番上のもの。
export function matching(saved, lastId = null) {
  const same = saved.scenarios.filter((s) => isSame(s, saved.trial));
  return same.find((s) => s.id === lastId) ?? same[0] ?? null;
}

// 左で開く：シナリオなら3つとも、ほかはその1つだけが、開いたものに替わる。
export function open(saved, kind, id) {
  if (kind === "scenario") saved.trial = refsOf(find(saved, kind, id));
  else saved.trial[refKey[kind]] = id;
}

// 試算の空の枠を、最後に作ったもの、なければ初めの中身のもので埋める。作業班は出発点を選ぶものなので、勝手に作らない。
function fillTrial(saved) {
  for (const kind of emptySlots(saved)) saved.trial[refKey[kind]] = listOf(saved, kind).at(-1)?.id ?? (kind === "crew" ? null : create(saved, kind));
}

// 元に戻す・やり直すの後：試算と比較の選択は戻さず、今のもの（now）を使い続ける。
// 使うものが無くなった枠と、空の枠だけは、戻した先で使っていたものにする。
export function keepSelection(saved, now) {
  const trial = { ...saved.trial };
  for (const kind of kinds) {
    const key = refKey[kind];
    if (now.trial[key] !== null && find(saved, kind, now.trial[key])) trial[key] = now.trial[key];
  }
  saved.trial = trial;
  saved.compare = saved.compare.map((id, i) => (now.compare[i] !== null && find(saved, "scenario", now.compare[i]) ? now.compare[i] : id));
  return saved;
}

// ---- 名前 ----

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
export const namesOf = (saved, kind) => listOf(saved, kind).map((x) => x.name);
const isNumbered = (name) => new RegExp(`^${t("plan.numbered", { n: "\\d+" })}$`).test(name);
export function copyName(saved, kind, source) {
  // 「シナリオ1」のような番号の名前は、「シナリオ1（2）」とせずに次の番号にする
  if (kind === "scenario" && isNumbered(source.name)) return newName(kind, namesOf(saved, kind));
  return uniqueName(source.name, namesOf(saved, kind));
}

// ---- 操作 ----

// 施業地・作業班・経営体の値を書き換える。change には書き換えてよい記録を渡す。それを使うシナリオの全部に効く。
export function edit(saved, kind, id, change) {
  change(find(saved, kind, id));
}

export function rename(saved, kind, id, name) {
  find(saved, kind, id).name = name;
}

// シナリオが使う施業地・作業班・経営体を選び替える。
export function chooseRef(saved, scenarioId, kind, id) {
  find(saved, "scenario", scenarioId)[refKey[kind]] = id;
}

// 施業地・作業班・経営体を1つ足す。返すのは足したものの id。
// template は作業班だけで使う。どのテンプレートから作ったかは持たない（組み替えると中身と食い違うため）。
export function create(saved, kind, template = null) {
  const names = namesOf(saved, kind);
  const name = template ? crewTypeName(template) : newName(kind, names);
  const id = newId(kind[0]);
  saved[listKey[kind]].push({ id, name: names.includes(name) ? uniqueName(name, names) : name, ...initialValues(kind, template) });
  return id;
}

// 一覧の新規：足して開く。作業班を作ったときは、空の枠も埋めて、すぐ結果が出るようにする。
export function add(saved, kind, template = null) {
  const id = create(saved, kind, template);
  open(saved, kind, id);
  if (kind === "crew") fillTrial(saved);
  return id;
}

// シナリオの新規：今の試算の3つを使う。作業班が1つも無いときだけ、template から作る（null は空の作業班）。
export function addScenario(saved, template = null) {
  if (!saved.crews.length) add(saved, "crew", template);
  fillTrial(saved);
  const scenario = { id: newId("s"), name: newName("scenario", namesOf(saved, "scenario")), ...refsOf(saved.trial) };
  saved.scenarios.push(scenario);
  return scenario.id;
}

// 一覧の複製：写しを足して開く。複製した直後は、コピーとコピー元が一致する。シナリオの複製では、施業地・作業班・経営体は元と共有する。
// シナリオは、写してから1つを替えて比べる。もとの名前に番号を付けると、替えた後の中身と食い違う（「機械造材（2）」が手造材の班を使う）ので、通し番号にする
export function duplicate(saved, kind, id) {
  const source = find(saved, kind, id);
  const name = kind === "scenario" ? newName(kind, namesOf(saved, kind)) : copyName(saved, kind, source);
  const copy = { ...structuredClone(source), id: newId(kind[0]), name };
  saved[listKey[kind]].push(copy);
  open(saved, kind, copy.id);
  return copy.id;
}

export const usersOf = (saved, kind, id) => (kind === "scenario" ? [] : saved.scenarios.filter((s) => s[refKey[kind]] === id));

// 使っているシナリオも一緒に削除する。試算や比較が使っていたものは、その枠を空にする。
export function remove(saved, kind, id) {
  const gone = new Set(kind === "scenario" ? [id] : usersOf(saved, kind, id).map((s) => s.id));
  saved.scenarios = saved.scenarios.filter((s) => !gone.has(s.id));
  saved.compare = saved.compare.map((x) => (gone.has(x) ? null : x));
  if (kind === "scenario") return;
  saved[listKey[kind]] = listOf(saved, kind).filter((x) => x.id !== id);
  if (saved.trial[refKey[kind]] === id) saved.trial[refKey[kind]] = null;
}
