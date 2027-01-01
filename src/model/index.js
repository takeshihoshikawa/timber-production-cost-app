// 計算の入口（計算仕様 2章）。画面と保存先に依存しない。
// calculate(input, plan)：input は input.js が作る4つの部分（district・business・coefficients・adjustments）。
// 出力の工程名・注意・止めた理由は id と値で返す。日本語の文は画面の側に置く。

import { annual } from "./annual.js";
import { calcVersion } from "./coefficients.js";
import { estimate } from "./estimate.js";
import { inputFromSaved } from "./input.js";

export function calculate(input, plan) {
  const district = estimate(input, plan);
  if (district.errors.length) {
    return { calcVersion, errors: district.errors, notes: district.notes, filled: district.filled, district: null, annual: null };
  }
  return {
    calcVersion, errors: [], notes: district.notes, filled: district.filled,
    district, annual: annual(input, district),
  };
}

// 保存データ（v3）とシナリオの id から計算する。変換で埋めた値も filled に入れて返す。
export function calculateSaved(saved, planId) {
  const { input, plan, filled, errors } = inputFromSaved(saved, planId);
  if (errors.length) return { calcVersion, errors, notes: [], filled, district: null, annual: null };
  const result = calculate(input, plan);
  return { ...result, filled: [...filled, ...result.filled] };
}

export { calcVersion };
// 画面が使う定数と、値と出典の画面に出す係数・標準値（画面はこのファイルだけを読む）。
export { coefficients, pendingSources, standardHours } from "./coefficients.js";
export { defaultBusiness, defaultDistrictConditions, defaultMachines, grades, species } from "./defaults.js";
export { rowOrder, unitProductivity, unitRows } from "./estimate.js";
export { treeVolume } from "./productivity.js";
export { subsidyMethods } from "./subsidy.js";
export { adjustmentKeys, checkSaved, dropsRoad, exampleSaved, formatName, formatVersion, inputFromSaved, measuredKeys, readAdjustments, upgradeBusiness, upgradeSaved } from "./input.js";
export { cableDefaults, crewTypes, planFromCrewType } from "./defaults.js";
export {
  addWorker, chooseMachine, fitMachines, orderWorkers, planWorkers, processChoice, removeWorker, setSystem, systemOf, systemRows, toggleWorker,
  workerRoles,
} from "./plan.js";
