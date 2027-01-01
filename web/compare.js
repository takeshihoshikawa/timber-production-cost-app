// 比較の画面：シナリオを2つまで載せておく場所。ここでは値を直さない。
// 選んだ欄のまま左を A、右を B とし、差は A − B。中身の部品は、試算1つの結果と同じものに2つ渡す。

import { annualPanel, changedConditions, comparisonTable, costBreakdown } from "./answers.js";
import { computeRefs } from "./compute.js";
import { figuresView, resultHead, viewTabs } from "./figures.js";
import { partNames } from "./lists.js";
import { find } from "./objects.js";
import { esc, t } from "./text.js";

const sides = ["a", "b"];

// 結果の部品に渡す状態。片方だけ選んであるときは、その1つの結果を出す。変更前の値は試算のものなので出さない。
export function compareState(state) {
  const cols = state.saved.compare.map((id) => id && computeRefs(state.saved, find(state.saved, "scenario", id))).filter(Boolean);
  return { ...state, compare: true, cur: cols[0] ?? null, base: cols[1] ?? null, before: null };
}

// 選ぶ欄と、シナリオを開くリンクは別の部品にする。欄を触っただけで画面が移らないようにするため。
// 両方に同じシナリオを選べる。左右を入れ替える途中で止めないため
function picker(state, i) {
  const { saved } = state;
  const now = saved.compare[i] && find(saved, "scenario", saved.compare[i]);
  const side = t(`col.${sides[i]}`);
  const choices = saved.scenarios.map((s) => `<option value="${esc(s.id)}" ${s === now ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  return `<div><label for="compare-${sides[i]}"><span class="swatch ${i ? "sw-base" : "sw-cur"}"></span><b>${side}</b></label>
    <select id="compare-${sides[i]}" data-action="choose-compare" data-side="${i}" aria-label="${t("compare.choose", { side })}" ${saved.scenarios.length ? "" : "disabled"}>${now ? "" : `<option value="" selected disabled>${t("compare.blank")}</option>`}${choices}</select>
    ${now ? `<small>${esc(partNames(saved, now))}</small>
    <button type="button" class="link" data-action="open-object" data-kind="scenario" data-id="${esc(now.id)}">${esc(t("compare.open", { name: now.name }))}</button>` : ""}</div>`;
}

export function comparePage(original) {
  const state = compareState(original);
  const head = `<section class="panel compare-pick" aria-label="${t("object.compare")}">${sides.map((_, i) => picker(state, i)).join("")}</section>`;
  if (!state.cur) return `${head}<section class="panel"><p class="note no-result">${t(state.saved.scenarios.length ? "compare.none" : "compare.noScenario")}</p></section>`;
  // 計算できないときは、理由を比較表で出す
  const failed = [state.cur, state.base].some((c) => c && !c.result);
  if (failed) return [head, viewTabs(state), comparisonTable(state), ...(state.view === "tables" ? [changedConditions(state)] : [])].join("");
  const body = state.view === "tables" ? [comparisonTable(state), costBreakdown(state), changedConditions(state)] : [figuresView(state)];
  return [head, resultHead(state), viewTabs(state), ...body, annualPanel(state)].join("");
}
