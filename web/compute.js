// 画面から計算を呼ぶところ。計算（src/model/）は画面と保存先に依存しない。

import { calculate, formatName, formatVersion, inputFromSaved } from "../src/model/index.js";
import { emptySlots, find, initialValues } from "./objects.js";

// まだ無いもの（id が null）の代わりに、初めの中身を使う。試算に空の枠があっても、空欄に入る値や式の値を出すため。
const item = (saved, kind, id) => (id === null ? { id: "initial", name: "", ...initialValues(kind, "mechanical") } : find(saved, kind, id));
// 試算の組み合わせのうち、changes のものだけを替えた組み合わせ
export const refsWith = (saved, changes = {}) => ({ id: "trial", name: null, ...saved.trial, ...changes });

// 計算は、経営体が1つで、シナリオが作業班の割り当てを持つ形（v4）で受け取る。組み合わせごとにその形を作って渡す。
export function computeRefs(saved, refs) {
  if (!refs) return null;
  const crew = item(saved, "crew", refs.crewId);
  const business = item(saved, "business", refs.businessId);
  const own = item(saved, "district", refs.districtId);
  const district = { ...own, field: own.field ?? {} };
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

// 試算の結果。空の枠があれば null
export const computeTrial = (saved) => (emptySlots(saved).length ? null : computeRefs(saved, refsWith(saved)));

// 変更前の値として、結果に添える値。
export function snapshot(c) {
  const { district, annual } = c?.result ?? {};
  return {
    profit: district?.money.profit ?? null,
    days: district?.hold.days ?? null,
    breakEven: annual?.breakEven?.volume ?? null,
    required: annual?.required?.volume ?? null,
    capacity: annual?.capacity ?? null,
    fixed: annual?.fixed.total ?? null,
    margin: annual?.margin?.total ?? null,
    capacityProfit: annual?.margin?.total > 0 ? annual.year.capacity?.profit ?? null : null,
    securedProfit: annual?.year.secured?.profit ?? null,
  };
}
