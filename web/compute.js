// 画面から計算を呼ぶところ。計算（src/model/）は画面と保存先に依存しない。

import { calculate, formatName, formatVersion, inputFromSaved } from "../src/model/index.js";
import { find, initialValues, pairKey, refsOf } from "./objects.js";

// まだ無いもの（id が null）の代わりに使う初めの中身。シナリオが無くても、空欄に入る値や式の値を出すため。
const initialRefs = { id: "initial", name: null, districtId: null, crewId: null, businessId: null };
const item = (saved, kind, id) => (id === null ? { id: "initial", name: "", ...initialValues(kind, "mechanical") } : find(saved, kind, id));
// 表示中の A の組み合わせのうち、changes のものだけを替えた組み合わせ
export const refsWith = (saved, changes = {}) => ({ ...(refsOf(saved) ?? initialRefs), ...changes });

// 計算は、施業地が作業方法を持ち、経営体が1つの形（v4）で受け取る。組み合わせごとにその形を作って渡す。
export function computeRefs(saved, refs) {
  if (!refs) return null;
  const crew = item(saved, "crew", refs.crewId);
  const business = item(saved, "business", refs.businessId);
  const district = { ...item(saved, "district", refs.districtId), field: saved.methods[pairKey(refs.districtId, refs.crewId)] ?? {} };
  const { workers, rows, lastMachines } = crew;
  const plan = { id: refs.id, name: refs.name, districtId: district.id, workers, rows, ...(lastMachines ? { lastMachines } : {}) };
  const model = { format: formatName, version: formatVersion, business: business.values, adjustments: business.adjustments, districts: [district], plans: [plan] };
  const about = { refs, plan, district, saved: model, crew, business };
  const { input, plan: normalized, filled, errors } = inputFromSaved(model, plan.id);
  if (errors.length) return { ...about, input, errors, notes: [], filled, result: null };
  const result = calculate(input, normalized);
  return { ...about, input, errors: result.errors, notes: result.notes,
    filled: [...filled, ...result.filled], result: result.district ? result : null };
}

export const compute = (saved, side = "a") => computeRefs(saved, refsOf(saved, side));

// 変更前の値として比較表と1年間の結果に添える値。a と b は表示中のシナリオ。
export function snapshot(saved) {
  const of = (c) => ({
    profit: c?.result?.district.money.profit ?? null,
    breakEven: c?.result?.annual.breakEven?.volume ?? null,
    required: c?.result?.annual.required?.volume ?? null,
    capacity: c?.result?.annual.capacity ?? null,
    fixed: c?.result?.annual.fixed.total ?? null,
    margin: c?.result?.annual.margin?.total ?? null,
  });
  return { a: of(compute(saved, "a")), b: of(compute(saved, "b")) };
}
