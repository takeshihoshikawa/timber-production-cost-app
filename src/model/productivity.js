// 工程の日生産性（計算仕様 4章・5章・7章）。材積はすべて販売材積の基準（m³）。
// 引数 used は利用の割合（A＋B＋C、立木材積に対する割合）。立木材積の観測値に掛けて販売材積の基準に直す。
// 戻り値の daily は調整係数 k を掛けた後の値、base は掛ける前の式の値。注意は { id, values } で返す。

import { stemVolume } from "./stem-volume.js";
import { standardHours as hours } from "./coefficients.js";

const inRange = (value, [min, max]) => value >= min && value <= max;

// 単木材積は樹種を分けず、東京スギの材積式で求める（計算仕様 6.1）。
export const treeVolume = (s, tree) => stemVolume("sugi", tree.dbh, tree.height);

// 伐倒（1人あたり、m³/人日）
export function fellPerPerson(c, s, tree, field, used, k) {
  const coef = c.fell;
  const v = treeVolume(s, tree);
  const constants = coef.constants[s === "other" ? "sugi" : s];
  // 方向未指定は、上方を360度のうち150度分とする。混在は上方の本数割合で加重平均。
  const upShare = field.direction === "uphill" ? 1 : field.direction === "downhill" ? 0
    : field.direction === "mixed" ? field.uphillShare : coef.standardUphillShare;
  const seconds = coef.a * tree.dbh ** coef.b + constants.downhill * (1 - upShare) + constants.uphill * upShare;
  const base = v * used * 3600 / (seconds * (1 + coef.other)) * hours * coef.workShare;
  const notes = inRange(tree.dbh, coef.range.dbh) ? [] : [{ id: "outOfRange", values: { formula: "fell", dbh: tree.dbh } }];
  return { base, daily: base * k, seconds, notes };
}

// 手造材（1人あたり、m³/人日）
export function handBuckPerPerson(c, s, tree, used, k) {
  const logVolume = treeVolume(s, tree) * used;
  const base = c.handBuck.a * logVolume ** c.handBuck.b;
  const notes = inRange(logVolume, c.handBuck.range.logVolume) ? [] :
    [{ id: "outOfRange", values: { formula: "handBuck", species: s, logVolume } }];
  return { base, daily: base * k, notes };
}

// プロセッサ（1台あたり、m³/台日）
export function processorDaily(c, type, s, tree, used, k) {
  const v = treeVolume(s, tree);
  const coef = c[type];
  const seconds = type === "processor-045" ? coef.base + coef.slope * (v - coef.pivot) + coef.extra : coef.slope * v + coef.intercept;
  const base = v * used * 3600 / seconds * hours;
  return { base, daily: base * k, seconds, notes: [] };
}

// グラップル直取り（1人・1台、m³/日）
export function directDaily(c, used, k) {
  const base = c.direct.standingHourly * hours * used;
  return { base, daily: base * k, notes: [] };
}

// 木寄せ（ウインチ）。2人以上は楢﨑ほかの併用区、1人は佐久2か入力した値。
export function winchDaily(c, workers, field, used, k) {
  if (workers >= 2) {
    const base = c.winchPair.hourly * hours;
    return { base, daily: base * k, source: "pair", notes: [] };
  }
  if (field.soloWinch?.source === "saku") {
    const base = c.winchSolo.standingHourly * hours * used;
    return { base, daily: base * k, source: "saku", notes: [] };
  }
  const value = field.soloWinch?.daily;
  if (!(value > 0) || !field.soloWinch?.evidence?.trim()) return null;
  return { base: value, daily: value * k, source: "input", notes: [] };
}

// フォワーダ（1台あたり、m³/台日）
export function forwarderCycle(c, type, distance, condition, load) {
  const coef = c.forwarder;
  const evidence = coef.conditions[condition];
  if (!evidence || !Object.hasOwn(coef.payloads, type)) return null;
  let speeds;
  let loading;
  let unloading;
  if (evidence.observed) {
    const o = evidence.observed;
    speeds = { empty: 3.6 * o.distance * o.trips / (o.seconds * o.shares.empty),
      loaded: 3.6 * o.distance * o.trips / (o.seconds * o.shares.loaded) };
    loading = o.seconds * o.shares.loading / o.volume;
    unloading = o.seconds * o.shares.unloading / o.volume;
  } else {
    ({ speeds, loading, unloading } = evidence);
  }
  const volume = load ?? coef.payloads[type] * coef.payloadShare / coef.density;
  const parts = {
    empty: 3.6 * distance / speeds.empty, loading: volume * loading,
    loaded: 3.6 * distance / speeds.loaded, unloading: volume * unloading,
  };
  const seconds = parts.empty + parts.loading + parts.loaded + parts.unloading;
  return { volume, parts, seconds, hourly: 3600 * volume / seconds };
}

export function forwarderDaily(c, type, distance, condition, load, k) {
  const cycle = forwarderCycle(c, type, distance, condition, load);
  if (!cycle) return null;
  const base = cycle.hourly * hours;
  const range = c.forwarder.conditions[condition].range?.distance;
  const notes = range && !inRange(distance, range) ? [{ id: "outOfRange", values: { formula: "forwarder", condition, distance } }] : [];
  return { base, daily: base * k, cycle, notes };
}

export function towerDaily(c, k) {
  const base = c.tower.hourly * hours;
  return { base, daily: base * k, notes: [] };
}

export function swingDaily(c, s, tree, used, k) {
  const base = c.swing.stemsPerTrip * treeVolume(s, tree) * used * 3600 * hours / c.swing.secondsPerTrip;
  return { base, daily: base * k, notes: [] };
}

export function stackDaily(c, k) {
  const base = c.stack.hourly * hours;
  return { base, daily: base * k, notes: [] };
}

export function roadDaily(c, k) {
  const base = c.road.metersPerDay;
  return { base, daily: base * k, notes: [] };
}

// 架線の索線数と架設・撤去（計算仕様 4章）
export function cableGeometry(c, type, field, area) {
  const width = 2 * (field.machineReach + field.fellReach);
  const lineArea = field.cableDistance * width / 10000;
  const f = c.setup[type];
  const hoursPerLine = (f.secondsPerMeter * field.cableDistance + f.seconds) / 3600;
  const lines = lineArea > 0 ? Math.ceil(area / lineArea - 1e-10) : 0;
  return { width, lineArea, hoursPerLine, lines, days: lines * hoursPerLine / hours };
}
