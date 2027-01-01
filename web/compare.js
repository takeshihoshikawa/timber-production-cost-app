// 比較の画面：シナリオを2つまで載せておく場所。ここでは値を直さない。
// 選んだ欄のまま左を A、右を B とし、差は A − B。中身の部品は、試算1つの結果と同じものに2つ渡す。

import { annualFigure, annualTables, changedConditions, comparisonTable, costBreakdown } from "./answers.js";
import { computeRefs } from "./compute.js";
import { conditionBanner, figuresView, summaryBar } from "./figures.js";
import { partNames } from "./lists.js";
import { find } from "./objects.js";
import { esc, t } from "./text.js";

const sides = ["a", "b"];

// 結果の部品に渡す状態。片方だけ選んであるときは、その1つの結果を出す。変更前の値は試算のものなので出さない。
export function compareState(state) {
  const cols = state.saved.compare.map((id) => id && computeRefs(state.saved, find(state.saved, "scenario", id))).filter(Boolean);
  return { ...state, compare: true, cur: cols[0] ?? null, base: cols[1] ?? null, before: null };
}

// 下の図の左右の分割と対応して見えないように、A と B は上下に並べる。
// 両方に同じシナリオを選べる。左右を入れ替える途中で止めないため
function picker(state, i) {
  const { saved } = state;
  const now = saved.compare[i] && find(saved, "scenario", saved.compare[i]);
  const side = t(`col.${sides[i]}`);
  const choices = saved.scenarios.map((s) => `<option value="${esc(s.id)}" ${s === now ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  return `<div><label for="compare-${sides[i]}"><span class="swatch ${i ? "sw-base" : "sw-cur"}"></span><b>${side}</b></label>
    <select id="compare-${sides[i]}" data-action="choose-compare" data-side="${i}" aria-label="${t("compare.choose", { side })}" ${saved.scenarios.length ? "" : "disabled"}>${now ? "" : `<option value="" selected disabled>${t("compare.blank")}</option>`}${choices}</select>
    ${now ? `<small>${esc(partNames(saved, now))}</small>` : ""}</div>`;
}

export function comparePage(original) {
  const state = compareState(original);
  const head = `<section class="panel compare-pick" aria-label="${t("object.compare")}">${sides.map((_, i) => picker(state, i)).join("")}</section>`;
  if (!state.cur) return `${head}<section class="panel"><p class="note no-result">${t(state.saved.scenarios.length ? "compare.none" : "compare.noScenario")}</p></section>`;
  // 計算できないときは、理由を比較表で出す
  if ([state.cur, state.base].some((c) => c && !c.result)) return [head, comparisonTable(state), changedConditions(state)].join("");
  const now = state.compareTab ?? "site";
  const tabs = `<nav class="tabs">${["site", "year"].map((id) => `<button type="button" data-action="compare-tab" data-view="${id}" aria-pressed="${now === id}">${t(`compare.tab.${id}`)}</button>`).join("")}</nav>`;
  // 図と数値までタブにすると2段になるので、数値は図の下に畳む
  const [figure, tables] = now === "year" ? [annualFigure(state), annualTables(state)]
    : [summaryBar(state) + figuresView(state), comparisonTable(state) + costBreakdown(state) + changedConditions(state)];
  return `${head}${conditionBanner(state)}${tabs}${figure}<details class="compare-tables" ${state.open.tables ? "open" : ""} data-open="tables"><summary>${t("fig.tab.tables")}</summary>
    ${tables}</details>`;
}
