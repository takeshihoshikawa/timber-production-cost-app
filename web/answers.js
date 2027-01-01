// 右の答えと、比較の画面の中身。部品ごとに独立した関数にし、並びに依存させない（画面の並びを変えるとき、部品の置き場所を替えるだけで済むように）。
// 丸めは表示にだけ掛け、差は丸める前の値から求める。
// 右の答えは試算の結果（state.cur）1つ。比較の画面（state.compare）では、シナリオA（state.cur）・シナリオB（state.base）の順に並べる。差は A − B。

import { adjustmentKeys, defaultMachines, grades, measuredKeys, rowOrder, species, systemOf, workerRoles } from "../src/model/index.js";
import { computeRefs } from "./compute.js";
import { detailRow } from "./figures.js";
import { ageText, crewSize, fieldLabel, peopleText, shortageText } from "./inputs.js";
import {
  assetName, commas, days, dots, esc, fmt, machineName, man, managementLabel, message, rowName, signed, speciesName, t, tenThousand, workerNo, yen,
} from "./text.js";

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
const m3 = (v) => t("unit.m3Value", { v: fmt(v) });
const perM3 = (v) => t("unit.yenPerM3Value", { v: fmt(v) });
const perYear = (v) => t("unit.m3PerYearValue", { v: fmt(v) });

// 結果から入力欄へのリンク。比較の画面では、どちらのシナリオの欄を開くかが要るので、A と B に分ける（main.js が、そのシナリオを試算にしてから開く）。
export function inputLink(state, href, text) {
  if (!state.compare) return `<a href="${href}">${text}</a>`;
  const cols = [state.cur, state.base].filter(Boolean);
  return cols.map((c, i) => `<a href="${href}" data-scenario="${esc(c.refs.id)}">${cols.length > 1 ? t("compare.linkOf", { text, side: t(i ? "col.b" : "col.a") }) : text}</a>`).join(" ");
}

// 別の欄は置かず、結果の値の下に、直前の操作で変わる前の値を小さく添える。
export const beforeNote = (prev, now, render) => (prev === null || prev === undefined || now === null || now === undefined || Math.abs(prev - now) < 1e-6
  ? "" : `<br><small class="before">${t("before.value", { v: render(prev) })}</small>`);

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

// 押すと、その行のすぐ下に内訳が開く。
const rowButton = (state, kind, id, label) => `<button type="button" class="row-open" data-action="detail" data-kind="${kind}" data-id="${id}" aria-expanded="${state.detail?.kind === kind && state.detail.id === id}">${label}</button>`;

export function comparisonTable(state) {
  const title = t(state.compare ? "table.title" : "table.titleOne");
  const cols = [state.cur, state.base].filter(Boolean);
  const hasBase = Boolean(state.base);
  const head = `<tr><th></th><th><span class="swatch sw-cur"></span>${t(state.base ? "col.a" : "col.only")}</th>
    ${hasBase ? `<th><span class="swatch sw-base"></span>${t("col.b")}</th>` : ""}${hasBase ? `<th>${t("col.diff")}<br><small>${t("table.diffNote")}</small></th>` : ""}</tr>`;
  const prev = state.before; // 直前の操作で変わる前の値（なければ null。比較の画面では出さない）
  const errorText = (c) => c.result ? null : (c.errors.length ? c.errors : [{ id: "planMissing", values: {} }]).map((e) => message(e, (path) => fieldLabel(path, c.saved))).join(" ");
  if (cols.some((c) => !c.result)) {
    const cells = cols.map((c) => c.result ? `<td>${t("table.calculated")}</td>` : `<td class="stopped" role="alert">${esc(errorText(c))}</td>`).join("");
    return `<section class="panel order-table"><h2>${title}</h2><div class="table-scroll"><table class="cmp"><thead>${head}</thead>
      <tbody><tr><th>${t("table.calculation")}</th>${cells}${hasBase ? "<td></td>" : ""}</tr></tbody></table></div></section>`;
  }
  const v = (c, pick) => pick(c.result);
  const line = (label, pick, render, { op = "", goodUp = true, diff = true, cls = "", key = null, detail = null } = {}) => {
    const values = cols.map((c) => v(c, pick));
    const cells = values.map((x) => `<td>${x === null || x === undefined ? "—" : render(x)}${key ? beforeNote(prev?.[key], x, render) : ""}</td>`).join("");
    const d = hasBase && diff ? diffCell(values[1], values[0], render, goodUp) : hasBase ? "<td></td>" : "";
    return `<tr class="${cls}"><th scope="row"><span class="op">${op}</span>${detail ? rowButton(state, "cost", detail, label) : label}</th>${cells}${d}</tr>${detail ? detailRow(state, "cost", detail, hasBase ? 4 : 2) : ""}`;
  };
  const money = (c) => c.district.money;
  const short = cols.map((c) => c.result.annual.shortages);
  const shortRow = short.some((s) => s.length) ? `<tr><th scope="row">${t("table.shortages")}</th>${short.map((s) => `<td class="err">${s.length ? commas(s.map(shortageText)) : "—"}</td>`).join("")}${hasBase ? "<td></td>" : ""}</tr>` : "";
  const bn = cols.map((c) => bottleneckPair(c.result));
  const bnRow = `<tr><th scope="row">${t("table.bottleneck")}</th>${bn.map((x) => `<td class="wrap">${esc(x)}</td>`).join("")}${hasBase ? `<td>${bn[0] === bn[1] ? t("table.same") : t("table.changed")}</td>` : ""}</tr>`;
  const subsidyZero = cols.every((c) => (c.result.district.subsidy.amount ?? 0) === 0);
  const rows = [
    line(t("table.holding"), (r) => r.district.hold.days, (x) => days(x), { goodUp: false, key: "days" }),
    shortRow, bnRow,
    line(t("table.salesVolume"), (r) => r.district.volumes.salesVolume, m3),
    line(t("money.sales"), (r) => money(r).sales, man, { op: t("op.plus"), detail: "sales" }),
    line(`${t("money.subsidy")}${subsidyZero ? t("table.noSubsidy") : ""}`, (r) => money(r).subsidy, man, { op: t("op.plus"), detail: "subsidy" }),
    line(t("table.cost"), (r) => r.district.costs.total, man, { op: t("op.minus"), goodUp: false }),
    line(t("money.owner"), (r) => money(r).owner, man, { op: t("op.minus"), goodUp: false, detail: "owner" }),
    line(t("table.profit"), (r) => money(r).profit, man, { op: t("op.equals"), cls: "profit", key: "profit" }),
    line(t("table.costPerM3"), (r) => money(r).costPerM3, (x) => yen(x), { goodUp: false }),
  ].join("");
  return `<section class="panel order-table" aria-labelledby="table-h"><h2 id="table-h">${title}</h2>
    <div class="table-scroll"><table class="cmp even"><thead>${head}</thead><tbody>${rows}</tbody></table></div>
    ${notesBlock(state)}
  </section>`;
}

export function notesBlock(state) {
  const notes = [state.cur, state.base].filter(Boolean).flatMap((c) => c.notes ?? []);
  const unique = [...new Set(notes.map((n) => message(n)))];
  return unique.length ? `<ul class="notes">${unique.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "";
}

function districtFacts(c) {
  const d = c.input?.district;
  if (!d) return [];
  const facts = [];
  facts.push([t("district.standingTotal"), m3(d.standingTotal), "district"],
    [t("changes.treeSize.label"), t("changes.treeSize.value", { dbh: fmt(d.dbh, 1), height: fmt(d.height, 1) }), "district"],
    [t("district.hinokiShare"), t("unit.percentValue", { v: fmt(100 - d.sugiShare) }), "sales"],
    [t("business.mixOf", { species: speciesName("other") }), t("unit.percentValue", { v: fmt(d.otherShare) }), "sales"]);
  facts.push([t("district.distance"), t("unit.mValue", { v: fmt(d.distance) }), "district"],
    [t("district.haulDistance"), t("unit.kmValue", { v: fmt(d.haulDistance, 1) }), "district"],
    [t("district.roadLength"), t("unit.mValue", { v: fmt(d.roadLength) }), "district"],
    [t("subsidy.roadSlope"), `${fmt(d.subsidy.roadSlope)}${t("unit.degrees")}`, "district"],
    [t("district.roadDaily"), d.roadDaily === null ? t("district.roadDailyBlank") : `${fmt(d.roadDaily, 1)} ${t("unit.mPerDay")}`, "district"],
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
  facts.push([t("subsidy.method"), t(`subsidyMethod.${sub.thinning}`), "district"], [t("subsidy.standAge"), ageText(sub), "district"]);
  facts.push([t("subsidy.title"), t("changes.subsidy", {
    thinning: checked(sub.thinningEligible), road: checked(sub.roadEligible),
  }), "subsidy"], [t("business.ownerPayment"), perM3(d.ownerPayment), "ownerPayment"], [t("business.delivery"), perM3(d.delivery), "delivery"]);
  // 補助を受けるときだけ効く条件
  if (sub.thinningEligible) facts.push([t("subsidy.satelliteCheck"), t(sub.satellite ? "yes" : "no"), "subsidy"]);
  if (sub.roadEligible) facts.push([t("subsidy.obstaclesCheck"), t(sub.obstacles ? "yes" : "no"), "subsidy"]);
  return facts;
}

// 経営体の値。空欄から計算する値（社会保険・購入補助・作業道の補助）は、元の値の違いと二重に出るので、入れたときだけ書く。
export function businessFacts(c) {
  const b = c.input?.business;
  if (!b) return [];
  const raw = c.saved.business;
  const given = (x) => x !== null && x !== undefined;
  const auto = t("changes.auto");
  const count = (v) => fmt(v);
  const facts = [
    [t("business.salary"), man(b.salary), "people"],
    [t("business.benefits"), given(raw.benefits) ? man(b.benefits) : auto, "people"],
    [t("business.workDays"), days(b.workDays), "people"],
    ...b.management.map((x, i) => [managementLabel(x, i), man(x.amount), "overhead"]),
    [t("business.overheadMethod"), t(`overheadMethod.${b.overhead.method}`), "overhead"],
    [t("business.overheadRate"), b.overhead.method === "rate" ? t("unit.percent", { v: fmt(b.overhead.rate * 100, 1) }) : t("none"), "overhead"],
    [t("business.workersLabel"), b.owned ? t("unit.persons", { n: count(b.owned.workers) }) : t("changes.ownedByCrew"), "machines"],
  ];
  for (const type of Object.keys(defaultMachines)) {
    const m = b.machines[type];
    const machine = machineName(type);
    const add = (key, value) => facts.push([t("business.machineOf", { machine, item: t(`machines.field.${key}`) }), value, `machine-${type}`]);
    facts.push([t("business.ownedOf", { machine }), b.owned ? count(b.owned.machines[type] ?? 0) : t("changes.ownedByCrew"), "machines"]);
    add("purchasePrice", count(m.purchasePrice / 1000));
    add("purchaseSubsidy", given(raw.machines?.[type]?.purchaseSubsidy) ? count(m.purchaseSubsidy / 1000) : auto);
    add("lifeYears", fmt(m.lifeYears, 1));
    add("repairRate", fmt(m.repairRate * 100, 1));
    add("ratedHours", count(m.ratedHours));
    add("fuelPerDay", fmt(m.fuelPerDay, 1));
    add("wearPerM3", fmt(m.wearPerM3, 1));
  }
  const { k = {}, measured = {} } = c.saved.adjustments ?? {};
  for (const key of adjustmentKeys) facts.push([t("adjust.kOf", { name: t(`adjust.${key}`) }), fmt(k[key] ?? 1, 2), "productivity"]);
  for (const [key] of measuredKeys) facts.push([t("adjust.measuredOf", { name: t(`adjust.${key}`) }), given(measured[key]) ? fmt(measured[key], 1) : t("changes.noAge"), "productivity"]);
  facts.push([t("business.forwarder.condition"), t(`forwarderConditionChoice.${b.forwarder.condition}`), "productivity"]);
  for (const type of ["forwarder-4t", "forwarder-6t"]) {
    facts.push([t("business.forwarder.loadOf", { machine: machineName(type) }), given(b.forwarder.loads[type]) ? fmt(b.forwarder.loads[type], 2) : auto, "productivity"]);
  }
  for (const s of species) {
    const sp = speciesName(s);
    if (s !== "sugi") facts.push([t("business.mixOf", { species: sp }), t("unit.percentValue", { v: fmt(b.mix[s] * 100, 1) }), "sales"]);
    for (const g of grades) {
      facts.push([t("sales.ratioOf", { species: sp, g }), t("unit.percentValue", { v: fmt(b.ratios[s][g] * 100, 1) }), "sales"],
        [t("sales.priceOf", { species: sp, g }), perM3(b.prices[s][g]), "sales"]);
    }
  }
  facts.push(...["ownerPayment", "delivery", "salesExpense"].map((key) => [t(`business.${key}`), perM3(b[key]), "terms"]),
    [t("business.subsidyRate"), t("unit.percentValue", { v: fmt((b.subsidyRate ?? 0) * 100, 1) }), "terms"],
    [t("business.volumePerHectare"), `${fmt(b.volumePerHectare, 1)} ${t("unit.m3PerHa")}`, "terms"],
    [t("business.annualArea"), b.annualArea === null ? t("changes.noAge") : t("unit.haValue", { v: fmt(b.annualArea, 1) }), "terms"],
    [t("business.roadLengthPerHectare"), `${fmt(b.roadLengthPerHectare, 1)} ${t("unit.mPerHa")}`, "terms"],
    [t("business.roadSubsidyPerMeter"), given(raw.roadSubsidyPerMeter) ? `${fmt(b.roadSubsidyPerMeter)} ${t("unit.yenPerM")}` : auto, "terms"],
    [t("business.targetProfit"), man(b.targetProfit), "terms"]);
  return facts;
}

// 作業方法のうち、両方の班に効く項目。片方の班にしか効かない項目は、違っていても差の理由にならない。
function sharedMethods(crewA, crewB) {
  const both = (system) => [crewA, crewB].every((c) => systemOf(c) === system);
  return ["direction", "uphillShare", ...(both("vehicle") ? ["winchShare"] : []), ...(both("cable") ? ["cableDistance", "machineReach", "fellReach"] : [])];
}

// A と B の作業方法の違い。どちらも空欄なら、値が違っていても班の機種の違いなので出さない。
function methodFacts(state) {
  const [a, b] = [state.cur, state.base];
  const raws = [a, b].map((c) => c.district.field);
  const fields = [a, b].map((c) => c.input.district.field);
  const blank = (x) => x === null || x === undefined || x === "";
  const mixed = fields.some((f) => f.direction === "mixed");
  const meters = (v) => t("unit.mValue", { v: fmt(v, 1) });
  const value = {
    direction: (f) => directionName(f.direction),
    uphillShare: (f) => (f.direction === "mixed" ? t("unit.percentValue", { v: fmt(f.uphillShare * 100) }) : "—"),
    winchShare: (f) => t("unit.percentValue", { v: fmt(f.winchShare * 100, 1) }),
    cableDistance: (f) => meters(f.cableDistance), machineReach: (f) => meters(f.machineReach), fellReach: (f) => meters(f.fellReach),
  };
  return sharedMethods(a.crew, b.crew).filter((key) => (key !== "uphillShare" || mixed) && !raws.every((raw) => blank(raw[key])))
    .map((key) => ({ key, values: fields.map(value[key]) })).filter(({ values: [x, y] }) => x !== y)
    .map(({ key, values }) => [t(`system.${key}`), ...values.map((text, i) => (
      blank(raws[i][key]) && key !== "uphillShare" ? t("changes.blankValue", { v: text }) : text)), "system"]);
}

export const pairFacts = (a, b) => a.map(([name, x, group], i) => [name, x, b[i]?.[1], group]).filter(([, x, y]) => x !== y);

// A と B の施業地・経営体の違い：[項目, A の値, B の値, 区分]。同じ施業地・経営体を使っていれば空。作業方法は施業地の値なので、施業地の違いに入れる。
function districtDifferences(state) {
  const { cur: a, base: b } = state;
  if (a.refs.districtId === b.refs.districtId) return [];
  // 施業地の空欄は経営体の値で埋まる。経営体の違いを施業地の違いに数えないように、同じ経営体で比べる
  const same = a.refs.businessId === b.refs.businessId ? b : computeRefs(state.saved, { ...b.refs, businessId: a.refs.businessId });
  const facts = [a, same].map((c) => Object.fromEntries(districtFacts(c).map(([name, value, group]) => [name, [value, group]])));
  const names = [...new Set(facts.flatMap((f) => Object.keys(f)))];
  return names.map((name) => [name, facts[0][name]?.[0] ?? "—", facts[1][name]?.[0] ?? "—", (facts[0][name] ?? facts[1][name])[1]]).filter(([, x, y]) => x !== y).concat(methodFacts(state));
}
const businessDifferences = (state) => (state.cur.refs.businessId === state.base.refs.businessId ? [] : pairFacts(businessFacts(state.cur), businessFacts(state.base)));

// 作業班以外の違い。
export function differentConditions(state) {
  if (!state.cur?.result || !state.base?.result) return [];
  return [["district", districtDifferences], ["business", businessDifferences]]
    .map(([target, get]) => ({ target, items: get(state) })).filter(({ items }) => items.length);
}

export function changedConditions(state) {
  if (!state.base) return "";
  const a = state.base;
  const b = state.cur;
  const items = [];
  const groups = { district: t("district.conditions"), crew: t("crew.title"), system: t("system.title"), sales: t("sales.title"), subsidy: t("subsidy.title"), ownerPayment: t("business.ownerPayment"), delivery: t("business.delivery"), business: t("object.business") };
  const changed = Object.fromEntries(Object.keys(groups).map((g) => [g, []]));
  // 入力に誤りがあって計算できないときは、比べる値がそろわない
  const ready = [a, b].every((c) => c.input?.district && c.input.business);
  if (ready) {
    for (const [name, x, y, g] of districtDifferences(state)) changed[g].push([name, y, x]);
    for (const [name, x, y, section] of businessDifferences(state)) changed.business.push([name, y, x, section]);
  }
  const [systemA, systemB] = [a, b].map((c) => t(`crewSystem.${systemOf(c.plan)}`));
  if (systemA !== systemB) changed.crew.push([t("crew.system"), systemA, systemB]);
  const [crewA, crewB] = [a, b].map(crewSize);
  const workers = [...new Set([...a.plan.rows, ...b.plan.rows].flatMap((r) => r.workers))].sort();
  for (const w of workers) {
    const of = (p) => dots(rowOrder.filter((id) => p.rows.find((r) => r.id === id)?.workers.includes(w)).map(rowName)) || t("none");
    if (of(a.plan) !== of(b.plan)) changed.crew.push([t("changes.workerOf", { worker: workerNo(w) }), of(a.plan), of(b.plan)]);
  }
  if (crewA !== crewB) changed.crew.push([t("changes.crewSize"), t("unit.persons", { n: crewA }), t("unit.persons", { n: crewB })]);
  for (const id of rowOrder) {
    const m = (p) => dots(p.rows.find((r) => r.id === id)?.machines.map(assetName) ?? []) || t("none");
    const item = [t("changes.machinesOf", { row: rowName(id) }), m(a.plan), m(b.plan)];
    if (m(a.plan) === m(b.plan)) continue;
    changed.crew.push(item);
  }
  const avg = (c) => (c.result?.district.volumes.salesVolume ? c.result.district.volumes.sales / c.result.district.volumes.salesVolume : null);
  if (changed.sales.length && avg(a) !== null && avg(b) !== null && Math.abs(avg(a) - avg(b)) > 1e-9) changed.sales.push([t("changes.averagePrice"), perM3(avg(a)), perM3(avg(b))]);
  for (const [g, list] of Object.entries(changed)) {
    if (!list.length) continue;
    const target = (section) => (g === "crew" ? "#crew/open" : g === "system" ? "#district/method" : g === "business" ? `#business/${section}` : `#district/${g === "district" ? "conditions" : g}`);
    items.push(`<tr class="group"><th colspan="3">${groups[g]}</th></tr>`);
    // x はシナリオB、y はシナリオA の値。列はシナリオA、シナリオB の順
    const link = (c, section, text) => `<td><a href="${target(section)}" data-scenario="${esc(c.refs.id)}">${esc(text)}</a></td>`;
    for (const [k, x, y, section] of list) items.push(`<tr><th>${esc(k)}</th>${link(b, section, y)}${link(a, section, x)}</tr>`);
  }
  const head = `<thead><tr><th>${t("changes.item")}</th><th>${t("col.a")}</th><th>${t("col.b")}</th></tr></thead>`;
  const table = items.length ? `<div class="table-scroll"><table class="changes">${head}<tbody>${items.join("")}</tbody></table></div>` : "";
  const count = Object.values(changed).reduce((n, list) => n + list.length, 0) ;
  return fold(state, "changes", "order-changes", t("changes.title"), count ? t("changes.summary", { n: count }) : t("changes.summarySame"), `
    ${table || `<p class="note">${t("changes.same")}</p>`}`);
}

// 工程ごとの日数と、作業者ごとの日数。2つの図に分けて返す。
function gantt(state) {
  const cols = [state.cur, state.base].filter((c) => c?.result);
  if (!cols.length) return null;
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
  const row = (label, get, kind, id, extra = "", keep = false) => {
    const values = cols.map((c) => get(c));
    if (!keep && values.every((v) => !v)) return "";
    const bars = cols.map((c, i) => (values[i] ? bar(c, values[i], cls(c), mark(c, kind, id)) : "")).join("");
    const vlines = cols.map((c) => lines(c, cls(c))).join("");
    // 日数は棒と同じ並び（上段がシナリオA、下段がシナリオB）で書く
    const order = cols.map((c, i) => i);
    const nums = order.map((i) => (both && cls(cols[i]) === "cur" ? `<strong>${fmt(values[i] ?? 0, 1)}</strong>` : fmt(values[i] ?? 0, 1))).join("<br>");
    const cells = `<span class="label">${esc(label)}${extra}</span><span class="track">${vlines}${bars}</span><span class="days">${nums}</span>`;
    // 工程の行は、費目の図と同じく行全体を押すと内訳が開く
    return (kind === "stage" || kind === "road") && cols.some((c) => c.result.district.rows.some((x) => x.id === id)) ? `<button type="button" class="grow" data-action="fig-detail" data-kind="stage" data-id="${id}">${cells}</button>` : cells;
  };
  // 車両系の5つの工程は、どちらにも無くても出す（図の位置を変えない）。
  const fixed = cols.some((c) => c.result.district.system === "vehicle") ? ["fell", "direct", "winch", "process", "carry"] : [];
  const stageIds = rowOrder.filter((id) => id !== "road" && (fixed.includes(id) || cols.some((c) => c.result.district.rows.some((r) => r.id === id))));
  const workerIds = [...new Set(cols.flatMap((c) => Object.keys(c.result.district.hold.workerDays)))].sort();
  // 行の名前の下に、その番号の人が受け持つ工程を出す。番号はシナリオごとに振り直すので、2つのシナリオで違えば両方を書く。
  // 拘束に含めない作業道開設は書かない。
  const rolesOf = (c, w) => dots((workerRoles(c.plan, { road: false }).find((x) => x.worker === w)?.rows ?? []).map(rowName)) || t("none");
  const roles = (w) => {
    const [a, b] = cols.map((c) => rolesOf(c, w));
    const text = both && a !== b ? t("gantt.workerRoles", { a, b }) : a;
    return `<span class="roles" title="${esc(text)}">${esc(text)}</span>`;
  };
  const shared = [...new Set(cols.flatMap((c) => c.result.district.rows.filter((r) => r.id !== "road")
    .flatMap((r) => r.machines).filter((m, _, all) => all.filter((x) => x === m).length > 1 && mark(c, "machine", m))))].sort();
  const dayOf = (c, id) => c.result.district.rows.find((r) => r.id === id)?.days ?? 0;
  const stages = [
    ...stageIds.map((id) => row(rowName(id), (c) => dayOf(c, id), "stage", id, "", true)),
    ...(cols.some((c) => c.result.district.road.days > 0) ? [`<div class="sep">${t("gantt.notHeld")}</div>`,
      row(rowName("road"), (c) => c.result.district.road.days, "road", "road")] : []),
  ].join("");
  const workers = [
    ...workerIds.map((w) => row(t("worker", { worker: workerNo(w) }), (c) => c.result.district.hold.workerDays[w] ?? 0, "worker", w, roles(w))),
    ...(shared.length ? [`<div class="sep">${t("gantt.sharedMachines")}</div>`, ...shared.map((m) => row(assetName(m), (c) => c.result.district.hold.machineDays[m] ?? 0, "machine", m))] : []),
  ].join("");
  return { stages, workers };
}

export function stageFigure(state) {
  const g = gantt(state);
  return g ? `<section class="panel order-fig"><h2>${t("fig.stages")}</h2><div class="gantt">${g.stages}</div></section>` : "";
}

export function workerFigure(state) {
  const g = gantt(state);
  return g ? `<section class="panel order-fig"><h2>${t("fig.workerDays")}</h2><div class="gantt">${g.workers}</div></section>` : "";
}

const costCategories = ["labor", "depreciation", "repairWear", "fuel", "transport", "overhead", "delivery", "salesExpense"];

// 費用の額の表。行を押すと、すぐ下に内訳が開く。費目ごとの差は内訳に出すので、費目別は A と B の額だけにする。
export function costBreakdown(state) {
  if (!state.cur?.result) return "";
  const cols = [state.cur, state.base].map((c) => c?.result?.district).filter(Boolean);
  const both = cols.length === 2;
  const byStage = state.costView !== "category";
  // どちらかにしかない工程（手造材の直取りなど）も行に出す。出さないと差の内訳が合計に合わない。
  const stageOf = (d, id) => d.costs.rows.find((r) => r.id === id);
  const stageWait = (d, id) => (stageOf(d, id) ? stageOf(d, id).waitingLabor + stageOf(d, id).waitingDepreciation : 0);
  const stages = rowOrder.filter((id) => cols.some((d) => stageOf(d, id)));
  const category = (id) => [t(`cost.${id}`), (d) => d.costs.byCategory[id],
    { labor: (d) => d.costs.waiting.labor, depreciation: (d) => d.costs.waiting.machines }[id], "cost", id];
  const lines = byStage
    ? [...stages.map((id) => [rowName(id), (d) => (stageOf(d, id) ? stageOf(d, id).labor + stageOf(d, id).depreciation : 0) + stageWait(d, id), (d) => stageWait(d, id), "stage", id]),
      ...costCategories.slice(2).map(category)]
    : costCategories.map(category);
  const row = (label, get, cls = "", wrap = (text) => text) => {
    const values = cols.map(get);
    return `<tr class="${cls}"><th scope="row">${label}</th>${values.map((v) => `<td>${wrap(tenThousand(v))}</td>`).join("")}${
      both && byStage ? `<td>${wrap(signed(values[0] - values[1], tenThousand))}</td>` : ""}</tr>`;
  };
  // うち待ち時間相当額は、上の行に含まれる額なので括弧で包む。どちらのシナリオにも待ちがなければ出さない。
  const columns = 1 + cols.length + (both && byStage ? 1 : 0);
  const body = lines.map(([label, get, wait, kind, id]) => row(rowButton(state, kind, id, label), get)
    + (wait && cols.some((d) => wait(d) >= 0.5) ? row(t("cost.waiting"), wait, "part", (text) => t("cost.subValue", { value: text })) : "") + detailRow(state, kind, id, columns)).join("");
  const head = `<tr><th></th><th><span class="swatch sw-cur"></span>${t(state.base ? "col.a" : "col.only")}</th>${both ? `<th><span class="swatch sw-base"></span>${t("col.b")}</th>` : ""}${both && byStage ? `<th>${t("cost.col.diff")}</th>` : ""}</tr>`;
  const views = `<span class="seg cost-views" role="group" aria-label="${t("cost.viewLabel")}"><button type="button" data-action="cost-view" data-view="stage" aria-pressed="${byStage}">${t("cost.byStage")}</button>
      <button type="button" data-action="cost-view" data-view="category" aria-pressed="${!byStage}">${t("cost.byCategory")}</button></span>`;
  const totals = cols.map((d) => man(d.costs.total));
  const summary = both ? t("cost.summaryBoth", { a: totals[0], b: totals[1] }) : t("cost.summaryOne", { total: totals[0] });
  return fold(state, "cost", "order-cost", t("cost.title"), summary, `${views}
    <div class="table-scroll"><table class="cmp even"><thead>${head}</thead><tbody>${body}${row(t("table.cost"), (d) => d.costs.total, "profit")}</tbody></table></div>`);
}

// 1年間の結果。A と B を並べる。経営体が違えば、確保済みの事業量や目標利益もそれぞれの値を使う。
// 確保済みの事業量が年間の生産能力を超えるときは、その利益は得られないので額を出さない。
// 目盛りの間隔を 1・2・5 × 10 の累乗にそろえる。
function niceStep(span, count) {
  const raw = span / count;
  const base = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].find((k) => k * base >= raw) * base;
}

// 事業量と利益の折れ線。線は 0 から年間の生産能力まで。線だけを SVG で引き伸ばし、点と文字は狭い画面でも縮まないように HTML で重ねる。
function volumeChart(cols) {
  const lines = cols.map((c, i) => ({ x: c.result.annual, target: c.input.business.targetProfit, cls: i ? "base" : "cur", name: t(i ? "col.b" : "col.a") }))
    .filter(({ x }) => x.year.capacity && x.capacity > 0);
  if (!lines.length) return "";
  // 確保済み事業量と目標利益は、A と B で同じなら1本、違えばそれぞれの色で引く。
  const distinct = (values) => {
    const list = values.filter(({ v }) => v !== null && v !== 0);
    return list.length === cols.length && new Set(list.map(({ v }) => v)).size === 1 ? [{ v: list[0].v, cls: "", name: "" }] : list.map((x) => ({ ...x, name: cols.length > 1 ? x.name : "" }));
  };
  const own = (get) => distinct(cols.map((c, i) => ({ v: get(c), cls: i ? "base" : "cur", name: t(i ? "col.b" : "col.a") })));
  const secureds = own((c) => c.result.annual.salesVolume);
  const targets = own((c) => c.input.business.targetProfit);
  const xMax = Math.max(0, ...secureds.map(({ v }) => v), ...lines.map(({ x }) => x.capacity)) * 1.04;
  const profits = lines.flatMap(({ x }) => [-x.fixed.total, x.year.capacity.profit]);
  const top = Math.max(0, ...targets.map(({ v }) => v), ...profits);
  const bottom = Math.min(0, ...profits);
  const pad = (top - bottom) * 0.1 || 1;
  const [yMax, yMin] = [top + pad, bottom - pad];
  const px = (v) => (v / xMax) * 100;
  const py = (p) => ((yMax - p) / (yMax - yMin)) * 100;
  const ticks = (min, max, step) => { const list = []; for (let k = Math.ceil(min / step); k * step <= max; k += 1) list.push(k * step || 0); return list; };
  const yTicks = ticks(yMin, yMax, niceStep(yMax - yMin, 7));
  const xTicks = ticks(0, xMax, niceStep(xMax, 8));
  const at = (v, p) => `left:${px(v)}%;top:${py(p)}%`;
  const dot = (cls, v, p) => `<i class="dot ${cls}" style="${at(v, p)}"></i>`;
  const both = lines.length > 1;
  // 図の文字は名前だけにし、数字は下の表で読む。折れ線は左下から右上へ通るので、点の左上と右下に置けば線に重ならない。
  const label = (cls, text, v, p) => `<span class="pt ${cls}" style="${at(v, p)}">${text}</span>`;
  // 狭い画面では、無くても線の見分けがつく部分の文字を出さない。
  const wide = (text) => `<span class="wide-only">${text}</span>`;
  const within = (get) => lines.map(({ x, cls, target }) => ({ cls, target, v: get(x)?.volume, cap: x.capacity })).filter(({ v, cap }) => v !== undefined && v <= cap);
  const zero = within((x) => x.breakEven);
  const goal = within((x) => x.required).filter(({ target }) => target);
  const ends = lines.map(({ x, cls, name }) => ({ cls, name, v: x.capacity, p: x.year.capacity.profit }));
  // 生産能力の文字は、同じ事業量で利益の多い線を上、少ない線を下にする。
  const shared = Math.min(...ends.map(({ v }) => v));
  const heights = lines.map(({ x }) => shared * x.margin.total - x.fixed.total);
  const above = (i) => heights.every((h, j) => h < heights[i] || (h === heights[i] && i <= j));
  // 目標利益が生産能力いっぱいの利益に近いときは、生産能力の文字にぶつからないように線に沿って左へずらす。
  const goalMarks = targets.map(({ v: target, name }) => {
    const points = goal.filter((g) => g.target === target);
    const text = `${name}${name ? " " : ""}${t("annual.goal")}`;
    const crowded = ends.some(({ p }) => Math.abs(py(p) - py(target)) < 10);
    return `<span class="goal-line" style="top:${py(target)}%"></span>${!points.length ? label("start", text, 0, target) : label(crowded ? "over shift" : "over", text, Math.min(...points.map(({ v }) => v)), target)}`;
  }).join("");
  // 読み取るのは事業量なので、点から横軸まで縦線を下ろす。損益分岐点の文字は、折れ線の通らない縦線の下の端に置く。
  const drop = (cls, v, p) => `<span class="drop ${cls}" style="left:${px(v)}%;top:${py(p)}%"></span>`;
  const foot = (cls, text, v, left) => `<span class="pt foot ${cls} ${left ? "left" : ""}" style="left:${px(v)}%">${text}</span>`;
  const zeroAt = zero.map(({ v }) => v);
  const zeroLabel = !zero.length ? "" : px(Math.min(...zeroAt)) > 28 ? foot("", t("annual.breakEven"), Math.min(...zeroAt), true) : foot("", t("annual.breakEven"), Math.max(...zeroAt), false);
  // 確保済み事業量の文字は上に置く。生産能力の文字が近くて重なるときだけ下に置く。
  const securedMarks = secureds.map(({ v, cls, name }, i) => {
    const crowdedTop = i > 0 || ends.some((e) => Math.abs(px(e.v) - px(v)) < 30 && py(e.p) < 25);
    return `<span class="vline secured-line ${cls}" style="left:${px(v)}%"></span>${foot(`secured ${crowdedTop ? "low" : ""}`, `${name}${name ? " " : ""}${t("annual.securedShort")}${wide(t("annual.securedRest"))}`, v, px(v) > 32)}`;
  }).join("");
  const marks = `${zero.map(({ cls, v }) => drop(cls, v, 0)).join("")}${goal.map(({ cls, v, target }) => drop(`${cls} goal`, v, target)).join("")}
      ${zero.map(({ cls, v }) => dot(cls, v, 0)).join("")}${zeroLabel}
      ${goalMarks}${goal.map(({ cls, v, target }) => dot(`${cls} goal`, v, target)).join("")}
      ${ends.map(({ cls, name, v, p }, i) => dot(cls, v, p) + label(above(i) ? "over" : "below", both ? `${name}${wide(` ${t("annual.capacityShort")}`)}` : t("annual.capacityShort"), v, p)).join("")}
      ${securedMarks}`;
  const paths = [...lines].reverse().map(({ x, cls }) => `<line class="${cls}" x1="0" y1="${py(-x.fixed.total)}" x2="${px(x.capacity)}" y2="${py(x.year.capacity.profit)}"/>`).join("");
  return `<div class="volume-chart"><div class="axis-name">${t("annual.axisProfit")}</div>
    <div class="plot">
      ${yTicks.map((p) => `<span class="grid ${p === 0 ? "zero" : ""}" style="top:${py(p)}%"></span><span class="ytick" style="top:${py(p)}%">${fmt(p / 10000)}</span>`).join("")}
      ${xTicks.map((v, i) => `<span class="xtick ${i % 2 ? "odd" : ""}" style="left:${px(v)}%">${fmt(v)}</span>`).join("")}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>
      ${marks}
    </div>
    <div class="axis-name x">${t("annual.axisVolume")}</div></div>`;
}

// 確保済みの事業量をこなせない理由（こなせるなら null）
const blocked = (x) => (x.shortages.length ? t("annual.blockedShortage")
  : x.salesVolume !== null && x.salesVolume > x.capacity + 1e-6 ? t("annual.blocked", { capacity: m3(x.capacity) }) : null);

// 1年間の結果を1つの額で表すとき（狭い画面の下の帯）：確保済みの事業量があればその利益、無ければ生産能力いっぱいの利益
export function annualProfit(x, before) {
  const secured = x.salesVolume !== null;
  return { name: t(secured ? "annual.securedProfit" : "annual.capacityProfit"), blocked: secured ? blocked(x) : null,
    value: (secured ? x.year.secured : x.year.capacity)?.profit ?? null, before: before?.[secured ? "securedProfit" : "capacityProfit"] ?? null };
}

export function annualPanel(state) {
  const cols = [state.cur, state.base].filter(Boolean);
  if (!cols.length || cols.some((c) => !c.result)) return "";
  const prev = state.before;
  const both = cols.length === 2;
  const each = (fn) => cols.map((c, i) => fn(c.result.annual, c, i));
  const secured = cols.some((c) => c.result.annual.salesVolume !== null);
  const target = cols.some((c) => c.input.business.targetProfit > 0);
  const head = `<thead><tr><th></th><th><span class="swatch sw-cur"></span>${t(both ? "col.a" : "col.only")}</th>${both ? `<th><span class="swatch sw-base"></span>${t("col.b")}</th><th>${t("col.diff")}</th>` : ""}</tr></thead>`;
  const row = (label, get, render, { op = "", cls = "", goodUp = null, key = null, sub = null } = {}) => {
    const values = each(get);
    const cells = values.map((v, i) => `<td>${v === null || v === undefined ? "—" : typeof v === "string" ? v : render(v)}${sub && typeof v === "number" ? `<small class="sub-value">${sub(v, cols[i])}</small>` : ""}${key && typeof v === "number" ? beforeNote(prev?.[key], v, render) : ""}</td>`).join("");
    const numbers = values.every((v) => typeof v === "number");
    const diff = !both ? "" : !numbers ? "<td></td>" : goodUp === null ? `<td>${signed(values[0] - values[1], render)}</td>` : diffCell(values[1], values[0], render, goodUp);
    return `<tr class="${cls}"><th scope="row"><span class="op">${op}</span>${label}</th>${cells}${diff}</tr>`;
  };
  const table = (rows) => `<div class="table-scroll"><table class="cmp even year">${head}<tbody>${rows.join("")}</tbody></table></div>`;
  const pct = (x) => t("unit.percent", { v: fmt(x * 100, 1) });
  const margin = (pick) => (x) => (x.margin ? pick(x.margin) : null);
  const yearRows = (yearOf, blocked = () => null) => {
    const of = (pick) => (x) => (blocked(x) || !yearOf(x) ? null : pick(yearOf(x)));
    return [
      row(t("annual.yearVolume"), (x) => yearOf(x)?.volume ?? null, perYear),
      row(t("annual.yearSales"), of((y) => y.sales), man),
      row(t("annual.yearSubsidy"), of((y) => y.subsidy), man, { op: t("op.plus") }),
      row(t("annual.yearRevenue"), of((y) => y.revenue), man, { op: t("op.equals"), cls: "sum" }),
      row(t("annual.yearOwner"), of((y) => y.ownerDelivery), man, { op: t("op.minus") }),
      row(t("annual.yearVariable"), of((y) => y.variable), man, { op: t("op.minus") }),
      row(t("annual.yearFixed"), of((y) => y.fixed), man, { op: t("op.minus") }),
      row(t("annual.yearProfit"), (x) => (blocked(x) ? `<span class="err">${blocked(x)}</span>` : yearOf(x)?.profit ?? null), man, { op: t("op.equals"), cls: "profit", goodUp: true }),
      row(t("annual.yearRate"), of((y) => y.profitRate), pct),
    ];
  };
  const list = (fn) => each(fn).map((text, i) => (text ? `<li>${both ? t("annual.of", { name: t(i ? "col.b" : "col.a"), text }) : text}</li>` : "")).join("");
  const reasons = list((x) => (x.required ? "" : t("table.requiredReason", { reasons: t(`required.${x.requiredReason}`) })));
  // 生産能力いっぱいまで働いても届かないときは、図に点が出ないので、その理由を書く。
  const unreachable = list((x) => {
    const over = (point) => !x.shortages.length && point && point.volume > x.capacity + 1e-6;
    return over(x.breakEven) ? t("annual.belowBreakEven") : over(x.required) ? t("annual.unreachable") : "";
  });
  const shortages = list((x) => (x.shortages.length ? t("annual.shortages", { list: commas(x.shortages.map(shortageText)) }) : ""));
  // 不足があるときは班を1つも組めず、保有する全部が余りになるので、余りは出さない
  const idle = list((x) => {
    if (x.shortages.length) return "";
    const items = [x.unusedWorkers > 0 ? t("annual.idleWorkers", { n: x.unusedWorkers }) : null,
      ...Object.entries(x.unusedMachines).map(([type, n]) => t("annual.machineCount", { machine: machineName(type), n }))].filter(Boolean);
    return x.owned.mode === "entered" && items.length ? t("annual.idle", { list: esc(commas(items)) }) : "";
  });
  const yen1 = (v) => fmt(v);
  // 事業量は面積で入れるので、結果の材積にも同じ換算の面積を添える
  const area = (v, c) => t("unit.haValue", { v: fmt(v / c.input.business.volumePerHectare, 1) });
  const usesRoad = cols.some((c) => c.input.business.roadLengthPerHectare > 0);
  const roadNote = list((x, c) => {
    if (!(c.input.business.roadLengthPerHectare > 0)) return c.input.district.roadLength > 0 ? t("annual.roadNotSet") : "";
    // 班を組めないときは、開設より先に不足を直す
    return !x.shortages.length && Math.max(x.salesVolume ?? 0, x.capacity) > x.road.limitVolume + 1e-6
      ? t("annual.roadOver", { volume: perYear(x.road.limitVolume), area: area(x.road.limitVolume, c) }) : "";
  });
  const notes = (...keys) => `<ul class="note plain">${keys.filter(Boolean).map((key) => `<li>${t(key)}</li>`).join("")}</ul>`;
  // 固定費には会社全体の一般管理費が入るので、主語は経営体。班の数は、保有する人数と台数を指定しないときは1班になる
  const titles = cols.map((c) => esc(t("annual.titleOf", { business: c.business.name })));
  const sites = cols.map((c) => esc(t("annual.heading", { district: c.district.name, crew: c.crew.name,
    size: c.result.annual.shortages.length ? peopleText(c.plan) : t("annual.crewSize", { people: peopleText(c.plan), teams: fmt(c.result.annual.teams) }) })));
  const heading = state.compare
    ? `<h2>${t("annual.compareTitle")}</h2><ul class="annual-of">${sites.map((x, i) => `<li>${both ? t("annual.of", { name: t(i ? "col.b" : "col.a"), text: `${titles[i]}${t("list.slash")}${x}` }) : `${titles[i]}${t("list.slash")}${x}`}</li>`).join("")}</ul>`
    : `<h2>${titles[0]}</h2><p class="annual-of">${sites[0]}</p>`;
  return `<section class="panel annual">${heading}<p class="note">${t("annual.scope")}</p>
    ${volumeChart(cols)}
    ${reasons ? `<ul class="note">${reasons}</ul>` : ""}${unreachable ? `<ul class="note">${unreachable}</ul>` : ""}${shortages ? `<ul class="err">${shortages}</ul>` : ""}${roadNote ? `<ul class="note plain road-note">${roadNote}</ul><p class="note">${inputLink(state, "#business/terms", t("link.business"))}</p>` : ""}
    ${table([
      row(t("annual.breakEvenRow"), (x) => x.breakEven?.volume ?? null, perYear, { goodUp: false, key: "breakEven", sub: area }),
      ...(target ? [row(t("annual.required"), (x, c) => (c.input.business.targetProfit > 0 ? x.required?.volume ?? null : null), perYear, { goodUp: false, key: "required", sub: area })] : []),
      row(t("annual.capacityRow"), (x) => x.capacity, perYear, { goodUp: true, key: "capacity", sub: area }),
      row(t("annual.capacityProfit"), (x) => x.year.capacity?.profit ?? null, man, { goodUp: true, key: "capacityProfit" }),
      ...(!secured ? [] : [row(t("annual.securedProfit"), (x) => (blocked(x) ? `<span class="err">${blocked(x)}</span>` : x.year.secured?.profit ?? null), man, { goodUp: true, key: "securedProfit" })]),
    ])}
    ${!secured ? `<p class="note">${inputLink(state, "#business/terms", t("annual.yearNoSecured"))}</p>` : ""}
    <details class="more" ${state.open.annualYear ? "open" : ""} data-open="annualYear"><summary>${t("annual.yearTitle")}</summary>
      ${!secured ? "" : `<h3>${t("annual.year.secured")}</h3>${table(yearRows((x) => x.year.secured, blocked))}`}
      <h3>${t("annual.year.capacity")}</h3>${table(yearRows((x) => x.year.capacity))}
    </details></section>
    <section class="panel annual"><h2>${t("annual.partsTitle")}</h2>
    ${table([
      row(t("annual.fixed"), (x) => x.fixed.total, man, { cls: "sum", goodUp: false, key: "fixed" }),
      row(t("annual.part.labor"), (x) => x.fixed.labor, man, { cls: "part" }),
      row(t("annual.part.depreciation"), (x) => x.fixed.depreciation, man, { cls: "part" }),
      row(t("annual.part.management"), (x) => x.fixed.management, man, { cls: "part" }),
      row(t("annual.marginPerM3"), margin((m) => m.total), yen1, { op: t("op.divide"), cls: "sum", goodUp: true, key: "margin" }),
      row(t("annual.part.price"), margin((m) => m.averagePrice), yen1, { cls: "part" }),
      row(t("annual.part.subsidy"), margin((m) => m.subsidy), yen1, { cls: "part", op: t("op.plus") }),
      ...(usesRoad ? [row(t("annual.roadSubsidy"), margin((m) => m.roadSubsidy), yen1, { cls: "part", op: t("op.plus") })] : []),
      row(t("annual.yearOwner"), margin((m) => m.owner + m.delivery + m.salesExpense), yen1, { cls: "part", op: t("op.minus") }),
      row(t("annual.part.variable"), margin((m) => m.variable), yen1, { cls: "part", op: t("op.minus") }),
      row(t("annual.part.transport"), margin((m) => m.transport), yen1, { cls: "part", op: t("op.minus") }),
      ...(usesRoad ? [row(t("annual.part.road"), margin((m) => m.roadRunning), yen1, { cls: "part", op: t("op.minus") })] : []),
      row(t("annual.breakEven"), (x) => x.breakEven?.volume ?? null, perYear, { op: t("op.equals"), cls: "profit", goodUp: false }),
    ])}
    ${notes("annual.note.fixed", "annual.note.margin", target ? "annual.note.required" : null, "annual.note.price", "annual.note.transport", usesRoad ? "annual.note.road" : null)}</section>
    <section class="panel annual"><h2>${t("annual.capacityTitle")}</h2>
    ${table([
      row(t("annual.workDays"), (x, c) => c.input.business.workDays, days),
      row(t("annual.holdDays"), (x, c) => c.result.district.hold.days, days, { op: t("op.divide"), goodUp: false }),
      row(t("annual.siteVolume"), (x, c) => c.result.district.volumes.salesVolume, m3, { op: t("op.times") }),
      ...(cols.some((c) => c.result.annual.owned.mode === "entered") ? [row(t("annual.teamCount"), (x) => x.teams, (v) => t("unit.teams", { v: fmt(v) }), { op: t("op.times"), goodUp: true })] : []),
      row(t("annual.capacity"), (x) => x.capacity, perYear, { op: t("op.equals"), cls: "profit", goodUp: true }),
    ])}
    ${notes("annual.note.sites", "annual.note.hold")}${idle ? `<ul class="note">${idle}</ul>` : ""}</section>
    ${cols.some((c) => c.result.annual.overheadRecovery) ? `<section class="panel annual"><h2>${t("annual.overheadTitle")}</h2>
    ${table([
      row(t("annual.overheadRecovered"), (x) => x.overheadRecovery?.recovered ?? null, man),
      row(t("annual.overheadTotal"), (x) => x.overheadRecovery?.management ?? null, man, { op: t("op.minus") }),
      row(t("annual.overheadDiff"), (x) => x.overheadRecovery?.difference ?? null, man, { op: t("op.equals"), cls: "profit", goodUp: true }),
    ])}</section>` : ""}`;
}
