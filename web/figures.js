// 「図の比較」の部品と、費目・工程を押すと浮いて出る内訳。
// 項目の並びは固定し、比べる内容が変わっても図の位置を変えない。差は A − B。

import { defaultMachines, rowOrder } from "../src/model/index.js";
import { differentConditions, miniAfter, notesBlock, stageFigure, workerFigure } from "./answers.js";
import { costBasis } from "./basis.js";
import { assetName, dots, esc, fmt, man, rowName, signed, speciesName, t, tenThousand } from "./text.js";

const result = (c) => c?.result?.district ?? null;
const pair = (state) => [result(state.cur), result(state.base)];

// 支出は費用と所有者返却金の合計。収入 − 支出 ＝ 利益になる（比較表の「費用」には所有者返却金を含めない）。
const spending = (r) => r.costs.total + r.money.owner;

export function summaryBar(state) {
  const [a, b] = pair(state);
  if (!a) return "";
  const card = (label, get, render, goodUp) => {
    const x = get(a);
    if (!b) return `<div><span>${label}</span><strong>${render(x)}</strong></div>`;
    const y = get(b);
    const d = x - y;
    const cls = Math.abs(d) < 1e-9 ? "" : (d > 0) === goodUp ? "pos" : "neg";
    return `<div><span>${label}</span><strong>${render(x)}<small>${t("fig.versus", { v: render(y) })}</small></strong><em class="${cls}">${t("fig.diff", { v: signed(d, render) })}</em></div>`;
  };
  return `<section class="panel summary order-summary" aria-label="${t("fig.summary")}">
    ${card(t("table.profit"), (r) => r.money.profit, man, true)}
    ${card(t("table.income"), (r) => r.money.sales + r.money.subsidy, man, true)}
    ${card(t("table.spending"), spending, man, false)}</section>`;
}

export function viewTabs(state) {
  return `<nav class="tabs order-tabs">${["figures", "tables"].map((v) => `<button type="button" data-action="view" data-view="${v}" aria-pressed="${(state.view ?? "figures") === v}">${t(`fig.tab.${v}`)}</button>`).join("")}</nav>`;
}

const amounts = {
  sales: (r) => r.money.sales, subsidy: (r) => r.money.subsidy,
  owner: (r) => r.money.owner,
};
export const costItems = ["sales", "subsidy", "labor", "depreciation", "repairWear", "fuel", "transport", "overhead", "delivery", "salesExpense", "owner"];
const income = ["sales", "subsidy"];
const amountOf = (r, id) => (amounts[id] ? amounts[id](r) : r.costs.byCategory[id]);
const itemName = (id) => t({ sales: "money.sales", subsidy: "money.subsidy", owner: "money.owner" }[id] ?? `cost.${id}`);

// 施業地などの条件の違いは、班の違いによる差と見分けられないので、結果のすぐ下に出す。わざと変えて比べる人もいるので、注意の色にはしない。長くなるときは先頭だけを書く。
const shownConditions = 5;
export function conditionBanner(state) {
  const items = differentConditions(state);
  if (!items.length) return "";
  const rest = items.length - shownConditions;
  const list = `${dots(items.slice(0, shownConditions).map(esc))}${rest > 0 ? t("fig.moreConditions", { n: rest }) : ""}`;
  return `<div class="banner plain order-diff" role="status">${t("fig.differentConditions", { list })} <a href="#changes">${t("fig.toConditions")}</a></div>`;
}

export const resultHead = (state) => `<div class="result-head">${summaryBar(state)}${conditionBanner(state)}</div>`;

// 収入を右、支出を左に、同じ縮尺で出す。B が無くても項目と並びは同じ。
export function moneyFigure(state) {
  const cols = pair(state).filter(Boolean);
  if (!cols.length) return "";
  const both = cols.length === 2;
  const most = (ids) => Math.max(1, ...ids.flatMap((id) => cols.map((r) => amountOf(r, id))));
  const left = most(costItems.filter((id) => !income.includes(id)));
  const scale = left + most(income);
  const zero = left / scale * 100;
  const rows = costItems.map((id) => {
    const from = income.includes(id) ? `left:${zero}%` : `right:${100 - zero}%`;
    const bars = cols.map((r, i) => `<span class="dbar ${i ? "base" : "cur"} ${both ? "" : "only"}" style="${from};width:${amountOf(r, id) / scale * 100}%"></span>`).join("");
    const amounts = cols.map((r, i) => (both && !i ? `<strong>${tenThousand(amountOf(r, id))}</strong>` : tenThousand(amountOf(r, id)))).join("<br>");
    return `<button type="button" class="drow" data-action="detail" data-kind="cost" data-id="${id}"><span>${itemName(id)}</span>
      <span class="dtrack" style="--zero:${zero}%">${bars}</span><span class="amt">${amounts}</span></button>`;
  }).join("");
  return `<section class="panel order-fig"><h2>${t("fig.money")}</h2>${rows}
    <p class="note">${t("fig.moneyNote")}</p></section>`;
}

// 初めに開くのは図なので、式の範囲外などの注意と、狭い画面の下に出す利益の変化は、比較表だけでなくここにも出す。
export function figuresView(state) {
  return `<div class="figs">${moneyFigure(state)}<div class="fig-days">${stageFigure(state)}${workerFigure(state)}</div>${notesBlock(state)}</div>${miniAfter(state)}`;
}

// ---- 内訳 ----

const typeOrder = Object.keys(defaultMachines);
const assetOrder = (x, y) => {
  const [a, i] = x.split(":");
  const [b, j] = y.split(":");
  return typeOrder.indexOf(a) - typeOrder.indexOf(b) || Number(i) - Number(j);
};

// 機械1台ごとの日数（作業した日数と待ちの日数）
export function machineDays(r) {
  const out = {};
  const of = (m) => (out[m] ??= { work: 0, wait: 0 });
  for (const row of r.rows) for (const m of row.machines) of(m).work += row.assetDays?.[m] ?? row.days;
  for (const [m, d] of Object.entries(r.costs.waiting.assets)) of(m).wait += d;
  return out;
}

const table = (head, rows) => `<div class="table-scroll"><table class="cmp even"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;

// 行ごとに A、B、差。値が無いシナリオは 0 とする。
// goodUp を渡すと、A に有利な差を緑、不利な差を赤にする（収入は多いほど、支出は少ないほど有利）。
function compareRows(state, lines, { goodUp = null } = {}) {
  const [a, b] = pair(state);
  const head = ["", t("col.a"), ...(b ? [t("col.b"), t("col.diff")] : [])];
  const rows = lines.map(([label, get, render = tenThousand, diff = true]) => {
    const x = get(a);
    const y = b ? get(b) : null;
    const cell = (v) => `<td${typeof v === "string" ? ' class="text"' : ""}>${v === null || v === undefined ? "—" : typeof v === "string" ? esc(v) : render(v)}</td>`;
    const d = diff && typeof x === "number" && typeof y === "number" ? x - y : null;
    const tone = goodUp === null || d === null || Math.abs(d) < 0.5 ? "" : (d > 0) === goodUp ? "pos" : "neg";
    return `<tr><th scope="row">${label}</th>${cell(x)}${b ? `${cell(y)}<td class="${tone}">${d === null ? "" : signed(d, render)}</td>` : ""}</tr>`;
  }).join("");
  return table(head, rows);
}

const part = (title, body) => `<div><h3>${title}</h3>${body}</div>`;
const grid = (...parts) => `<div class="detail-grid">${parts.join("")}</div>`;

function costDetail(state, id) {
  const [a, b] = pair(state);
  const all = [a, b].filter(Boolean);
  const money = (lines) => compareRows(state, lines, { goodUp: income.includes(id) });
  const total = `<p class="detail-total">${b ? t("fig.totalBoth", { name: itemName(id), a: man(amountOf(a, id)), b: man(amountOf(b, id)), diff: signed(amountOf(a, id) - amountOf(b, id), man) })
    : t("fig.value", { name: itemName(id), value: man(amountOf(a, id)) })}</p>`;
  const assets = [...new Set(all.flatMap((r) => Object.keys(machineDays(r))))].sort(assetOrder);
  const perAsset = (rate, waiting) => money(assets.map((m) => [assetName(m), (r) => {
    const d = machineDays(r)[m];
    return d ? (d.work + (waiting ? d.wait : 0)) * r.rates.machines[m.split(":")[0]][rate] : 0;
  }]));
  const dayRows = compareRows(state, assets.map((m) => [assetName(m), (r) => {
    const d = machineDays(r)[m];
    return d ? d.work + d.wait : 0;
  }, (v) => fmt(v, 1)]));
  if (id === "depreciation") {
    const waits = money(assets.map((m) => [assetName(m), (r) => (machineDays(r)[m]?.wait ?? 0) * r.rates.machines[m.split(":")[0]].daily]));
    return `${total}${grid(part(t("fig.byMachine"), perAsset("daily", true)), part(t("fig.waitOfWhich"), waits), part(t("fig.machineDays"), dayRows))}<p class="note">${t("fig.depreciationNote")}</p>`;
  }
  if (id === "fuel") return `${total}${grid(part(t("fig.byMachine"), perAsset("fuelPerDay", false)))}`;
  if (id === "repairWear") return `${total}${grid(part(t("fig.repairByMachine"), perAsset("repairPerDay", false)),
    part(t("fig.others"), money([[t("fig.wear"), (r) => r.costs.running.wear]])))}`;
  if (id === "labor") {
    // 作業者の番号はシナリオごとに振り直すので、番号どうしでは違う仕事の人を比べてしまう。工程で比べる。
    const stages = rowOrder.filter((s) => all.some((r) => r.costs.rows.some((x) => x.id === s)));
    const by = (key, ids) => money(ids.map((s) => [rowName(s), (r) => r.costs.rows.find((x) => x.id === s)?.[key] ?? 0]));
    const size = b ? t("fig.crewSizeBoth", { a: a.crew.workers.length, b: b.crew.workers.length }) : t("fig.crewSizeOne", { n: a.crew.workers.length });
    return `${total}<p>${size}</p>
      ${grid(part(t("fig.laborWork"), by("labor", stages)), part(t("fig.laborWait"), by("waitingLabor", stages.filter((s) => s !== "road"))))}
      <p class="note">${t("fig.laborWaitNote")}</p>`;
  }
  if (id === "overhead") {
    const rate = all.some((r) => r.costs.overhead.method === "rate");
    return `${total}${rate ? grid(compareRows(state, [[t("fig.direct"), (r) => r.costs.direct, man], [t("business.overheadRate"), (r) => (r.costs.overhead.rate ?? 0) * 100, (v) => t("unit.percent", { v: fmt(v, 1) })]]))
      : `${grid(compareRows(state, [[t("fig.personDays"), (r) => r.costs.personDays, (v) => fmt(v, 1)], [t("fig.managementPerDay"), (r) => r.rates.management, (v) => fmt(v)]]))}
      <p class="note">${t("fig.managementNote")}</p>`}`;
  }
  if (id === "transport") {
    const amount = (r, m) => r.costs.haul.items.find((x) => x.asset === m)?.amount ?? 0;
    const hauled = [...new Set(all.flatMap((r) => r.costs.haul.items.map((x) => x.asset)))].sort(assetOrder);
    return `${total}${grid(part(t("fig.byMachine"), money(hauled.map((m) => [assetName(m), (r) => amount(r, m)]))))}`;
  }
  // 間伐の分は材積と面積、作業道の分は開設延長で決まるので、分けて出す
  if (id === "subsidy") {
    const parts = [[t("subsidy.thinning"), (r) => r.subsidy.thinningAmount], [t("subsidy.road"), (r) => r.subsidy.roadAmount]];
    return `${total}${grid(money(parts))}`;
  }
  const volume = [t("fig.salesVolume"), (r) => r.volumes.salesVolume, (v) => fmt(v)];
  const unitPrice = [t("fig.unitPrice"), (r) => (r.volumes.salesVolume > 0 ? amountOf(r, id) / r.volumes.salesVolume : null), (v) => fmt(v)];
  return `${total}${grid(compareRows(state, ["owner", "delivery", "salesExpense"].includes(id) ? [unitPrice, volume] : [volume]))}`;
}

// 費目ごとに、前提の値を変えられる経営体の区分。生産物で変えられる費目は、生産物へのリンクにする
const settingsOf = { labor: "people", depreciation: "machines", repairWear: "machines", fuel: "machines", overhead: "overhead", salesExpense: "terms" };
const inSales = { sales: "sales", owner: "ownerPayment", delivery: "delivery" };

// 計算の過程。A と B を並べる。売上・補助金・所有者返却金には、過程の文が無い。
function basisFold(state, id) {
  const cols = pair(state).filter(Boolean).map((r, i) => part(t(i ? "col.b" : "col.a"), costBasis(r, id)));
  if (!costBasis(result(state.cur), id)) return "";
  return `<details class="basis" ${state.open.basis ? "open" : ""} data-open="basis"><summary>${t("fig.basis")}</summary>${grid(...cols)}</details>`;
}

// 延べ人日1人日あたりの量。兼務や2人での分担があると、日生産性（担当全員）だけでは作業の速さを比べられない。
export function perPersonDay(row) {
  if (!row || row.daily === undefined || row.daily === null || !(row.personDays > 0)) return null;
  return (row.id === "road" ? row.daily * row.days : row.volume) / row.personDays;
}

function stageDetail(state, id) {
  const row = (r) => r.rows.find((x) => x.id === id);
  const cost = (r) => r.costs.rows.find((x) => x.id === id);
  const daily = (r) => {
    const d = row(r)?.daily;
    if (d === undefined || d === null) return null;
    if (typeof d !== "object") return d;
    // 3つ目の樹種はスギと同じ値なので、並べるのはスギとヒノキだけ
    return Math.abs(d.sugi - d.hinoki) < 1e-9 ? d.sugi : dots(["sugi", "hinoki"].map((s) => `${speciesName(s)} ${fmt(d[s], 1)}`));
  };
  const tree = state.cur.input?.district;
  const treeB = state.base?.input?.district;
  const one = (v) => fmt(v, 1);
  const work = (r) => { const c = cost(r); return c ? c.labor + c.depreciation : 0; };
  const running = (r) => { const c = cost(r); return c ? c.repair + c.fuel + c.wear : 0; };
  const wait = (r) => { const c = cost(r); return c ? c.waitingLabor + c.waitingDepreciation : 0; };
  const size = (d) => (d ? t("changes.treeSize.value", { dbh: fmt(d.dbh, 1), height: fmt(d.height, 1) }) : "—");
  const unit = t(id === "road" ? "unit.mPerDay" : "unit.m3PerDay");
  const days1 = part(t("fig.stageDaysTitle"), compareRows(state, [
    [t("fig.daily", { unit }), daily, one],
    [t("fig.crew"), (r) => row(r)?.workers.length ?? 0, (v) => fmt(v)],
    [t("fig.stagePersonDays"), (r) => row(r)?.personDays ?? 0, one],
    [t(id === "road" ? "fig.perPersonRoad" : "fig.perPerson"), (r) => perPersonDay(row(r)), one],
    [t("fig.stageDays"), (r) => row(r)?.days ?? 0, one],
  ]));
  const costs = part(t("fig.stageBreakdown"), compareRows(state, [[t("fig.stageWork"), work], [t("fig.stageRunning"), running], [t("fig.stageWait"), wait],
    [t("fig.stageCost"), (r) => work(r) + running(r) + wait(r)]]));
  // 作業道開設の日数は木の大きさによらない
  const trees = id === "road" ? "" : part(t("fig.tree"), compareRows(state, [
    [t("changes.treeSize.label"), (r) => size(r === result(state.cur) ? tree : treeB)],
    [t("district.col.treeVolume"), (r) => state.treeVolume("sugi", r === result(state.cur) ? tree : treeB), (v) => fmt(v, 3)],
  ]));
  return `${grid(days1, costs, trees)}<p class="note">${t("fig.perPersonNote")} <a href="#sources/${id}">${t("system.formulaLink")}</a></p>`;
}

// 図の配置を動かさないように、内訳は図の上に浮かせて出す。閉じずに次を見られるように、上に費目と工程を並べる。
export function detailWindow(state) {
  const d = state.detail;
  if (!d || !result(state.cur)) return "";
  const stages = rowOrder.filter((id) => pair(state).some((r) => r?.rows.some((x) => x.id === id)));
  const items = pair(state)[1] ? costItems : costItems.filter((id) => !income.includes(id));
  const known = d.kind === "cost" ? costItems.includes(d.id) : rowOrder.includes(d.id);
  if (!known) return "";
  const title = d.kind === "cost" ? itemName(d.id) : rowName(d.id);
  const picks = (kind, ids, name) => ids.map((id) => `<button type="button" data-action="detail-pick" data-kind="${kind}" data-id="${id}" aria-pressed="${d.kind === kind && d.id === id}">${name(id)}</button>`).join("");
  return `<div class="overlay detail-overlay"><div class="overlay-box detail-box" role="dialog" aria-modal="true" aria-label="${esc(t("fig.detailTitle", { name: title }))}">
    <div class="panel-head"><h2>${t("fig.detailTitle", { name: esc(title) })}</h2><button type="button" data-action="close-detail">${t("fig.close")}</button></div>
    <nav class="detail-picks"><div><span>${t("fig.pickCost")}</span>${picks("cost", items, itemName)}</div><div><span>${t("fig.pickStage")}</span>${picks("stage", stages, rowName)}</div></nav>
    ${d.kind === "cost" ? costDetail(state, d.id) : stageDetail(state, d.id)}
    ${basisFold(state, d.kind === "cost" ? d.id : `stage-${d.id}`)}
    ${d.kind === "cost" && settingsOf[d.id] ? `<p class="note"><a href="#business/${settingsOf[d.id]}">${t("link.business")}</a></p>` : ""}${d.kind === "cost" && inSales[d.id] ? `<p class="note"><a href="#district/${inSales[d.id]}">${t("link.sales")}</a></p>` : ""}</div></div>`;
}
