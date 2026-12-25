// 左の入力：施業地・作業班とその詳細・経営体。
// 入力欄は data-path で保存データの場所を指す（d: このシナリオの施業地、b: 経営体、p: このシナリオ、k: 補正）。
// 入れていない欄は、使う値（経営体の値・初期値）をグレーの字（placeholder）で出す。
// 文は文言の表（web/text/ja.js）の district.*・crew.*・sales.*・subsidy.*・system.*・business.* に置く。

import { coefficients,
  crewTypes, defaultBusiness, defaultMachines, grades, measuredKeys, planWorkers, processChoice, readAdjustments, rowOrder, species, subsidyMethods, systemRows, unitProductivity, unitRows,
} from "../src/model/index.js";
import {
  assetName, commas, crewTypeName, dots, esc, fmt, machineName, man, managementLabel, rowName, sen, speciesName, t, workerNo,
} from "./text.js";

const get = (object, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), object);

// scale：画面の単位と保存データの単位の比（千円で入れる欄は 1000、万円で入れる欄は 10000。保存データと計算は円のまま）。
export function numberInput(path, value, placeholder, { unit = "", label = "", step = "any", min = 0, width = "", scale = 1 } = {}) {
  const toScreen = (v) => (typeof v === "number" && scale !== 1 ? Number((v / scale).toFixed(3)) : v);
  const shown = value === null || value === undefined ? "" : toScreen(value);
  return `<span class="inline"><input type="number" inputmode="decimal" data-path="${esc(path)}" value="${esc(shown)}"${scale !== 1 ? ` data-scale="${scale}"` : ""}
    placeholder="${esc(toScreen(placeholder) ?? "")}" step="${step}" min="${min}" aria-label="${esc(label)}" ${width ? `style="width:${width}"` : ""}>${unit ? `<small>${esc(unit)}</small>` : ""}</span>`;
}

// 積載材積の標準値 ＝ 最大積載質量 × 割合 ÷ 生比重
const loadStandard = (type) => {
  const c = coefficients.forwarder;
  return fmt(c.payloads[type] * c.payloadShare / c.density, 2);
};

// 作業道開設の日生産性：経営体の実測値、無ければ式の値 × 倍率
const roadStandard = (saved) => saved.adjustments?.measured?.road ?? coefficients.road.metersPerDay * (saved.adjustments?.k?.road ?? 1);

// 保存はスギの割合で、画面ではヒノキの割合で入れる（ほかの樹種はスギと同じ扱い）。
const hinokiOf = (sugi) => (typeof sugi === "number" ? Math.round((100 - sugi) * 1e6) / 1e6 : sugi);
export const field = (label, control, note = "") => `<label>${esc(label)}</label><div>${control}${note ? `<div class="note">${note}</div>` : ""}</div>`;
// 説明の注記を付けた欄（上部の「説明」で隠せる）

const select = (path, value, options, label) => `<select data-path="${esc(path)}" aria-label="${esc(label)}">${options
  .map(([v, text]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(text)}</option>`).join("")}</select>`;

const check = (path, value, label) => `<label class="check"><input type="checkbox" data-path="${esc(path)}" data-type="bool" ${value ? "checked" : ""}>${esc(label)}</label>`;

// 選択肢：[値, 文言の表の key の後ろ]
const options = (prefix, ids) => ids.map((id) => [id, t(`${prefix}.${id}`)]);

export function districtInput(state) {
  const { cur, saved } = state;
  if (!cur) return "";
  const { plan, district } = cur;
  const d = cur.input?.district;
  const res = cur.result?.district;

  const vol = res?.volumes;
  // 樹種の割合は生産物の区分で入れるので、入れ忘れに気づけるよう施業地の見出しにも出す
  const shareGiven = !(district.sugiShare === null || district.sugiShare === undefined);
  const summary = d ? t("district.summary", { standing: fmt(d.standingTotal), hinoki: `${fmt(100 - d.sugiShare)}%${shareGiven ? "" : t("district.shareFromBusiness")}`, sales: fmt(vol?.salesVolume), distance: fmt(d.distance) }) : "";
  // 前の版のデータは林齢でなく齢級を持つ。計算に使っているので、その齢級の林齢（1齢級は5年）をグレーの数字で見せる
  const oldAge = d?.subsidy?.age ? d.subsidy.age * 5 : "";
  const treeVolume = d && res && res.rows.length && cur.result ? fmt(state.treeVolume("sugi", d), 3) : "—";
  const trees = `<div class="fields">
      ${field(t("district.area"), numberInput("d:area", district.area, res ? fmt(res.area, 1) : "", { unit: "ha", label: t("district.area") }),
          district.area === null || district.area === undefined ? t("district.areaBlank", { volume: fmt(cur.input?.business.volumePerHectare) }) : "")}
      ${field(t("subsidy.standAge"), numberInput("d:subsidy.standAge", district.subsidy?.standAge, oldAge, { unit: t("unit.years"), label: t("subsidy.standAge"), step: 1, min: 1 }))}
      ${field(t("district.standingTotal"), numberInput("d:standingTotal", district.standingTotal, "0", { unit: "m³", label: t("district.standingTotal"), width: "5.4rem" }))}
      ${field(t("district.dbh"), numberInput("d:dbh", district.dbh, d?.dbh, { unit: "cm", label: t("district.dbh"), width: "4.4rem" }))}
      ${field(t("district.height"), numberInput("d:height", district.height, d?.height, { unit: "m", label: t("district.height"), width: "4.4rem" }))}
      ${field(t("district.col.treeVolume"), `<span>${treeVolume}</span>`)}
    </div>`;
  const conditions = `
    <details class="panel" ${state.open.conditions ? "open" : ""} data-open="conditions">
      <summary>${t("district.conditions")} <small>${esc(summary)}</small></summary>
      
      ${trees}
      <div class="fields">
        ${field(t("subsidy.method"), select("d:subsidy.thinning", d?.subsidy?.thinning ?? district.subsidy?.thinning, options("subsidyMethod", subsidyMethods), t("subsidy.method")))}
        ${field(t("district.distance"), numberInput("d:distance", district.distance, d?.distance, { unit: t("district.distanceUnit"), label: t("district.distance") }))}
        ${field(t("district.haulDistance"), numberInput("d:haulDistance", district.haulDistance, d?.haulDistance, { unit: t("district.haulDistanceUnit"), label: t("district.haulDistance") }))}
        ${field(t("district.roadLength"), numberInput("d:roadLength", district.roadLength, d?.roadLength, { unit: "m", label: t("district.roadLength") }))}
        ${field(t("subsidy.roadSlope"), numberInput("d:subsidy.roadSlope", district.subsidy?.roadSlope, d?.subsidy?.roadSlope, { unit: t("unit.degrees"), label: t("subsidy.roadSlope") }))}
        ${field(t("district.roadDaily"), numberInput("d:roadDaily", district.roadDaily, fmt(roadStandard(saved), 1), { unit: t("unit.mPerDay"), label: t("district.roadDaily") }))}
      </div>
    </details>`;

  // state.left があるときは、左の欄を「施業地」「班」「材と売上」に分けて出す
  const show = (id) => !state.left || state.left === id;
  const seg = state.left ? `<span class="seg left-seg" role="group">${["district", "crew", "sales"].map((id) => `<button type="button" data-action="left" data-view="${id}" aria-pressed="${state.left === id}">${t(`fig.left.${id}`)}</button>`).join("")}</span>` : "";
  return `${seg}<div class="panel editing-panel"><div class="editing"><span class="swatch sw-cur"></span><label for="plan-name">${t("editing")}</label>
      <input id="plan-name" data-path="p:name" data-type="text" value="${esc(plan.name)}"></div></div>
    ${show("district") ? conditions + baseConditions(state) : ""}${show("crew") ? crewInput(state) + systemInput(state) : ""}${show("sales") ? salesInput(state) + baseSales(state) + subsidyInput(state) + perM3Input(state, "ownerPayment") + perM3Input(state, "delivery") : ""}`;
}

// シナリオBで値が違うところは、Aの欄の下に出す（直すときは A と B を入れ替える）。
const baseBlock = (items) => (items.length ? `<div class="panel base-diff"><h2><span class="swatch sw-base"></span>${t("fig.baseDiff")}</h2><ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "");

// 補助の単価は齢級で決まるので、違いは齢級で書く
export const ageText = (subsidy) => (subsidy.age ? t("subsidy.ageValue", { age: subsidy.age }) : t("changes.noAge"));

function baseConditions(state) {
  const a = state.cur.input?.district;
  const b = state.base?.input?.district;
  if (!a || !b) return "";
  const area = (d) => (d.area === null ? t("changes.areaBlank") : t("unit.haValue", { v: fmt(d.area, 1) }));
  const items = a.area === b.area ? [] : [t("fig.value", { name: t("district.area"), value: area(b) })];
  items.push(...[["standingTotal", "m³"], ["dbh", "cm"], ["height", "m"], ["distance", "m"], ["haulDistance", "km"], ["roadLength", "m"]]
    .map(([key, unit]) => [key, unit, a[key], b[key]])
    .filter(([, , x, y]) => x !== y).map(([key, unit, , y]) => t("fig.value", { name: t(`district.${key}`), value: `${fmt(y, 1)} ${unit}` })));
  if (a.subsidy.roadSlope !== b.subsidy.roadSlope) items.push(t("fig.value", { name: t("subsidy.roadSlope"), value: `${fmt(b.subsidy.roadSlope)}${t("unit.degrees")}` }));
  const daily = (d) => (d.roadDaily === null ? t("district.roadDailyBlank") : `${fmt(d.roadDaily, 1)} ${t("unit.mPerDay")}`);
  if (a.roadDaily !== b.roadDaily) items.push(t("fig.value", { name: t("district.roadDaily"), value: daily(b) }));
  if (a.subsidy.thinning !== b.subsidy.thinning) items.push(t("fig.value", { name: t("subsidy.method"), value: t(`subsidyMethod.${b.subsidy.thinning}`) }));
  if (a.subsidy.age !== b.subsidy.age) items.push(t("fig.value", { name: t("subsidy.standAge"), value: ageText(b.subsidy) }));
  return baseBlock(items);
}

function baseSales(state) {
  const a = state.cur.input?.district;
  const b = state.base?.input?.district;
  if (!a || !b) return "";
  const shares = (d) => ({ sugi: d.sugiShare - d.otherShare, hinoki: 100 - d.sugiShare, other: d.otherShare });
  const shareItems = species.filter((s) => Math.abs(shares(a)[s] - shares(b)[s]) > 1e-9)
    .map((s) => t("fig.value", { name: t("business.mixOf", { species: speciesName(s) }), value: t("unit.percentValue", { v: fmt(shares(b)[s]) }) }));
  const items = species.flatMap((s) => grades.flatMap((g) => [
    ...(a.species[s].ratios[g] === b.species[s].ratios[g] ? [] : [t("fig.value", { name: t("sales.ratioOf", { species: speciesName(s), g }), value: t("unit.percentValue", { v: fmt(b.species[s].ratios[g] * 100) }) })]),
    ...(a.species[s].prices[g] === b.species[s].prices[g] ? [] : [t("fig.value", { name: t("sales.priceOf", { species: speciesName(s), g }), value: t("unit.yenPerM3Value", { v: fmt(b.species[s].prices[g]) }) })]),
  ]));
  return baseBlock([...shareItems, ...items]);
}

// 所有者返却金と木材運搬費。生産物の売り方では決まらないので、生産物の表と分けて1つずつ枠にする
function perM3Input(state, key) {
  const a = state.cur.input?.district;
  const b = state.base?.input?.district;
  const name = t(`business.${key}`);
  const theirs = !a || !b || a[key] === b[key] ? [] : [t("fig.value", { name, value: t("unit.yenPerM3Value", { v: fmt(b[key]) }) })];
  return `<section class="panel" id="district-${key}"><h2>${name}</h2>
    ${numberInput(`d:${key}`, state.cur.district[key], a?.[key], { unit: t("unit.yenPerM3"), label: name })}
    <p class="note"><a href="#business/terms">${t("link.business")}</a></p>
  </section>${baseBlock(theirs)}`;
}

const processChoices = ["processor-025", "processor-045", "chainsaw", "mixed-025"];
const machineOptions = (types) => types.map((type) => [type, machineName(type)]);

// 班の人数は計算と同じ数え方にする：作業道開設延長やウインチの材積割合が 0 なら、その工程だけの担当者を入れない。
const roadUsed = (c) => (c.input?.district.roadLength ?? 0) > 0;
const idleRows = (c) => [...(roadUsed(c) ? [] : ["road"]), ...(c.input?.district.field.winchShare === 0 ? ["winch"] : [])];
const activeWorkers = (c) => new Set(c.plan.rows.filter((r) => !idleRows(c).includes(r.id)).flatMap((r) => r.workers));
export const crewSize = (c) => activeWorkers(c).size;

function crewInput(state) {
  const { plan } = state.cur;
  const rows = systemRows(plan);
  const workers = planWorkers(plan);
  const byId = Object.fromEntries(plan.rows.map((r) => [r.id, r]));
  // 減らす人を取り違えないように、番号のすぐ下に「−」を置く。最後の列の右は「＋」
  const head = workers.map((w) => `<th class="c">${esc(workerNo(w))}<button type="button" class="icon" data-action="remove-worker" data-worker="${esc(w)}"
    aria-label="${esc(t("crew.removeWorker", { worker: workerNo(w) }))}" title="${esc(t("crew.removeWorker", { worker: workerNo(w) }))}" ${workers.length <= 1 ? "disabled" : ""}>${t("crew.removeMark")}</button></th>`).join("")
    + `<th class="c"><button type="button" class="icon" data-action="add-worker" aria-label="${esc(t("crew.addWorker"))}" title="${esc(t("crew.addWorker"))}">${t("crew.addMark")}</button></th>`;
  // 機械を選べる工程は、その場で選ぶ欄にする。ほかの工程の機械はテンプレートで決まる
  const typeOf = (row) => row.machines[0]?.split(":")[0];
  const pick = {
    process: () => select("m:process", processChoice(plan), options("processChoice", processChoices), t("system.processMachine")),
    carry: (row) => select("m:carry", typeOf(row), machineOptions(["forwarder-4t", "forwarder-6t"]), t("system.carryMachine")),
    cable: (row) => select("m:cable", typeOf(row), machineOptions(["tower", "swing"]), t("system.cableMachine")),
  };
  const machineOf = (row) => (!row.machines.length ? "" : pick[row.id]?.(row) ?? `<small>${esc(dots(row.machines.map(assetName)))}</small>`);
  const body = rows.map((id) => {
    const row = byId[id] ?? { id, workers: [], machines: [] };
    const cells = workers.map((w) => `<td class="c"><input type="checkbox" data-action="toggle-worker" data-row="${id}" data-worker="${esc(w)}"
      aria-label="${esc(t("crew.cell", { row: rowName(id), worker: workerNo(w) }))}" ${row.workers.includes(w) ? "checked" : ""}></td>`).join("");
    return `<tr><th scope="row">${rowName(id)}${machineOf(row)}</th>${cells}<td></td></tr>`;
  }).join("");
  const typeName = crewTypeName(plan.crewTypeId);
  const res = state.cur.result;
  const owned = res?.district.owned;
  const size = crewSize(state.cur);
  const active = activeWorkers(state.cur);
  const idleNotes = idleRows(state.cur).map((id) => {
    const idle = (plan.rows.find((r) => r.id === id)?.workers ?? []).filter((w) => !active.has(w)).map(workerNo);
    return idle.length ? `<p class="note">${t(`crew.idle.${id}`, { workers: esc(dots(idle)) })}</p>` : "";
  }).join("");
  const counts = rows.map((id) => [id, byId[id]?.workers.length ?? 0]).filter(([, n]) => n > 0);
  const sharedWorkers = workers.filter((w) => plan.rows.filter((r) => r.id !== "road" && r.workers.includes(w)).length > 1).length;
  const diff = typeDiff(plan);
  const shortages = res?.annual.shortages ?? [];
  const rowCounts = dots(counts.map(([id, n]) => t("crew.rowCount", { row: rowName(id), n })));
  return `<details class="panel" ${(state.open.crew ?? !state.narrow) ? "open" : ""} data-open="crew">
    <summary>${t("crew.title")} <small>${t("crew.summary", { type: esc(typeName), n: size })}</small></summary>
    <div class="fields">${field(t("crew.type"), select("p:crewTypeId", plan.crewTypeId, Object.keys(crewTypes).map((id) => [id, crewTypeName(id)]), t("crew.type")))}</div>
    <div class="table-scroll"><table class="crew"><thead><tr><th>${t("crew.col.stage")}</th>${head}</tr></thead><tbody>${body}</tbody></table></div>
    ${owned?.mode === "entered" ? `<p class="note">${t("crew.ownedCount", { owned: fmt(owned.workers), crew: size })}</p>` : ""}
    ${idleNotes}
    ${diff.length ? `<p class="note">${t("crew.fromType", { type: esc(typeName), diff: esc(commas(diff)) })}</p>` : ""}
    ${shortages.length ? `<p class="err">${commas(shortages.map(shortageText))}</p>` : ""}
  </details>`;
}

export function shortageText(s) {
  if (s.kind === "road") return t("shortage.road");
  return s.kind === "workers" ? t("shortage.workers", { needed: s.needed, owned: s.owned })
    : t("shortage.machines", { machine: machineName(s.type), needed: s.needed, owned: s.owned });
}

function typeDiff(plan) {
  const type = crewTypes[plan.crewTypeId];
  if (!type) return [];
  const out = [];
  const list = (items) => dots(items.map(workerNo)) || t("none");
  for (const id of rowOrder) {
    const a = type.rows.find((r) => r.id === id) ?? { workers: [], machines: [] };
    const b = plan.rows.find((r) => r.id === id) ?? { workers: [], machines: [] };
    if (a.workers.length !== b.workers.length) out.push(t("crew.diff.count", { row: rowName(id), from: a.workers.length, to: b.workers.length }));
    else if (a.workers.join() !== b.workers.join()) out.push(t("crew.diff.workers", { row: rowName(id), from: list(a.workers), to: list(b.workers) }));
    if (a.machines.join() !== b.machines.join()) out.push(t("crew.diff.machines", { row: rowName(id), from: list(a.machines.map(assetName)), to: list(b.machines.map(assetName)) }));
  }
  return out;
}

// 樹種を横に並べた表。3つ目の列の見出しは、利用者が付ける名前の欄。
function speciesTable(otherName, rows) {
  const head = species.map((s) => (s === "other"
    ? `<th><input class="species-name" data-path="b:otherName" data-type="text" value="${esc(otherName ?? "")}" placeholder="${t("species.other")}" aria-label="${t("species.otherName")}"></th>`
    : `<th>${speciesName(s)}</th>`)).join("");
  return `<div class="table-scroll"><table class="species-table"><thead><tr><th></th>${head}</tr></thead><tbody>${rows
    .map(([label, cell]) => `<tr><th scope="row">${label}</th>${species.map((s) => `<td>${cell(s)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function salesInput(state) {
  const { district } = state.cur;
  const d = state.cur.input?.district;
  const res = state.cur.result?.district;
  const width = "4.6rem";
  const raw = (s) => district.species?.[s] ?? {};
  const share = (s) => {
    if (s === "sugi") return `<span class="auto">${d ? fmt(d.sugiShare - d.otherShare, 1) : "—"}</span>`;
    if (s === "hinoki") return numberInput("d:hinokiShare", hinokiOf(district.sugiShare), d ? fmt(100 - d.sugiShare) : "", { label: t("district.hinokiShare"), width });
    return numberInput("d:otherShare", district.otherShare, d ? fmt(d.otherShare) : "", { label: t("business.mixOf", { species: speciesName(s) }), width });
  };
  // 樹種の A／B／C は3つそろって初めて使う（1つでも空欄なら経営体の比率）。残材の表示も計算に使う比率から出す。
  const total = (s) => (d ? grades.reduce((sum, g) => sum + d.species[s].ratios[g] * 100, 0) : grades.reduce((sum, g) => sum + (raw(s).ratios?.[g] ?? 0), 0));
  const residue = (s) => (total(s) > 100 + 1e-9 ? `<span class="err" role="alert">${t("sales.over100", { total: fmt(total(s), 1) })}</span>`
    : `<small>${fmt(100 - total(s), 1)}%${res ? `<br>${t("unit.m3Value", { v: fmt(res.volumes.perSpecies[s].residue) })}` : ""}</small>`);
  const partial = species.filter((s) => {
    const n = grades.filter((g) => (raw(s).ratios?.[g] ?? null) !== null).length;
    return n > 0 && n < grades.length;
  });
  const rows = [[t("sales.row.share"), share],
    ...grades.flatMap((g) => [
      [t("sales.row.ratio", { g }), (s) => numberInput(`d:species.${s}.ratios.${g}`, raw(s).ratios?.[g], d ? fmt(d.species[s].ratios[g] * 100) : "", { label: t("sales.ratioOf", { species: speciesName(s), g }), width })],
      [t("sales.row.price", { g }), (s) => numberInput(`d:species.${s}.prices.${g}`, raw(s).prices?.[g], d ? d.species[s].prices[g] : "", { label: t("sales.priceOf", { species: speciesName(s), g }), width })],
    ]),
    [t("sales.row.residue"), residue]];
  const avg = res && res.volumes.salesVolume > 0 ? res.volumes.sales / res.volumes.salesVolume : null;
  return `<details class="panel" ${state.open.sales ? "open" : ""} data-open="sales">
    <summary>${t("sales.title")} <small>${t("sales.average", { price: avg === null ? "—" : t("unit.yenPerM3Value", { v: fmt(avg) }) })}</small></summary>
    ${speciesTable(state.saved.business?.otherName, rows)}
    ${partial.length ? `<p class="note">${t("sales.partial", { species: esc(dots(partial.map(speciesName))) })}</p>` : ""}
    <p class="note">${t("sales.note")} <a href="#business/sales">${t("link.business")}</a></p>
  </details>`;
}

function subsidyInput(state) {
  const { district } = state.cur;
  const s = { ...(state.cur.input?.district.subsidy ?? {}), ...(district.subsidy ?? {}) };
  const sub = state.cur.result?.district.subsidy;
  const head = !sub || sub.amount === 0 ? t("subsidy.none") : t("subsidy.amount", { amount: man(sub.amount) });
  const rateValue = state.cur.input?.business.subsidyRate;
  const rate = rateValue === null || rateValue === undefined ? t("subsidy.unset") : `${fmt(rateValue * 100)}%`;
  const roadSlope = state.cur.input?.district.subsidy.roadSlope;
  // 車両系の定性間伐は齢級で単価の列が決まるので、林齢が無いと補助を計算できない
  const noAge = s.thinningEligible && sub && !sub.thinningReady && state.cur.input.district.subsidy.age === null;
  return `<details class="panel" ${state.open.subsidy ? "open" : ""} data-open="subsidy">
    <summary>${t("subsidy.title")} <small>${esc(head)}</small></summary>
    <div class="fields">
      ${field(t("subsidy.thinning"), check("d:subsidy.thinningEligible", s.thinningEligible, t("subsidy.receive"))
        + (s.thinningEligible ? check("d:subsidy.satellite", s.satellite, t("subsidy.satelliteCheck")) : ""), noAge ? t("subsidy.needAge") : "")}
      ${field(t("subsidy.road"), check("d:subsidy.roadEligible", s.roadEligible, t("subsidy.receive"))
        + (s.roadEligible && roadSlope < 15 ? check("d:subsidy.obstacles", s.obstacles, t("subsidy.obstaclesCheck")) : ""))}
    </div>
    <p class="note">${t("subsidy.ratesNote", { rate })} <a href="#business/terms">${t("link.business")}</a></p>
  </details>`;
}

// 生産性の補正：A か B で使う工程と、値を入れてある工程だけを出す。実測値の薄い字は、式（× 倍率）の値。
function adjustInput(state) {
  const { k = {}, measured = {} } = state.saved.adjustments ?? {};
  const given = (v) => v !== null && v !== undefined;
  // 計算値は、倍率と実測値を使う前の値。シナリオA の施業地の条件で求める。
  const units = { ...(state.cur?.input ? unitProductivity({ ...state.cur.input, adjustments: readAdjustments().adjustments }) : {}),
    road: { daily: { all: coefficients.road.metersPerDay } } };
  const keyOf = Object.fromEntries(measuredKeys);
  const rows = unitRows.map(({ id, row, machines, workers }) => {
    const name = t(`adjust.${id}`);
    const key = keyOf[id];
    // 倍率が共通の行（木寄せの人数違い、フォワーダの大きさ違い）は、欄を1つにまとめる。
    const shared = unitRows.filter((r) => keyOf[r.id] === key).map((r) => r.id);
    const k1 = shared[0] !== id ? "" : `<td${shared.length > 1 ? ` rowspan="${shared.length}"` : ""}>${shared.every((x) => given(measured[x])) ? "—"
      : numberInput(`a:k.${key}`, k[key], "1", { label: t("adjust.kOf", { name: t(`adjust.${key}`) }), width: state.narrow ? "3.2rem" : "4rem" })}</td>`;
    const daily = units[id]?.daily ?? {};
    const unit = t(`adjust.unit.${["fell", "handBuck"].includes(id) ? "person" : id === "road" ? "road" : "machine"}`);
    const finite = ["all", "sugi", "hinoki"].filter((x) => Number.isFinite(daily[x]));
    const same = new Set(finite.map((x) => fmt(daily[x], 1))).size === 1;
    const calculated = !finite.length ? "—" : same ? fmt(daily[finite[0]], 1) : finite.map((x) => `${speciesName(x)} ${fmt(daily[x], 1)}`).join("<br>");
    // 狭い画面では、作業班の表と同じように機械を工程の下に書く
    const machine = dots(machines.map(machineName));
    return `<tr><th scope="row">${workers ? name : rowName(row)}${state.narrow ? `<small>${machine}</small></th>` : `</th><td>${machine}</td>`}<td class="r">${calculated}</td>${k1}
      <td>${numberInput(`a:measured.${id}`, measured[id], "", { unit, label: t("adjust.measuredOf", { name }), width: "4.4rem" })}</td></tr>`;
  }).join("");
  const f = state.saved.business?.forwarder ?? {};
  const types = Object.keys(coefficients.forwarder.payloads);
  const c = coefficients.forwarder;
  const forwarder = `<div class="fields">
      ${field(t("business.forwarder.condition"), select("b:forwarder.condition", f.condition ?? defaultBusiness.forwarder.condition, options("forwarderConditionChoice", ["nagano", "mie"]), t("business.forwarder.condition")))}
      ${types.map((type) => { const label = t("business.forwarder.loadOf", { machine: machineName(type) }); return field(label, numberInput(`b:forwarder.loads.${type}`, f.loads?.[type], loadStandard(type), { unit: t("unit.m3PerTrip"), label })); }).join("")}
    </div>
    <p class="note">${t("business.forwarder.note", { share: fmt(c.payloadShare * 100), density: c.density.toFixed(2) })}</p>`;
  return `<table class="adjust"><thead><tr>${state.narrow ? `<th>${t("crew.col.stage")}</th>` : `<th>${t("col.stage")}</th><th>${t("business.col.machine")}</th>`}<th class="r">${t("adjust.calculated")}</th><th>${t("adjust.k")}</th><th>${t("adjust.measured")}</th></tr></thead><tbody>${rows}</tbody></table>${forwarder}`;
}

// 作業班の下の「詳細」：施業地や作業のしかたで決まり、シナリオごとに変わる条件だけを置く。人と機械の力で決まる値は経営体に置く。
export function systemInput(state) {
  const { plan, district } = state.cur;
  const d = state.cur.input?.district;
  const f = { ...(d?.field ?? {}) };
  const raw = district.field ?? {};
  const isCable = plan.rows.some((r) => r.id === "cable");
  const fellFields = `
        ${field(t("system.direction"), select("d:field.direction", f.direction, options("directionChoice", ["standard", "downhill", "uphill", "mixed"]), t("system.direction")))}
        ${f.direction === "mixed" ? field(t("system.uphillShare"), numberInput("d:field.uphillShare", raw.uphillShare, fmt((f.uphillShare ?? coefficients.fell.standardUphillShare) * 100), { unit: "%", label: t("system.uphillShare") })) : ""}`;
  // 前の版で「自分の値」を入れたデータだけ、その欄を残す。新しく入れるときは生産性の補正を使う
  const oldSolo = f.soloWinch?.source === "input";
  const winchFields = `
        ${field(t("system.winchShare"), numberInput("d:field.winchShare", raw.winchShare, fmt((f.winchShare ?? 0.1) * 100), { unit: "%", label: t("system.winchShare") }))}
        ${oldSolo ? field(t("system.soloDaily"), numberInput("d:field.soloWinch.daily", raw.soloWinch?.daily, "", { unit: t("unit.m3PerDay"), label: t("system.soloDaily") }))
          + field(t("system.soloEvidence"), `<input data-path="d:field.soloWinch.evidence" data-type="text" value="${esc(raw.soloWinch?.evidence ?? "")}" aria-label="${t("system.soloEvidence")}">`) : ""}`;
  const cableFields = `
        ${field(t("system.cableDistance"), numberInput("d:field.cableDistance", raw.cableDistance, f.cableDistance, { unit: "m", label: t("system.cableDistanceLabel") }))}
        ${field(t("system.machineReach"), numberInput("d:field.machineReach", raw.machineReach, f.machineReach, { unit: "m", label: t("system.machineReach") }))}
        ${field(t("system.fellReach"), numberInput("d:field.fellReach", raw.fellReach, f.fellReach, { unit: "m", label: t("system.fellReach") }))}`;

  // 効く欄だけを出す（ウインチの材積割合は車両系、距離は架線系だけに効く）
  return `<details class="panel crew-detail" ${state.open.detail ? "open" : ""} data-open="detail"><summary>${t("system.title")}</summary>
    <div class="fields">${fellFields}${isCable ? cableFields : winchFields}
    </div></details>`;
}

export function businessInput(state) {
  const raw = state.saved.business ?? {};
  const b = state.cur?.input?.business;
  if (!b) return `<div class="panel"><p>${t("business.unavailable")}</p></div>`;
  const rt = state.cur.result?.district.rates;
  const machinesRaw = raw.machines ?? {};
  const types = Object.keys(defaultMachines);
  const machineTable = types.map((type) => {
    const m = b.machines[type];
    const r = machinesRaw[type] ?? {};
    const def = defaultMachines[type];
    const cell = (key, value, w = "5.6rem", scale = 1) => `<td>${numberInput(`b:machines.${type}.${key}`, r[key], value, { label: t("business.machineOf", { machine: machineName(type), item: t(`business.machine.${key}`) }), width: w, scale })}</td>`;
    return `<tr><th scope="row">${machineName(type)}</th>
      ${cell("purchasePrice", def.purchasePrice, "6rem", 1000)}${cell("purchaseSubsidy", m.purchaseSubsidy, "5.4rem", 1000)}
      ${cell("lifeYears", def.lifeYears, "3.6rem")}
      ${cell("repairRate", def.repairRate, "3.8rem")}${cell("ratedHours", def.ratedHours, "4.6rem")}
      ${cell("fuelPerDay", Math.round(m.fuelPerDay * 10) / 10, "6.6rem")}${cell("wearPerM3", def.wearPerM3, "4rem")}
      <td class="r">${rt ? fmt(rt.machines[type].daily) : "—"}</td></tr>`;
  }).join("");
  const mgmt = b.management;
  const g = (key, unit, value) => field(t(`business.${key}`), numberInput(`b:${key}`, get(raw, key), value, { unit, label: t(`business.${key}`) }));
  const g1000 = (key, unit, value) => field(t(`business.${key}`), numberInput(`b:${key}`, get(raw, key), value, { unit, label: t(`business.${key}`), scale: 1000 }));
  // 目標利益は結果の利益と見比べるので、結果と同じ万円で入れる。
  const targetProfit = field(t("business.targetProfit"), numberInput("b:targetProfit", get(raw, "targetProfit"), b.targetProfit, { unit: t("unit.manYenPerYear"), label: t("business.targetProfit"), scale: 10000 }));
  const ownedPanel = ownedInput(raw, types, state);
  const mix = b.mix;
  const productRows = [[t("sales.row.share"), (sp) => (sp === "sugi" ? `<span class="auto">${fmt(mix.sugi * 100, 1)}</span>`
    : numberInput(`b:mix.${sp}`, raw.mix?.[sp], fmt(mix[sp] * 100), { label: t("business.mixOf", { species: speciesName(sp) }), width: "5.4rem" }))],
  ...grades.flatMap((gr) => [
    [t("sales.row.ratio", { g: gr }), (sp) => numberInput(`b:ratios.${sp}.${gr}`, raw.ratios?.[sp]?.[gr], fmt(b.ratios[sp][gr] * 100), { label: t("sales.ratioOf", { species: speciesName(sp), g: gr }), width: "5.4rem" })],
    [t("sales.row.price", { g: gr }), (sp) => numberInput(`b:prices.${sp}.${gr}`, raw.prices?.[sp]?.[gr], b.prices[sp][gr], { label: t("sales.priceOf", { species: speciesName(sp), g: gr }), width: "5.4rem" })],
  ])];
  const unset = (value) => (value === null ? t("subsidy.unset") : fmt(value * 100));

  return `<p class="note business-scope">${t("business.scope")}</p>
    <details class="panel" ${(state.open["b-people"] ?? !state.narrow) ? "open" : ""} data-open="b-people" id="business-people"><summary>${t("business.people")}</summary>
      <div class="fields">
        ${g1000("salary", t("unit.thousandYenPerPersonYear"), b.salary)}
        ${g1000("benefits", t("unit.thousandYenPerPersonYear"), Math.round(b.benefits))}
        ${g("workDays", t("unit.daysPerYear"), b.workDays)}
      </div>
      <p class="note">${t("business.peopleNote", { labor: rt ? fmt(rt.labor) : "—", salary: sen(b.salary), benefits: sen(b.benefits), workDays: fmt(b.workDays) })}
        <a href="#sources/business">${t("sources.title")}</a></p>
    </details>
    <details class="panel" ${(state.open["b-overhead"] ?? !state.narrow) ? "open" : ""} data-open="b-overhead" id="business-overhead"><summary>${t("business.overhead")}</summary>
      <div class="fields">
        ${mgmt.map((item, i) => field(managementLabel(item, i), numberInput(`b:management.${i}.amount`, raw.management?.[i]?.amount, item.amount, { unit: t("unit.thousandYenPerYear"), label: managementLabel(item, i), scale: 1000 }))).join("")}
        ${field(t("business.overheadMethod"), select("b:overhead.method", b.overhead.method, options("overheadMethod", ["daily", "rate"]), t("business.overheadMethod")))}
        ${b.overhead.method === "rate" ? field(t("business.overheadRate"), numberInput("b:overhead.rate", raw.overhead?.rate, "", { unit: "%", label: t("business.overheadRate") })) : ""}
      </div>
      <p class="note">${t(b.overhead.method === "rate" ? "business.overheadNoteRate" : "business.overheadNote", { total: sen(b.managementTotal), workDays: fmt(b.workDays) })}</p>
    </details>
    <details class="panel" ${(state.open["b-machines"] ?? !state.narrow) ? "open" : ""} data-open="b-machines" id="business-machines"><summary>${t("business.machines")}</summary>
      <div class="table-scroll"><table class="machines-table"><thead><tr><th>${t("business.col.machine")}</th><th>${t("business.col.purchasePrice")}</th><th>${t("business.col.purchaseSubsidy")}</th><th>${t("business.machine.lifeYears")}</th>
        <th>${t("business.machine.repairRate")}</th><th>${t("business.machine.ratedHours")}</th><th>${t("business.machine.fuelPerDay")}</th><th>${t("business.machine.wearPerM3")}</th><th class="r">${t("business.col.daily")}</th></tr></thead>
        <tbody>${machineTable}</tbody></table></div>
      <p class="note"><a href="#sources/business">${t("sources.title")}</a></p>
    </details>
    ${ownedPanel}
    <details class="panel" ${(state.open["b-productivity"] ?? !state.narrow) ? "open" : ""} data-open="b-productivity" id="business-productivity"><summary>${t("adjust.title")}</summary>
      ${adjustInput(state)}
    </details>
    <details class="panel" ${(state.open["b-sales"] ?? !state.narrow) ? "open" : ""} data-open="b-sales" id="business-sales"><summary>${t("sales.title")}</summary>
      ${speciesTable(raw.otherName, productRows)}
      <p class="note">${t("business.salesNote", { price: fmt(b.averagePrice) })}</p>
    </details>
    <details class="panel" ${(state.open["b-terms"] ?? !state.narrow) ? "open" : ""} data-open="b-terms" id="business-terms"><summary>${t("business.terms")}</summary>
      <div class="fields">
        ${g("ownerPayment", t("unit.yenPerM3"), b.ownerPayment)}
        ${g("delivery", t("unit.yenPerM3"), b.delivery)}
        ${g("salesExpense", t("unit.yenPerM3"), b.salesExpense)}
        ${g("subsidyRate", "%", unset(b.subsidyRate))}
        ${g("volumePerHectare", t("unit.m3PerHa"), b.volumePerHectare)}
        ${g("annualArea", t("unit.haPerYear"), "")}
        ${field(t("business.salesVolume"), `<span class="auto">${b.salesVolume === null ? "—" : `${fmt(b.salesVolume)} ${t("unit.m3PerYear")}`}</span>`)}
        ${field(t("business.annualRoadLength"), numberInput("b:annualRoadLength", raw.annualRoadLength, b.annualRoadLength, { unit: t("unit.mPerYear"), label: t("business.annualRoadLength") }))}
        ${b.annualRoadLength > 0 ? field(t("business.roadSubsidyPerMeter"), numberInput("b:roadSubsidyPerMeter", raw.roadSubsidyPerMeter, Math.round(b.roadSubsidyPerMeter), { unit: t("unit.yenPerM"), label: t("business.roadSubsidyPerMeter") })) : ""}
        ${targetProfit}
      </div>
      <p class="note"><a href="#sources/business">${t("sources.title")}</a></p>
    </details>`;
}

// 保有する人と機械（計算仕様 2章）：初めは「シナリオの班に合わせる」。「保有する人数と台数を指定する」のときだけ人数と台数の欄を出す。
function ownedInput(raw, types, state) {
  const mode = raw.owned ? "entered" : "plan";
  const chooser = `<label class="check"><input type="checkbox" data-action="owned-mode" ${mode === "entered" ? "checked" : ""}>${t("business.ownedMode")}</label>`;
  if (mode === "plan") {
    return `<details class="panel" ${(state.open["b-owned"] ?? !state.narrow) ? "open" : ""} data-open="b-owned" id="business-owned"><summary>${t("business.owned")}</summary>
      ${chooser}
    </details>`;
  }
  const have = raw.owned ?? {};
  const rows = types.map((type) => `<tr><th scope="row">${machineName(type)}</th>
    <td>${numberInput(`b:owned.machines.${type}`, have.machines?.[type], 0, { label: t("business.ownedOf", { machine: machineName(type) }), width: "3.4rem", step: 1 })}</td></tr>`).join("");
  return `<details class="panel" ${(state.open["b-owned"] ?? !state.narrow) ? "open" : ""} data-open="b-owned" id="business-owned"><summary>${t("business.owned")}</summary>
    ${chooser}
    <div class="fields">
      ${field(t("business.workers"), numberInput("b:owned.workers", have.workers, "", { unit: t("unit.personsShort"), label: t("business.workersLabel"), step: 1 }))}</div>
    <div class="table-scroll"><table class="owned-table"><thead><tr><th>${t("business.col.machine")}</th><th>${t("business.col.owned")}</th></tr></thead><tbody>${rows}</tbody></table></div>
  </details>`;
}

// 誤りの文に出す入力欄の名前。計算が返す保存データの場所（business.salary など）から、入力欄と同じ名前を作る。
// 管理費の費目は、利用者が付けた名前を saved から引く。名前を作れない場所はそのまま出す。
export function fieldLabel(path, saved = {}) {
  const p = path.split(".");
  const has = (key) => t(key) !== key;
  if (p[0] === "business") {
    if (p[1] === "owned" && p[2] === "workers") return t("business.workersLabel");
    if (p[1] === "owned" && p[2] === "machines") return t("business.ownedOf", { machine: machineName(p[3]) });
    if (p[1] === "machines" && p.length === 4) return t("business.machineOf", { machine: machineName(p[2]), item: t(`business.machine.${p[3]}`) });
    if (p[1] === "management") {
      const i = Number(p[2]);
      return managementLabel({ id: defaultBusiness.management[i]?.id ?? null, label: saved.business?.management?.[i]?.label ?? null }, i);
    }
    if (p[1] === "forwarder") return t("business.forwarder.loadOf", { machine: machineName(p[3]) });
    if (p[1] === "overhead") return t("business.overheadRate");
    if (p[1] === "prices") return t("sales.priceOf", { species: speciesName(p[2]), g: p[3] });
    if (p[1] === "ratios") return t("field.ratiosOf", { species: speciesName(p[2]) });
    if (has(`business.${p.slice(1).join(".")}`)) return t(`business.${p.slice(1).join(".")}`);
  }
  if (p[0] === "district") {
    if (p[1] === "species") {
      const sp = speciesName(p[2]);
      if (p[3] === "prices") return t("sales.priceOf", { species: sp, g: p[4] });
      if (p[3] === "ratios") return t("field.ratiosOf", { species: sp });
      if (has(`district.${p[3]}Of`)) return t(`district.${p[3]}Of`, { species: sp });
    }
    if (p[1] === "field" && has(`system.${p[2]}`)) return t(`system.${p[2]}`);
    if (p[1] === "sugiShare") return t("district.hinokiShare");
    if (p[1] === "otherShare") return t("business.mixOf", { species: speciesName("other") });
    if (p[1] === "ownerPayment" || p[1] === "delivery") return t(`business.${p[1]}`);
    if (has(`district.${p[1]}`)) return t(`district.${p[1]}`);
  }
  if (p[0] === "adjustments") return t(p[1] === "k" ? "adjust.kOf" : "adjust.measuredOf", { name: t(`adjust.${p[2]}`) });
  return path;
}
