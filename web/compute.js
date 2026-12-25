// 画面から計算を呼ぶところ。計算（src/model/）は画面と保存先に依存しない。

import { calculate, inputFromSaved } from "../src/model/index.js";
import { full } from "./store.js";

export function compute(saved, planId) {
  if (!planId) return null;
  const all = full(saved);
  const plan = all.plans.find((p) => p.id === planId);
  if (!plan) return null;
  const district = all.districts.find((d) => d.id === plan.districtId);
  const { input, plan: normalized, filled, errors } = inputFromSaved(all, planId);
  if (errors.length) return { plan, district, input, errors, notes: [], filled, result: null };
  const result = calculate(input, normalized);
  return { plan, district, input, errors: result.errors, notes: result.notes,
    filled: [...filled, ...result.filled], result: result.district ? result : null };
}

// 変更前の値として比較表と事業量と利益に添える値。a はシナリオA（編集中）、b はシナリオB。
export function snapshot(saved) {
  const of = (c) => ({
    profit: c?.result?.district.money.profit ?? null,
    breakEven: c?.result?.annual.breakEven?.volume ?? null,
    required: c?.result?.annual.required?.volume ?? null,
    capacity: c?.result?.annual.capacity ?? null,
    fixed: c?.result?.annual.fixed.total ?? null,
    margin: c?.result?.annual.margin?.total ?? null,
  });
  return { a: of(compute(saved, saved.selection.planId)), b: of(compute(saved, saved.selection.baseId)) };
}
