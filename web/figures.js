// 「図で比べる」の部品と、費目・工程を押すと右に重ねて出す内訳。
// 項目の並びは固定し、比べる内容が変わっても図の位置を変えない。差は A − B。

import { defaultMachines, rowOrder } from "../src/model/index.js";
import { miniAfter, notesBlock, stageFigure, workerFigure } from "./answers.js";
import { assetName, days, dots, esc, fmt, man, manPlain, rowName, signed, speciesName, t, workerNo, yen } from "./text.js";

const result = (c) => c?.result?.district ?? null;
const pair = (state) => [result(state.cur), result(state.base)];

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
    ${card(t("table.holding"), (r) => r.hold.days, days, false)}
    ${card(t("table.cost"), (r) => r.costs.total, man, false)}</section>`;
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

// 2つあるときは、利益の差が費目ごとにいくら出たか（右が A に有利）。1つのときは、費用の費目ごとの額。
export function profitFigure(state) {
  const [a, b] = pair(state);
  if (!a) return "";
  const ids = b ? costItems : costItems.filter((id) => !income.includes(id));
  const value = (id) => (b ? (amountOf(a, id) - amountOf(b, id)) * (income.includes(id) ? 1 : -1) : amountOf(a, id));
  const max = Math.max(1, ...ids.map((id) => Math.abs(value(id))));
  const rows = ids.map((id) => {
    const v = value(id);
    const zero = Math.abs(v) < 0.5;
    const width = `${(Math.abs(v) / max) * (b ? 50 : 100)}%`;
    const bar = b ? `<span class="dbar ${v > 0 ? "up" : "down"}" style="${v > 0 ? "left" : "right"}:50%;width:${width}"></span>`
      : `<span class="dbar" style="left:0;width:${width}"></span>`;
    return `<button type="button" class="drow" data-action="detail" data-kind="cost" data-id="${id}"><span>${itemName(id)}</span>
      <span class="dtrack ${b ? "mid" : ""}">${zero ? "" : bar}</span><span class="amt ${b && !zero ? (v > 0 ? "pos" : "neg") : ""}">${b ? signed(v, manPlain) : manPlain(v)}</span></button>`;
  }).join("");
  return `<section class="panel order-fig"><h2>${b ? t("fig.profit") : t("fig.costs")}</h2>${rows}
    <p class="note">${b ? t("fig.profitNote") : t("fig.costsNote")}</p></section>`;
}

// 初めに開くのは図なので、式の範囲外などの注意と、狭い画面の下に出す利益の変化は、比較表だけでなくここにも出す。
export function figuresView(state) {
  return `<div class="figs">${profitFigure(state)}<div class="fig-days">${stageFigure(state)}${workerFigure(state)}</div>${notesBlock(state)}</div>${miniAfter(state)}`;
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

export function workerPersonDays(r) {
  const out = {};
  const of = (w) => (out[w] ??= { work: 0, wait: 0 });
  for (const row of r.rows) for (const w of row.workers) of(w).work += row.shares?.[w] ?? row.days;
  for (const [w, d] of Object.entries(r.costs.waiting.workers)) of(w).wait += d;
  return out;
}

const table = (head, rows) => `<div class="table-scroll"><table class="cmp"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;

// 行ごとに A、B、差。値が無いシナリオは 0 とする。
function compareRows(state, lines) {
  const [a, b] = pair(state);
  const head = ["", t("col.a"), ...(b ? [t("col.b"), t("col.diff")] : [])];
  const rows = lines.map(([label, get, render = manPlain, diff = true]) => {
    const x = get(a);
    const y = b ? get(b) : null;
    const cell = (v) => `<td>${v === null || v === undefined ? "—" : typeof v === "string" ? esc(v) : render(v)}</td>`;
    return `<tr><th scope="row">${label}</th>${cell(x)}${b ? `${cell(y)}<td>${diff && typeof x === "number" && typeof y === "number" ? signed(x - y, render) : ""}</td>` : ""}</tr>`;
  }).join("");
  return table(head, rows);
}

function costDetail(state, id) {
  const all = pair(state).filter(Boolean);
  const total = compareRows(state, [[itemName(id), (r) => amountOf(r, id), man]]);
  const assets = [...new Set(all.flatMap((r) => Object.keys(machineDays(r))))].sort(assetOrder);
  const perAsset = (rate, waiting) => compareRows(state, assets.map((m) => [assetName(m), (r) => {
    const d = machineDays(r)[m];
    return d ? (d.work + (waiting ? d.wait : 0)) * r.rates.machines[m.split(":")[0]][rate] : 0;
  }]));
  const dayRows = compareRows(state, assets.map((m) => [assetName(m), (r) => {
    const d = machineDays(r)[m];
    return d ? d.work + d.wait : 0;
  }, (v) => fmt(v, 1)]));
  if (id === "depreciation") return `${total}<h3>${t("fig.byMachine")}</h3>${perAsset("daily", true)}<h3>${t("fig.machineDays")}</h3>${dayRows}<p class="note">${t("fig.depreciationNote")}</p>`;
  if (id === "fuel") return `${total}<h3>${t("fig.byMachine")}</h3>${perAsset("fuelPerDay", false)}`;
  if (id === "repairWear") return `${total}<h3>${t("fig.repairByMachine")}</h3>${perAsset("repairPerDay", false)}
    <h3>${t("fig.others")}</h3>${compareRows(state, [[t("fig.wear"), (r) => r.costs.running.wear]])}`;
  if (id === "labor") {
    const workers = [...new Set(all.flatMap((r) => Object.keys(workerPersonDays(r))))].sort();
    const money = (r, w) => { const d = workerPersonDays(r)[w]; return d ? (d.work + d.wait) * r.rates.labor : 0; };
    return `${total}<h3>${t("fig.byWorker")}</h3>${compareRows(state, workers.map((w) => [t("worker", { worker: workerNo(w) }), (r) => money(r, w)]))}
      <h3>${t("fig.ofWaiting")}</h3>${compareRows(state, [[t("cost.waiting"), (r) => r.costs.waiting.labor]])}`;
  }
  if (id === "overhead") {
    return `${total}${compareRows(state, [[t("fig.personDays"), (r) => r.costs.personDays, (v) => fmt(v, 1)]])}`;
  }
  if (id === "transport") {
    const amount = (r, m) => r.costs.haul.items.find((x) => x.asset === m)?.amount ?? 0;
    const hauled = [...new Set(all.flatMap((r) => r.costs.haul.items.map((x) => x.asset)))].sort(assetOrder);
    return `${total}<h3>${t("fig.byMachine")}</h3>${compareRows(state, hauled.map((m) => [assetName(m), (r) => amount(r, m)]))}`;
  }
  return `${total}${compareRows(state, [[t("table.salesVolume"), (r) => r.volumes.salesVolume, (v) => fmt(v)]])}`;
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
  const part = (title, lines) => `<h3>${title}</h3>${compareRows(state, lines)}`;
  return compareRows(state, [[t("fig.stageCost"), (r) => work(r) + running(r) + wait(r), man]])
    + part(t("fig.stageBreakdown"), [[t("fig.stageWork"), work], [t("fig.stageRunning"), running], [t("fig.stageWait"), wait]])
    + part(t("fig.stageDaysTitle"), [
      [t("fig.daily"), daily, one],
      [t("fig.crew"), (r) => row(r)?.workers.length ?? 0, (v) => fmt(v)],
      [t("fig.stageDays"), (r) => row(r)?.days ?? 0, one],
    ])
    + part(t("fig.tree"), [
      [t("changes.treeSize.label"), (r) => size(r === result(state.cur) ? tree : treeB)],
      [t("district.col.treeVolume"), (r) => state.treeVolume("sugi", r === result(state.cur) ? tree : treeB), (v) => fmt(v, 3)],
    ])
    + `<p class="note"><a href="#sources/${id}">${t("system.formulaLink")}</a></p>`;
}

export function detailDrawer(state) {
  const d = state.detail;
  if (!d || !result(state.cur)) return "";
  const known = d.kind === "cost" ? costItems.includes(d.id) : rowOrder.includes(d.id);
  if (!known) return "";
  const title = d.kind === "cost" ? itemName(d.id) : rowName(d.id);
  return `<aside class="drawer" role="dialog" aria-label="${esc(t("fig.detailTitle", { name: title }))}">
    <div class="panel-head"><h2>${t("fig.detailTitle", { name: esc(title) })}</h2><button type="button" data-action="close-detail">${t("fig.close")}</button></div>
    ${d.kind === "cost" ? costDetail(state, d.id) : stageDetail(state, d.id)}</aside>`;
}
