// 右の答え。部品ごとに独立した関数にし、並びに依存させない（画面の並びを変えるとき、部品の置き場所を替えるだけで済むように）。
// 丸めは表示にだけ掛け、差は丸める前の値から求める。
// 2つのシナリオは シナリオA（編集中、state.cur）・シナリオB（state.base）と呼び、どの欄も シナリオA → シナリオB の順に並べる。差は A − B。

import { crewTypes, grades, rowOrder, species, workerRoles } from "../src/model/index.js";
import { fieldLabel, shortageText } from "./inputs.js";
import {
  assetName, commas, crewTypeName, days, dots, esc, fmt, guide, machineName, man, manPlain, message, rowName, signed, speciesName, t, workerNo, yen,
} from "./text.js";
import { full, isExamplePlan } from "./store.js";

// 狭い画面では答えが入力の下に長く続くので、欄を見出しと1行の要約だけにして、押すと開く。比べるシナリオと比較表は比べる中心なので畳まない。
function fold(state, key, cls, title, summary, body) {
  if (!state.narrow) return `<section class="panel ${cls}"><h2>${title}</h2>${body}</section>`;
  return `<details class="panel ${cls}" ${state.open[key] ? "open" : ""} data-open="${key}"><summary>${title} <small>${summary}</small></summary>${body}</details>`;
}

const diffCell = (a, b, render, goodUp = true) => {
  if (a === null || b === null || a === undefined || b === undefined) return `<td></td>`;
  const d = b - a;
  const cls = Math.abs(d) < 1e-9 ? "" : (d > 0) === goodUp ? "pos" : "neg";
  return `<td class="${cls}">${signed(d, render)}</td>`;
};
const directionIds = ["standard", "downhill", "uphill", "mixed"];
const directionName = (id) => (directionIds.includes(id) ? t(`direction.${id}`) : id);
const conditionName = (id) => (id === "nagano" || id === "mie" ? t(`forwarderCondition.${id}`) : id);
const m3 = (v) => t("unit.m3Value", { v: fmt(v) });
const perM3 = (v) => t("unit.yenPerM3Value", { v: fmt(v) });
const perYear = (v) => t("unit.m3PerYearValue", { v: fmt(v) });

export function compareHead(state) {
  const all = full(state.saved).plans;
  const saved = all.filter((p) => !isExamplePlan(p.id));
  const ex = all.filter((p) => isExamplePlan(p.id));
  const options = (selected, exclude) => {
    const group = (label, list) => list.length ? `<optgroup label="${esc(label)}">${list.filter((p) => p.id !== exclude)
      .map((p) => `<option value="${esc(p.id)}" ${p.id === selected ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</optgroup>` : "";
    const vehicle = ex.filter((p) => crewTypes[p.crewTypeId]?.system === "vehicle");
    const cable = ex.filter((p) => crewTypes[p.crewTypeId]?.system === "cable");
    return group(t("compare.saved"), saved) + group(t("compare.exampleVehicle"), vehicle) + group(t("compare.exampleCable"), cable);
  };
  const { baseId, planId } = state.saved.selection;
  const baseSelect = `<select id="base-select" data-action="select-base" aria-label="${t("compare.base")}">
    <option value="" ${baseId ? "" : "selected"}>${t("none")}</option>${options(baseId, planId)}</select>`;
  const prompt = baseId ? "" : `<div class="compare-prompt"><p>${t("compare.prompt")}</p>
    <select data-action="select-base" aria-label="${t("compare.chooseBase")}"><option value="" selected>${t("compare.chooseBase")}</option>${options(null, planId)}</select></div>`;
  return `<section class="panel order-compare" aria-labelledby="compare-h"><h2 id="compare-h">${t("compare.title")}</h2>
    <div class="compare-head">
      <label for="plan-select"><span class="swatch sw-cur"></span>${t("compare.current")}</label>
      <select id="plan-select" data-action="select-plan" aria-label="${t("compare.current")}">${options(planId, baseId)}</select>
      <label for="base-select"><span class="swatch sw-base"></span>${t("compare.base")}</label>${baseSelect}
    </div>${prompt}
    <div class="compare-actions">
      <button type="button" class="primary" data-action="duplicate">${t("compare.duplicate")}</button>
      <button type="button" data-action="swap" ${baseId ? "" : "disabled"}>${t("compare.swap")}</button>
      <a href="#plans">${t("plans.title")}</a>
    </div>${guide(t("guide.compare"))}</section>`;
}

// 別の欄は置かず、比較表と年間の経営の値の下に、直前の入力で変わる前の値を小さく添える。
const beforeNote = (prev, now, render) => (prev === null || prev === undefined || now === null || now === undefined || Math.abs(prev - now) < 1e-6
  ? "" : `<br><small class="before">${t("before.value", { v: render(prev) })}</small>`);

// 狭い画面では答えが入力から遠いので、入力の近くにシナリオAの利益を出す
function miniAfter(state) {
  const b = state.before;
  const now = state.cur?.result?.district.money.profit;
  if (!b || b.a.profit === null || now === undefined || Math.abs(b.a.profit - now) < 1e-6) return "";
  return `<div class="mini-after" aria-hidden="true">${t("before.mini", { from: man(b.a.profit), to: man(now) })}</div>`;
}

function bottleneckText(r) {
  const h = r.district.hold;
  return commas(h.bottlenecks.map((b) => b.kind === "stage" ? t("bottleneck.stage", { row: rowName(b.id), days: days(b.days) })
    : b.kind === "worker" ? t("bottleneck.worker", { worker: workerNo(b.id), rows: dots(b.rows.map(rowName)), days: days(b.days) })
      : t("bottleneck.machine", { machine: assetName(b.id), rows: dots(b.rows.map(rowName)), days: days(b.days) }))) || "—";
}

function bottleneckPair(r) {
  const h = r.district.hold;
  if (!h.days) return "—";
  const dayOf = (id) => r.district.rows.find((x) => x.id === id)?.days ?? 0;
  const roleOf = (w) => r.district.rows.filter((x) => x.id !== "road" && x.workers.includes(w)).map((x) => rowName(x.id));
  const stage = commas(h.stageBottlenecks.map((id) => t("bottleneck.stage", { row: rowName(id), days: days(dayOf(id)) })));
  const workers = commas(h.workerBottlenecks.map((w) => t("bottleneck.worker", { worker: workerNo(w), rows: dots(roleOf(w)), days: days(h.workerDays[w]) })));
  const parts = [t("bottleneck.stagePart", { v: stage }), t("bottleneck.workerPart", { v: workers })];
  if (h.heldBy === "machine") parts.push(t("bottleneck.machinePart", { v: bottleneckText(r) }));
  return parts.join(t("list.slash"));
}

export function comparisonTable(state) {
  const cols = [state.cur, state.base].filter(Boolean);
  const hasBase = Boolean(state.base);
  const head = `<tr><th></th><th><span class="swatch sw-cur"></span>${t("col.a")}</th>
    ${hasBase ? `<th><span class="swatch sw-base"></span>${t("col.b")}</th>` : ""}${hasBase ? `<th>${t("col.diff")}<br><small>${t("table.diffNote")}</small></th>` : ""}</tr>`;
  const prev = state.before; // 直前の入力で変わる前の値（なければ null）
  const errorText = (c) => c.result ? null : (c.errors.length ? c.errors : [{ id: "planMissing", values: {} }]).map((e) => message(e, (path) => fieldLabel(path, state.saved))).join(" ");
  if (cols.some((c) => !c.result)) {
    const cells = cols.map((c) => c.result ? `<td>${t("table.calculated")}</td>` : `<td class="stopped" role="alert">${esc(errorText(c))}</td>`).join("");
    return `<section class="panel order-table"><h2>${t("table.title")}</h2><div class="table-scroll"><table class="cmp"><thead>${head}</thead>
      <tbody><tr><th>${t("table.calculation")}</th>${cells}${hasBase ? "<td></td>" : ""}</tr></tbody></table></div></section>`;
  }
  const v = (c, pick) => pick(c.result);
  const line = (label, pick, render, { op = "", goodUp = true, diff = true, cls = "", key = null } = {}) => {
    const values = cols.map((c) => v(c, pick));
    const before = key && prev ? [prev.a[key], prev.b[key]] : [];
    const cells = values.map((x, i) => `<td>${x === null || x === undefined ? "—" : render(x)}${beforeNote(before[i], x, render)}</td>`).join("");
    const prevDiff = before.length === 2 && before[0] !== null && before[1] !== null ? before[0] - before[1] : null;
    const nowDiff = values[0] === null || values[1] === null || values[1] === undefined ? null : values[0] - values[1];
    const d = hasBase && diff ? diffCell(values[1], values[0], render, goodUp).replace("</td>", `${beforeNote(prevDiff, nowDiff, (x) => signed(x, render))}</td>`) : hasBase ? "<td></td>" : "";
    return `<tr class="${cls}"><th scope="row"><span class="op">${op}</span>${label}</th>${cells}${d}</tr>`;
  };
  const money = (c) => c.district.money;
  const short = cols.map((c) => c.result.annual.shortages);
  const shortRow = short.some((s) => s.length) ? `<tr><th scope="row">${t("table.shortages")}</th>${short.map((s) => `<td class="err">${s.length ? commas(s.map(shortageText)) : "—"}</td>`).join("")}${hasBase ? "<td></td>" : ""}</tr>` : "";
  const bn = cols.map((c) => bottleneckPair(c.result));
  const bnRow = `<tr><th scope="row">${t("table.bottleneck")}</th>${bn.map((x) => `<td class="wrap">${esc(x)}</td>`).join("")}${hasBase ? `<td>${bn[0] === bn[1] ? t("table.same") : t("table.changed")}</td>` : ""}</tr>`;
  const subsidyZero = cols.every((c) => (c.result.district.subsidy.amount ?? 0) === 0);
  const rows = [
    line(t("table.holding"), (r) => r.district.hold.days, (x) => days(x), { goodUp: false }),
    shortRow, bnRow,
    line(t("table.salesVolume"), (r) => r.district.volumes.salesVolume, m3),
    line(t("money.sales"), (r) => money(r).sales, man, { op: t("op.plus") }),
    line(`${t("money.subsidy")}${subsidyZero ? t("table.noSubsidy") : ""}`, (r) => money(r).subsidy, man, { op: t("op.plus") }),
    line(t("table.cost"), (r) => r.district.costs.total, man, { op: t("op.minus"), goodUp: false }),
    line(t("money.owner"), (r) => money(r).owner, man, { op: t("op.minus"), goodUp: false }),
    line(t("table.profit"), (r) => money(r).profit, man, { op: t("op.equals"), cls: "profit", key: "profit" }),
    line(t("table.costPerM3"), (r) => money(r).costPerM3, (x) => yen(x), { goodUp: false }),
    `<tr class="sub"><th colspan="${hasBase ? 4 : 2}">${t("table.annual")}</th></tr>`,
    line(t("table.teams"), (r) => r.annual.teams, (x) => t("unit.teams", { v: fmt(x) })),
    line(t("table.capacity"), (r) => r.annual.capacity, perYear, { key: "capacity" }),
    line(t("table.required"), (r) => r.annual.required?.volume ?? null, perYear, { goodUp: false, key: "required" }),
  ].join("");
  const reason = [...new Set(cols.map((c) => c.result.annual.requiredReason).filter(Boolean))];
  return `<section class="panel order-table" aria-labelledby="table-h"><h2 id="table-h">${t("table.title")}</h2>
    <div class="table-scroll"><table class="cmp"><thead>${head}</thead><tbody>${rows}</tbody></table></div>
    ${reason.length ? `<p class="note">${t("table.requiredReason", { reasons: reason.map((r) => t(`required.${r}`)).join(t("list.slash")) })}</p>` : ""}
    ${hasBase ? guide(t("guide.table")) : ""}
    ${prev && rows.includes('class="before"') ? guide(t("table.beforeNote")) : ""}
    ${notesBlock(state)}
  </section>${miniAfter(state)}`;
}

function notesBlock(state) {
  const notes = [state.cur, state.base].filter(Boolean).flatMap((c) => c.notes ?? []);
  const unique = [...new Set(notes.map((n) => message(n)))];
  return unique.length ? `<ul class="notes">${unique.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "";
}

// 符号つきの金額に付ける色の class。丸めて 0 になるときは付けない。
const tone = (value) => (Math.abs(value) < 0.5 ? "" : value > 0 ? "pos" : "neg");

export function profitChain(state) {
  if (!state.base?.result || !state.cur?.result) return "";
  const a = state.base.result.district;
  const b = state.cur.result.district;
  const ca = a.costs.byCategory;
  const cb = b.costs.byCategory;
  // 「うち」の行は、すぐ上の人件費・償却費に含まれる額で、利益の差には足さない。
  const wa = a.costs.waiting;
  const wb = b.costs.waiting;
  const steps = [
    ["money.sales", b.money.sales - a.money.sales, "sales"], ["money.subsidy", b.money.subsidy - a.money.subsidy, "subsidy"],
    ["cost.labor", -(cb.labor - ca.labor), "labor"], ["cost.waiting", -(wb.labor - wa.labor), "labor", "sub"],
    ["cost.depreciation", -(cb.depreciation - ca.depreciation), "depreciation"], ["cost.waiting", -(wb.machines - wa.machines), "depreciation", "sub"], ...["repairSupplies", "fuel", "transport"].map((id) => [`chain.${id}`, -(cb[id] - ca[id]), id]),
    ["cost.overhead", -(cb.overhead - ca.overhead), "overhead"], ["cost.delivery", -(cb.delivery - ca.delivery), "delivery"], ["cost.salesExpense", -(cb.salesExpense - ca.salesExpense), "salesExpense"],
    ["money.owner", -(b.money.owner - a.money.owner), "owner"],
  ];
  const body = steps.map(([key, value, id, sub]) => (sub
    ? `<tr class="sub"><th scope="row">${t(key)}</th><td>${t("cost.subValue", { value: signed(value, manPlain) })}</td></tr>`
    : `<tr><th scope="row"><a href="#cost-${id}">${t(key)}</a></th>
    <td class="${tone(value)}">${signed(value, manPlain)}</td></tr>`)).join("");
  return fold(state, "chain", "order-chain", t("chain.title"), t("chain.summary", { diff: signed(b.money.profit - a.money.profit, manPlain) }), `
    <table class="chain"><tbody>
      ${body}
      <tr class="end"><th scope="row">${t("chain.total")}</th><td class="${tone(b.money.profit - a.money.profit)}">${signed(b.money.profit - a.money.profit, manPlain)}</td></tr>
    </tbody></table>
    ${guide(t("chain.note"))}`);
}

function districtFacts(c) {
  const d = c.input?.district;
  if (!d) return [];
  const facts = [];
  facts.push([t("district.standingTotal"), m3(d.standingTotal), "district"],
    [t("changes.treeSize.label"), t("changes.treeSize.value", { dbh: fmt(d.dbh, 1), height: fmt(d.height, 1) }), "district"],
    [t("district.sugiShare"), t("unit.percentValue", { v: fmt(d.sugiShare) }), "district"]);
  facts.push([t("district.distance"), t("unit.mValue", { v: fmt(d.distance) }), "district"],
    [t("district.roadLength"), t("unit.mValue", { v: fmt(d.roadLength) }), "district"],
    [t("district.area"), d.area === null ? t("changes.areaBlank") : t("unit.haValue", { v: fmt(d.area, 1) }), "district"]);
  const raw = c.district.species ?? {};
  for (const s of species) {
    const sp = speciesName(s);
    facts.push([t("changes.ratiosOf", { species: sp }), grades.map((g) => fmt(d.species[s].ratios[g] * 100)).join(":"), "sales"]);
    for (const g of grades) {
      const given = raw[s]?.prices?.[g];
      facts.push([t("changes.priceOf", { species: sp, g }), given === null || given === undefined
        ? t("changes.businessPrice", { price: fmt(d.species[s].prices[g]) }) : perM3(given), "sales"]);
    }
  }
  const sub = d.subsidy;
  const checked = (value) => (value ? t("changes.eligible") : t("changes.unchecked"));
  facts.push([t("subsidy.title"), t("changes.subsidy", {
    method: t(`subsidyMethod.${sub.thinning}`), age: sub.age ?? t("changes.noAge"), thinning: checked(sub.thinningEligible), road: checked(sub.roadEligible),
  }), "subsidy"]);
  const f = d.field;
  facts.push([t("system.direction"), directionName(f.direction), "system"], [t("system.winchShare"), `${fmt(f.winchShare * 100)}%`, "system"],
    [t("system.forwarderCondition"), conditionName(f.forwarderCondition), "system"],
    [t("system.forwarderLoad"), f.forwarderLoad === null ? t("changes.blank") : t("unit.m3Value", { v: fmt(f.forwarderLoad, 2) }), "system"]);
  return facts;
}

export function changedConditions(state) {
  if (!state.base) return "";
  const a = state.base;
  const b = state.cur;
  const items = [];
  const other = a.plan.districtId !== b.plan.districtId
    ? `<p class="changes-warn">${t("changes.otherDistrict", { a: esc(b.district?.name), b: esc(a.district?.name) })}</p>` : "";
  const fa = Object.fromEntries(districtFacts(a).map(([k, v, g]) => [k, [v, g]]));
  const fb = districtFacts(b);
  const groups = { district: t("district.conditions"), crew: t("crew.title"), sales: t("sales.title"), subsidy: t("subsidy.title"), system: t("sources.system") };
  const changed = { district: [], crew: [], sales: [], subsidy: [], system: [] };
  for (const [k, v, g] of fb) if (fa[k] && fa[k][0] !== v) changed[g].push([k, fa[k][0], v]);
  if (a.plan.crewTypeId !== b.plan.crewTypeId) changed.crew.push([t("crew.type"), crewTypeName(a.plan.crewTypeId), crewTypeName(b.plan.crewTypeId)]);
  const crewA = new Set(a.plan.rows.flatMap((r) => r.workers)).size;
  const crewB = new Set(b.plan.rows.flatMap((r) => r.workers)).size;
  const workers = [...new Set([...a.plan.rows, ...b.plan.rows].flatMap((r) => r.workers))].sort();
  for (const w of workers) {
    const of = (p) => dots(rowOrder.filter((id) => p.rows.find((r) => r.id === id)?.workers.includes(w)).map(rowName)) || t("none");
    if (of(a.plan) !== of(b.plan)) changed.crew.push([t("changes.workerOf", { worker: workerNo(w) }), of(a.plan), of(b.plan)]);
  }
  if (crewA !== crewB) changed.crew.push([t("changes.crewSize"), t("unit.persons", { n: crewA }), t("unit.persons", { n: crewB })]);
  for (const id of rowOrder) {
    const m = (p) => dots(p.rows.find((r) => r.id === id)?.machines.map(assetName) ?? []) || t("none");
    if (m(a.plan) !== m(b.plan)) changed.system.push([t("changes.machinesOf", { row: rowName(id) }), m(a.plan), m(b.plan)]);
  }
  const avg = (c) => (c.result?.district.volumes.salesVolume ? c.result.district.volumes.sales / c.result.district.volumes.salesVolume : null);
  if (changed.sales.length && avg(a) !== null && avg(b) !== null && Math.abs(avg(a) - avg(b)) > 1e-9) changed.sales.push([t("changes.averagePrice"), perM3(avg(a)), perM3(avg(b))]);
  for (const [g, list] of Object.entries(changed)) {
    if (!list.length) continue;
    const target = g === "system" ? "#system" : `#district/${g === "district" ? "conditions" : g}`;
    items.push(`<tr class="group"><th colspan="3">${groups[g]}</th></tr>`);
    // x はシナリオB、y はシナリオA の値。列はシナリオA、シナリオB の順
    for (const [k, x, y] of list) items.push(`<tr><th><a href="${target}">${esc(k)}</a></th><td>${esc(y)}</td><td>${esc(x)}</td></tr>`);
  }
  const head = `<thead><tr><th>${t("changes.item")}</th><th>${t("col.a")}</th><th>${t("col.b")}</th></tr></thead>`;
  const table = items.length ? `<div class="table-scroll"><table class="changes">${head}<tbody>${items.join("")}</tbody></table></div>` : "";
  const count = Object.values(changed).reduce((n, list) => n + list.length, 0) + (other ? 1 : 0);
  return fold(state, "changes", "order-changes", t("changes.title"), count ? t("changes.summary", { n: count }) : t("changes.summarySame"), `
    ${items.length || other ? guide(t("guide.changes")) : ""}
    ${other}${table || (other ? "" : `<p class="note">${t("changes.same")}</p>`)}`);
}

export function stageDays(state) {
  const cols = [state.cur, state.base].filter((c) => c?.result);
  if (!cols.length) return "";
  const max = Math.max(1, ...cols.map((c) => c.result.district.hold.days), ...cols.map((c) => c.result.district.road.days));
  const cls = (c) => (c === state.base ? "base" : "cur");
  const pct = (x) => `${(x / max) * 100}%`;
  const both = cols.length === 2;
  const bar = (c, value, cls, bn) => `<span class="bar ${cls} ${both ? "" : "only"}${bn ? " bn" : ""}" style="width:${pct(value)}"${bn ? ` title="${t("gantt.bottleneck", { name: c === state.cur ? t("col.a") : t("col.b") })}"` : ""}></span>`;
  const lines = (c, cls) => `<span class="vline ${cls}" style="left:${pct(c.result.district.hold.days)}"></span>`;
  // 工程別は工程のボトルネック、作業者別は作業者のボトルネック、兼用の機械は拘束日数を決めたときに色を付ける
  const mark = (c, kind, id) => {
    const h = c.result.district.hold;
    if (kind === "stage") return h.stageBottlenecks.includes(id);
    if (kind === "worker") return h.workerBottlenecks.includes(id);
    return h.bottlenecks.some((b) => b.kind === kind && b.id === id);
  };
  // extra は行の名前の下に足す HTML（作業者の受け持つ工程）。
  const row = (label, get, kind, id, extra = "") => {
    const values = cols.map((c) => get(c));
    if (values.every((v) => !v)) return "";
    const bars = cols.map((c, i) => (values[i] ? bar(c, values[i], cls(c), mark(c, kind, id)) : "")).join("");
    const vlines = cols.map((c) => lines(c, cls(c))).join("");
    // 日数は棒と同じ並び（上段がシナリオB、下段がシナリオA）で書く
    const order = cols.map((c, i) => i).sort((i, j) => (cls(cols[i]) === "base" ? -1 : 0) - (cls(cols[j]) === "base" ? -1 : 0));
    const nums = order.map((i) => (both && cls(cols[i]) === "cur" ? `<strong>${fmt(values[i] ?? 0, 1)}</strong>` : fmt(values[i] ?? 0, 1))).join("<br>");
    return `<div class="label">${esc(label)}${extra}</div><div class="track">${vlines}${bars}</div><div class="days">${nums}</div>`;
  };
  const stageIds = rowOrder.filter((id) => id !== "road" && cols.some((c) => c.result.district.rows.some((r) => r.id === id)));
  const workerIds = [...new Set(cols.flatMap((c) => Object.keys(c.result.district.hold.workerDays)))].sort();
  // 行の名前の下に、その番号の人が受け持つ工程を出す。番号はシナリオごとに振り直すので、2つのシナリオで違えば両方を書く。
  // 拘束に含めない作業道開設は書かない。
  const rolesOf = (c, w) => dots((workerRoles(c.plan, { road: false }).find((x) => x.worker === w)?.rows ?? []).map(rowName)) || t("none");
  const roles = (w) => {
    const [a, b] = cols.map((c) => rolesOf(c, w));
    const text = both && a !== b ? t("gantt.workerRoles", { a, b }) : a;
    return `<span class="roles">${esc(text)}</span>`;
  };
  const shared = [...new Set(cols.flatMap((c) => c.result.district.rows.filter((r) => r.id !== "road")
    .flatMap((r) => r.machines).filter((m, _, all) => all.filter((x) => x === m).length > 1)))].sort();
  const dayOf = (c, id) => c.result.district.rows.find((r) => r.id === id)?.days ?? 0;
  const html = [
    `<div class="sep first">${t("gantt.stages")}</div>`,
    ...stageIds.map((id) => row(rowName(id), (c) => dayOf(c, id), "stage", id)),
    `<div class="sep">${t("gantt.workers")}</div>`,
    ...workerIds.map((w) => row(t("worker", { worker: workerNo(w) }), (c) => c.result.district.hold.workerDays[w] ?? 0, "worker", w, roles(w))),
    ...(shared.length ? [`<div class="sep">${t("gantt.sharedMachines")}</div>`, ...shared.map((m) => row(assetName(m), (c) => c.result.district.hold.machineDays[m] ?? 0, "machine", m))] : []),
    ...(cols.some((c) => c.result.district.road.days > 0) ? [`<div class="sep">${t("gantt.notHeld")}</div>`,
      row(rowName("road"), (c) => c.result.district.road.days, "road", "road")] : []),
  ].join("");
  const sameH = both && Math.abs(cols[0].result.district.hold.days - cols[1].result.district.hold.days) < 1e-9;
  const holdA = state.cur.result ? fmt(state.cur.result.district.hold.days, 1) : "—";
  const held = both ? t("gantt.summaryBoth", { a: holdA, b: fmt(state.base.result.district.hold.days, 1) }) : t("gantt.summaryOne", { days: holdA });
  const bnA = dots((state.cur.result?.district.hold.stageBottlenecks ?? []).map(rowName));
  return fold(state, "gantt", "order-gantt", t("gantt.title"), bnA ? t("gantt.summary", { rows: bnA, held }) : held, `
    <div class="gantt">${html}</div>
    <div class="legend">${both ? `<span><span class="swatch sw-base"></span>${t("gantt.legendBase")}</span>` : ""}
      <span><span class="swatch sw-cur"></span>${both ? t("gantt.legendCurrent") : t("gantt.legendOnly")}</span>
      <span><span class="swatch sw-bn"></span>${t("gantt.legendBottleneck")}</span>
      <span><span class="dash"></span>${t("gantt.legendHolding")}${sameH ? t("gantt.shared") : ""}</span></div>${guide(t("guide.gantt"))}`);
}

const overheadShare = (rate) => (rate === null || rate === undefined ? t("cost.overheadShareNone") : t("cost.overheadShare", { rate: fmt(rate * 100, 1) }));
const costCategories = ["labor", "depreciation", "repairSupplies", "fuel", "transport", "overhead", "delivery", "salesExpense"];

export function costBreakdown(state) {
  const c = state.cur?.result?.district;
  if (!c) return "";
  const base = state.base?.result?.district;
  const byStage = state.costView !== "category";
  const rt = c.rates;
  // 行は [id, 名前, 額, うち待ち時間相当額]。人件費・償却費と工程の行は待ちの分を含み、うちの額を下に添える。
  const rowsOf = (d, view) => {
    const k = d.costs;
    const waitOf = { labor: k.waiting.labor, depreciation: k.waiting.machines };
    if (view === "category") return costCategories.map((id) => [id, t(`cost.${id}`), k.byCategory[id], waitOf[id]]);
    return [...k.rows.map((r) => [`stage-${r.id}`, rowName(r.id), r.labor + r.depreciation + r.waitingLabor + r.waitingDepreciation,
      r.waitingLabor + r.waitingDepreciation]),
      ...["repairSupplies", "fuel", "transport"].map((id) => [id, t(`cost.${id}`), k.byCategory[id]]),
      ["overhead", t("cost.overhead"), k.overhead.amount], ["delivery", t("cost.delivery"), k.delivery], ["salesExpense", t("cost.salesExpense"), k.salesExpense]];
  };
  const view = byStage ? "stage" : "category";
  const theirRows = base ? rowsOf(base, view) : [];
  const theirs = base ? Object.fromEntries(theirRows.map(([id, , v]) => [id, v])) : null;
  const theirWait = base ? Object.fromEntries(theirRows.map(([id, , , w]) => [id, w])) : null;
  // シナリオBにしかない工程（手造材の直取りなど）も行に出し、Aの列は 0 にする。出さないと差の内訳が合計に合わない。
  const mineRows = rowsOf(c, view);
  const mineIds = new Set(mineRows.map(([id]) => id));
  const onlyTheirs = theirRows.filter(([id]) => id.startsWith("stage-") && !mineIds.has(id)).map(([id, label, , w]) => [id, label, 0, w === undefined ? undefined : 0]);
  const firstShared = mineRows.findIndex(([id]) => !id.startsWith("stage-"));
  const mine = [...mineRows.slice(0, firstShared), ...onlyTheirs, ...mineRows.slice(firstShared)];
  const max = Math.max(1, ...mine.map(([, , v]) => v));
  const machineDaily = (m) => yen(rt.machines[m.split(":")[0]].daily);
  const basis = (id) => {
    const k = c.costs;
    if (id.startsWith("stage-")) {
      const r = c.rows.find((x) => `stage-${x.id}` === id);
      if (!r) return `<p class="note">${t("cost.basis.onlyB")}</p>`;
      const machines = commas(r.machines.map((m) => t("cost.basis.machineDays", { machine: assetName(m), days: days(r.assetDays?.[m] ?? r.days), daily: machineDaily(m) }))) || t("none");
      // 分業する工程は、担当者ごとの日数を並べる（人日の合計は 日数 × 人数 と同じ）。
      const labor = r.shares
        ? t("cost.basis.stageLaborSplit", { shares: dots(r.workers.map((w) => t("cost.basis.share", { worker: workerNo(w), days: days(r.shares[w]) }))), personDays: fmt(r.personDays, 1), labor: yen(rt.labor) })
        : t("cost.basis.stageLabor", { days: days(r.days), n: r.workers.length, labor: yen(rt.labor), workers: dots(r.workers.map(workerNo)) });
      const cr = k.rows.find((x) => x.id === r.id);
      // 2つ以上の工程を受け持つ人・機械の待ちは、作業日数の比で配った日数を出す。
      const whole = (kind, key) => (kind === "worker" ? c.hold.waitingWorkers[key] : c.hold.waitingMachines[key]);
      const waitLine = (kind, key, d) => {
        const name = kind === "worker" ? t("cost.basis.worker", { worker: workerNo(key) }) : assetName(key);
        const rate = kind === "worker" ? yen(rt.labor) : machineDaily(key);
        const split = Math.abs(whole(kind, key) - d) > 1e-9 ? t("cost.basis.waitingSplit", { whole: days(whole(kind, key)) }) : "";
        return `<li>${t("cost.basis.waitingStage", { name, days: days(d), rate, split })}</li>`;
      };
      const waits = [...Object.entries(cr.waitingWorkers).filter(([, d]) => d > 1e-9).map(([w, d]) => waitLine("worker", w, d)),
        ...Object.entries(cr.waitingAssets).filter(([, d]) => d > 1e-9).map(([m, d]) => waitLine("machine", m, d))].join("");
      return `<ul><li>${labor}</li>
        <li>${t("cost.basis.stageMachines", { machines })}</li>
        ${waits ? `<li>${t("cost.basis.waitingTotal", { amount: man(cr.waitingLabor + cr.waitingDepreciation) })}${t("cost.basis.holding", { days: days(c.hold.days) })}<ul>${waits}</ul></li>` : ""}
        ${r.geometry ? `<li>${t("cost.basis.lines", { n: r.geometry.lines, width: fmt(r.geometry.width), area: fmt(r.geometry.lineArea, 2), hours: fmt(r.geometry.hoursPerLine, 2), crew: r.crew, n2: r.workers.length })}</li>` : ""}
        <li><a href="#sources/${r.id}">${t("system.formulaLink")}</a></li></ul>`;
    }
    if (id === "labor") {
      const personDays = c.rows.reduce((total, r) => total + r.personDays, 0);
      return `<ul><li>${t("cost.basis.laborWork", { personDays: fmt(personDays, 1), labor: yen(rt.labor), amount: man(k.work.labor) })}</li>
        <li>${t("cost.basis.waitingTotal", { amount: man(k.waiting.labor) })}${t("cost.basis.holding", { days: days(c.hold.days) })}
          <ul>${Object.entries(k.waiting.workers).filter(([, d]) => d > 1e-9).map(([w, d]) => `<li>${t("cost.basis.waitingWorker", { worker: workerNo(w), days: days(d), labor: yen(rt.labor) })}</li>`).join("")}</ul></li>
        <li><a href="#business/people">${t("cost.link.labor")}</a></li></ul>`;
    }
    const perDay = (key, rate) => t(key, { rate: yen(rate), crew: c.crew.timberWorkers.length, days: days(c.hold.days), personDays: fmt(k.suppliesTransport.personDays, 1) });
    if (id === "repairSupplies") return `<ul><li>${t("cost.basis.repairWear", { repair: man(k.running.repair), wear: man(k.running.wear) })}</li>
      <li>${t("cost.basis.supplies", { amount: man(k.suppliesTransport.supplies), detail: perDay("cost.basis.perPersonDay", rt.supplies) })}</li>
      <li><a href="#business/machines">${t("cost.link.machines")}</a></li></ul>`;
    if (id === "fuel") return `<ul><li>${t("cost.basis.fuel", { fuel: man(k.running.fuel) })}</li><li><a href="#business/machines">${t("cost.link.machines")}</a></li></ul>`;
    if (id === "transport") return `<ul><li>${perDay("cost.basis.perPersonDay", rt.transport)}</li>
      <li>${t("cost.basis.crewDaily", { daily: yen(rt.crewDaily) })}</li><li><a href="#business/machines">${t("cost.link.suppliesTransport")}</a></li></ul>`;
    if (id === "overhead") return `<ul><li>${k.overhead.method === "daily" ? t("cost.basis.overheadDaily", { management: yen(rt.management), personDays: fmt(k.suppliesTransport.personDays, 1) }) : t("cost.basis.overheadRate")}</li>
      <li>${overheadShare(k.overhead.rate)}</li><li><a href="#business/overhead">${t("cost.link.overhead")}</a></li></ul>`;
    if (id === "delivery") return `<ul><li>${t("cost.basis.delivery", { volume: fmt(c.volumes.salesVolume) })}</li><li><a href="#business/sales">${t("cost.link.delivery")}</a></li></ul>`;
    if (id === "salesExpense") return `<ul><li>${t("cost.basis.salesExpense", { volume: fmt(c.volumes.salesVolume) })}</li><li><a href="#business/sales">${t("cost.link.salesExpense")}</a></li></ul>`;
    if (id === "depreciation") {
      return `<ul><li>${t("cost.basis.depreciation")}</li>
        <li>${t("cost.basis.depreciationWork", { amount: man(k.work.depreciation) })}</li>
        <li>${t("cost.basis.waitingTotal", { amount: man(k.waiting.machines) })}${t("cost.basis.holding", { days: days(c.hold.days) })}
          <ul>${Object.entries(k.waiting.assets).filter(([, d]) => d > 1e-9).map(([m, d]) => `<li>${t("cost.basis.waitingMachine", { machine: assetName(m), days: days(d), daily: machineDaily(m) })}</li>`).join("")}</ul></li>
        <li><a href="#business/machines">${t("cost.link.machines")}</a></li></ul>`;
    }
    return "";
  };
  // うち待ち時間相当額は、括弧で包んだ小さい行にし、棒を出さず合計に足さない。どちらのシナリオにも待ちがなければ出さない。
  const subRow = (id, wait) => {
    const theirsWait = theirWait?.[id] ?? 0;
    if (wait === undefined || (Math.abs(wait) < 0.5 && Math.abs(theirsWait) < 0.5)) return "";
    const paren = (v) => t("cost.subValue", { value: v });
    return `<div class="cost-sub"><span>${t("cost.waiting")}</span><span></span><span class="amt">${paren(manPlain(wait))}</span>${theirs
      ? `<span class="amt">${paren(manPlain(theirsWait))}</span><span class="amt">${paren(signed(wait - theirsWait, manPlain))}</span>` : ""}</div>`;
  };
  const rows = mine.map(([id, label, value, wait]) => `<details id="cost-${id}" ${state.openCost === id ? "open" : ""}><summary>
    <span>${esc(label)}</span><span class="cbar-wrap"><span class="cbar" style="width:${(value / max) * 100}%"></span></span>
    <span class="amt">${manPlain(value)}</span>${theirs ? `<span class="amt">${manPlain(theirs[id] ?? 0)}</span><span class="amt">${signed(value - (theirs[id] ?? 0), manPlain)}</span>` : ""}</summary>
    <div class="basis">${basis(id)}</div></details>${subRow(id, wait)}`).join("");
  const share = `<small>${overheadShare(c.costs.overhead.rate)}</small>
    <span class="seg" role="group" aria-label="${t("cost.viewLabel")}"><button type="button" data-action="cost-view" data-view="stage" aria-pressed="${byStage}">${t("cost.byStage")}</button>
      <button type="button" data-action="cost-view" data-view="category" aria-pressed="${!byStage}">${t("cost.byCategory")}</button></span>`;
  const rest = `
    ${guide(t("guide.cost"))}
    <div class="cost-head"><span>${t("cost.col.row")}</span><span></span><span>${t("col.a")}</span>${theirs ? `<span>${t("col.b")}</span><span>${t("col.diff")}</span>` : ""}</div>
    <div class="cost-rows">${rows}</div>
    <div class="cost-total"><span>${t("table.cost")}</span><span></span><span>${manPlain(c.costs.total)}</span>${theirs ? `<span>${manPlain(base.costs.total)}</span><span>${signed(c.costs.total - base.costs.total, manPlain)}</span>` : ""}</div>
  `;
  const cls = `panel order-cost ${theirs ? "with-base" : ""}`;
  if (!state.narrow) return `<section class="${cls}"><div class="panel-head"><h2>${t("cost.title")}</h2>
    ${share}</div>${rest}</section>`;
  const summary = base ? t("cost.summaryBoth", { a: man(c.costs.total), b: man(base.costs.total) }) : t("cost.summaryOne", { total: man(c.costs.total) });
  return `<details class="${cls}" ${state.open.cost ? "open" : ""} data-open="cost"><summary>${t("cost.title")} <small>${summary}</small></summary>
    <div class="panel-head">${share}</div>${rest}</details>`;
}

// 年間の売上と利益。確保済みの販売材積と年間の生産能力いっぱいの2列。目標利益を決める手がかり。
function yearTable(a, business) {
  const cols = [["secured", a.year.secured], ["capacity", a.year.capacity]];
  const cell = (y, pick, render) => `<td>${y ? render(pick(y)) : "—"}</td>`;
  const pct = (x) => (x === null ? "—" : t("unit.percent", { v: fmt(x * 100, 1) }));
  const rows = [
    [t("annual.yearVolume"), (y) => y.volume, perYear],
    [t("annual.yearSales"), (y) => y.sales, man],
    [t("annual.yearSubsidy"), (y) => y.subsidy, man, t("op.plus")],
    [t("annual.yearRevenue"), (y) => y.revenue, man, t("op.equals"), "sum"],
    [t("annual.yearOwner"), (y) => y.ownerDelivery, man, t("op.minus")],
    [t("annual.yearVariable"), (y) => y.variable, man, t("op.minus")],
    [t("annual.yearFixed"), (y) => y.fixed, man, t("op.minus")],
    [t("annual.yearProfit"), (y) => y.profit, man, t("op.equals"), "profit"],
    [t("annual.yearRate"), (y) => y.profitRate, pct],
  ].map(([label, pick, render, op = "", cls = ""]) => `<tr class="${cls}"><th scope="row"><span class="op">${op}</span>${label}</th>${cols.map(([, y]) => cell(y, pick, render)).join("")}</tr>`).join("");
  const missing = !a.margin ? [t("annual.yearNoMargin")] : [
    a.year.secured ? null : t("annual.yearNoSecured"),
    a.year.capacity ? null : t("annual.yearNoCapacity"),
  ].filter(Boolean);
  return `<h3>${t("annual.yearTitle")}</h3>
    <div class="table-scroll"><table class="cmp year"><thead><tr><th></th>${cols.map(([k]) => `<th>${t(`annual.year.${k}`)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>
    ${guide(t("annual.yearNote", { target: man(business.targetProfit) }))}${missing.length ? `<p class="note">${missing.join(" ")}</p>` : ""}`;
}

export function annualPanel(state) {
  const r = state.cur?.result;
  if (!r) return "";
  const a = r.annual;
  const b = state.cur.input.business;
  const secured = b.salesVolume;
  const summary = t("annual.summary", {
    required: a.required ? m3(a.required.volume) : "—", capacity: fmt(a.capacity), secured: secured === null ? t("annual.notEntered") : m3(secured),
  });
  const scale = Math.max(1, a.required?.volume ?? 0, a.capacity, secured ?? 0);
  const bar = (label, value, cls) => `<div class="label">${label}</div><div class="track"><span class="bar ${cls} only" style="width:${((value ?? 0) / scale) * 100}%"></span></div><div class="days">${value === null ? "—" : fmt(value)}</div>`;
  const limit = commas(a.limitedBy.map((l) => t("annual.limitWorkDays", { days: l.days })));
  const unusedM = commas(Object.entries(a.unusedMachines).map(([type, n]) => t("annual.machineCount", { machine: machineName(type), n })));
  const m = a.margin;
  return `<details class="panel order-annual" ${state.open.annual ? "open" : ""} data-open="annual"><summary>${t("annual.title")} <small>${esc(summary)}</small></summary>
    <div class="gantt annual-bars">${bar(t("annual.required"), a.required?.volume ?? null, "base")}${bar(t("annual.capacity"), a.capacity, "cur")}${bar(t("annual.secured"), secured, "base")}</div>
    ${guide(t("guide.annual"))}
    ${a.required ? "" : `<p class="note">${t("table.requiredReason", { reasons: t(`required.${a.requiredReason}`) })}</p>`}
    ${secured !== null && a.required ? `<p class="note">${t("annual.securedDiff", { diff: signed(secured - a.required.volume, m3) })}</p>` : ""}
    <h3>${t("annual.teamsTitle")}</h3>
    <ul><li>${a.owned.mode === "plan" ? t("annual.teamsPlan", { crew: a.crewSize }) : t("annual.teams", { teams: a.teams, crew: a.crewSize, owned: a.owned.workers })}</li>
      <li>${t("annual.perTeam", { perTeam: fmt(a.perTeam), bottleneck: esc(bottleneckText(r)), limit: esc(limit || "—") })}</li>
      ${a.owned.mode === "entered" ? `<li>${t("annual.unused", { workers: a.unusedWorkers, machines: unusedM ? t("annual.unusedMachines", { machines: esc(unusedM) }) : "" })}</li>` : ""}
      ${a.shortages.length ? `<li class="err">${t("annual.shortages", { list: commas(a.shortages.map(shortageText)) })}</li>` : ""}</ul>
    <h3>${t("annual.fixedTitle", { total: man(a.fixed.total) })}${beforeNote(state.before?.a.fixed, a.fixed.total, man)}</h3>
    <p class="note">${t("annual.fixedItems", { labor: man(a.fixed.labor), depreciation: man(a.fixed.depreciation), management: man(a.fixed.management), supplies: man(a.fixed.supplies), transport: man(a.fixed.transport) })}</p>
    ${m ? `<h3>${t("annual.marginTitle", { total: fmt(m.total) })}${beforeNote(state.before?.a.margin, m.total, perM3)}</h3>
    <p class="note">${t("annual.marginItems", { price: fmt(m.averagePrice), subsidy: fmt(m.subsidy), owner: fmt(m.owner), delivery: fmt(m.delivery), salesExpense: fmt(m.salesExpense), variable: fmt(m.variable) })}
      ${t("annual.marginNote")}</p>` : ""}
    ${yearTable(a, b)}
    ${a.overheadRecovery ? `<h3>${t("annual.overheadTitle")}</h3><p class="note">${t("annual.overhead", { recovered: man(a.overheadRecovery.recovered), management: man(a.overheadRecovery.management), diff: signed(a.overheadRecovery.difference, manPlain) })}</p>` : ""}
    <p class="note">${t("annual.note")}</p>
  </details>`;
}

const filledNames = ["area", "dbh", "height", "distance", "roadLength", "ratios", "standingTotal", "sugiShare", "winchShare", "direction", "cableDistance", "machineReach"];
const filledFrom = ["default", "business", "business.mix", "salesVolume/volumePerHectare"];

const filledLabel = (path) => {
  const parts = path.split(".");
  const s = species.find((x) => parts.includes(x));
  const g = grades.find((x) => parts.at(-1) === x && parts.includes("prices"));
  if (g) return t("changes.priceOf", { species: speciesName(s), g });
  const key = parts.findLast((p) => filledNames.includes(p));
  return `${s ? t("assume.speciesOf", { species: speciesName(s) }) : ""}${key ? t(`assume.name.${key}`) : path}`;
};

export function assumptions(state) {
  const f = (state.cur?.filled ?? []).filter((x) => x.path.startsWith("district."));
  const from = (id) => (filledFrom.includes(id) ? t(`assume.from.${id}`) : id);
  const show = (v, path) => (path.endsWith(".sugiShare") ? t("unit.percentValue", { v: fmt(v) }) : directionIds.includes(v) ? directionName(v) : (typeof v === "object" && v !== null ? Object.values(v).map((x) => fmt(x * 100)).join(":") : typeof v === "number" ? fmt(v, Number.isInteger(v) ? 0 : 2) : String(v)));
  const items = f.filter((x) => !["field.fellReach", "field.roadSpacing", "field.uphillShare", "field.soloWinch", "field.forwarderCondition", "field.shortSegment", "field.machineReach"].some((k) => x.path.endsWith(k)))
    .map((x) => `<li>${t("assume.item", { label: esc(filledLabel(x.path)), value: esc(show(x.value, x.path)), from: esc(from(x.from)) })}</li>`).join("");
  return `<details class="panel order-assume" ${state.open.assume ? "open" : ""} data-open="assume"><summary>${t("assume.title")} <small>${t("assume.subtitle")}</small></summary>
    <ul class="note">${items || `<li>${t("none")}</li>`}</ul><p class="note"><a href="#sources">${t("assume.toSources")}</a></p></details>`;
}

export function memo(state) {
  const p = state.cur?.plan;
  if (!p) return "";
  const text = `
    <textarea id="memo" data-path="p:memo" data-type="text"${state.narrow ? ` aria-label="${t("memo.title")}"` : ""}>${esc(p.memo ?? "")}</textarea>`;
  const first = (p.memo ?? "").trim().split("\n")[0];
  const summary = first ? esc(first.length > 20 ? `${first.slice(0, 20)}…` : first) : t("memo.summaryEmpty");
  return fold(state, "memo", "order-memo", state.narrow ? t("memo.title") : `<label for="memo">${t("memo.title")}</label>`, summary, text);
}
