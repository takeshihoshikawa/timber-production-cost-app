// 画面の文言。文は表（web/text/ja.js）に置き、ここは key で引く t() と数の表示だけを持つ。
// 計算（src/model/）が返す id と値も、ここで文に直す。

import { ja } from "./text/ja.js";

let table = ja;

export function t(key, params = {}) {
  const text = table[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => (params[name] ?? `{${name}}`));
}

export const rowName = (id) => t(`row.${id}`);
export const machineName = (type) => t(`machine.${type}`);
export const assetName = (asset) => {
  const [type, index] = asset.split(":");
  // 同じ種類が2台目からだけ番号を出す。「フォワーダ 4 t1」のように、型の数字と続いて読めなくなるため。チェーンソーは1人1台なので番号を出す
  if (type === "chainsaw") return `${machineName(type)}${index}`;
  return index === "1" ? machineName(type) : t("machine.numbered", { machine: machineName(type), n: index });
};
// 作業者は画面では番号で呼ぶ（A・B はシナリオの呼び方とかぶるため）。id は A, B, … のまま
export const workerNo = (id) => (/^[A-Z]$/.test(id) ? String(id.charCodeAt(0) - 64) : id);
// 3つ目の樹種の名前は利用者が付ける。エスケープは HTML に入れる所でする（ここですると二重になる）。画面を描くたびに main.js が渡す。
let otherName = "";
export const setOtherName = (name) => { otherName = (name ?? "").trim(); };
export const speciesName = (s) => (s === "other" && otherName ? otherName : t(`species.${s}`));
export const dots = (items) => items.join(t("list.dot"));
export const commas = (items) => items.join(t("list.comma"));
export const crewTypeName = (id) => (Object.hasOwn(table, `crewType.${id}`) ? t(`crewType.${id}`) : "");
// 一般管理費の費目名：利用者が付けた名前、標準値の費目、足した費目（一般管理費 n）の順。
export const managementLabel = (item, i) => item.label ?? (item.id ? t(`management.${item.id}`) : t("management.extra", { n: i + 1 }));

// 誤り・注意・止めた理由（{ id, values }）を文にする。labelOf は保存データの場所から入力欄の名前を作る関数。
export function message(item, labelOf = (path) => path) {
  const v = item.values ?? {};
  if (item.id === "outOfRange") {
    return t(`note.outOfRange.${v.formula}`, { ...v, species: speciesName(v.species ?? ""), logVolume: fmt(v.logVolume, 2) });
  }
  return t(`error.${item.id}`, {
    ...v, row: v.row ? rowName(v.row) : "", species: v.species ? speciesName(v.species) : "",
    label: v.path ? labelOf(v.path) : "", total: v.total === undefined ? "" : fmt(v.total, 1),
  });
}

// 数の表示（丸めは画面にだけ掛ける）
export function fmt(value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString("ja-JP", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export const man = (yen) => (yen === null || yen === undefined ? "—" : `${yen < 0 ? "−" : ""}${t("unit.manYen", { v: fmt(Math.abs(yen) / 10000, 1) })}`);
// 万円の数字だけ。見出しに「万円」と書いた表と図で使う
export const tenThousand = (v) => fmt(v / 10000, 1);
// 千円（経営体の入力の計算の過程）
export const sen = (yen) => (yen === null || yen === undefined ? "—" : t("unit.thousandYen", { v: fmt(yen / 1000) }));
export const yen = (value) => t("unit.yen", { v: fmt(value) });
export const days = (value) => t("unit.days", { v: fmt(value, 1) });
export function signed(value, render) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (Math.abs(value) < 1e-9) return "±0";
  return `${value > 0 ? t("sign.plus") : "−"}${render(Math.abs(value))}`;
}
export const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
