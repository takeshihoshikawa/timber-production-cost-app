// 画面から計算を呼ぶところ。計算（src/model/）は画面と保存先に依存しない。

import { calculate, formatName, formatVersion, inputFromSaved } from "../src/model/index.js";
import { find, pairKey, refsOf } from "./objects.js";

// 計算は、施業地が作業方法を持ち、経営体が1つの形（v4）で受け取る。組み合わせごとにその形を作って渡す。
export function modelSaved(saved, refs) {
  const crew = find(saved, "crew", refs.crewId);
  const business = find(saved, "business", refs.businessId);
  const district = { ...find(saved, "district", refs.districtId), field: saved.methods[pairKey(refs.districtId, refs.crewId)] ?? {} };
  const { crewTypeId, workers, rows, lastMachines } = crew;
  return {
    format: formatName, version: formatVersion, business: business.values, adjustments: business.adjustments, districts: [district],
    plans: [{ id: refs.id, name: refs.name, districtId: district.id, crewTypeId, workers, rows, ...(lastMachines ? { lastMachines } : {}) }],
  };
}

export function computeRefs(saved, refs) {
  if (!refs) return null;
  const model = modelSaved(saved, refs);
  const [plan] = model.plans;
  const [district] = model.districts;
  const about = { refs, plan, district, saved: model, crew: find(saved, "crew", refs.crewId), business: find(saved, "business", refs.businessId) };
  const { input, plan: normalized, filled, errors } = inputFromSaved(model, plan.id);
  if (errors.length) return { ...about, input, errors, notes: [], filled, result: null };
  const result = calculate(input, normalized);
  return { ...about, input, errors: result.errors, notes: result.notes,
    filled: [...filled, ...result.filled], result: result.district ? result : null };
}

export const compute = (saved, side = "a") => computeRefs(saved, refsOf(saved, side));

// 変更前の値として比較表と1年間の結果に添える値。a は開いているシナリオ、b は比べる相手。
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
