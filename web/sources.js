// 値と出典・設定。
// 値と出典は係数のデータ（src/model/coefficients.js）と標準値から作り、計算仕様と食い違わないようにする。
// 文献は docs/refs.bib から作る refs.json（build のときに作る）と、refs.bib に無い資料（pendingSources）。
// 文は文言の表（web/text/ja.js）の source.* と sources.* に置き、式の数はここで係数から渡す。

import {
  calcVersion, coefficients, crewTypes, defaultBusiness, defaultMachines, pendingSources, standardHours,
} from "../src/model/index.js";
import { commas, crewTypeName, days, dots, esc, fmt, guide, machineName, managementLabel, rowName, speciesName, t } from "./text.js";
import { full, isExampleDistrict, isExamplePlan } from "./store.js";

// 工程ごとの説明（計算仕様 7章の形：式・適用条件・選んだ理由・限界）。式に入れる数を coefficients から出す。
const c = coefficients;
const range = ([min, max]) => ({ min, max });
const stages = {
  fell: {
    refsOf: () => c.fell.refs,
    formula: () => ({
      a: c.fell.a, b: c.fell.b, sugiDown: c.fell.constants.sugi.downhill, sugiUp: c.fell.constants.sugi.uphill,
      hinokiDown: c.fell.constants.hinoki.downhill, hinokiUp: c.fell.constants.hinoki.uphill,
      other: fmt(c.fell.other * 100, 1), workShare: fmt(c.fell.workShare * 100, 1), hours: standardHours,
    }),
    condition: () => range(c.fell.range.dbh),
  },
  direct: { refsOf: () => c.direct.refs, formula: () => ({ hourly: c.direct.standingHourly, hours: standardHours }) },
  winch: {
    refsOf: () => [...c.winchPair.refs, ...c.winchSolo.refs],
    formula: () => ({ pair: fmt(c.winchPair.hourly, 2), solo: c.winchSolo.standingHourly }),
  },
  process: {
    refsOf: () => [...c["processor-025"].refs, ...c["processor-045"].refs, ...c.handBuck.refs],
    formula: () => ({
      slope025: c["processor-025"].slope, intercept025: c["processor-025"].intercept,
      base045: c["processor-045"].base, slope045: c["processor-045"].slope, pivot045: c["processor-045"].pivot, extra045: c["processor-045"].extra,
      a: c.handBuck.a, b: c.handBuck.b,
    }),
    condition: () => range(c.handBuck.range.logVolume),
  },
  carry: {
    refsOf: () => [...c.forwarder.conditions.nagano.refs, ...c.forwarder.conditions.mie.refs],
    formula: () => {
      const o = c.forwarder.conditions.nagano.observed;
      const mie = c.forwarder.conditions.mie;
      return {
        trips: o.trips, seconds: fmt(o.seconds), volume: o.volume, distance: o.distance,
        empty: mie.speeds.empty, loaded: mie.speeds.loaded, loading: mie.loading, unloading: mie.unloading,
        payloadShare: fmt(c.forwarder.payloadShare * 100), density: c.forwarder.density,
      };
    },
    condition: () => ({ distance: c.forwarder.conditions.nagano.range.distance[1] }),
  },
  cable: {
    refsOf: () => [...c.tower.refs, ...c.swing.refs],
    formula: () => ({ tower: c.tower.hourly, stems: c.swing.stemsPerTrip, seconds: c.swing.secondsPerTrip }),
  },
  setup: {
    refsOf: () => c.setup.refs,
    formula: () => ({
      towerPerMeter: c.setup.tower.secondsPerMeter, towerSeconds: c.setup.tower.seconds,
      swingPerMeter: fmt(c.setup.swing.secondsPerMeter, 3), swingSeconds: c.setup.swing.seconds,
    }),
  },
  stack: { refsOf: () => c.stack.refs, formula: () => ({ hourly: c.stack.hourly }) },
  road: { refsOf: () => c.road.refs, formula: () => ({ meters: c.road.metersPerDay }) },
};

const refList = (ids, refs) => commas(ids.map((id) => {
  const r = refs[id];
  if (r) return `<a href="#ref-${esc(id)}">${esc(r.short)}</a>`;
  const p = pendingSources[id];
  return p ? `<a href="#ref-${esc(id)}">${esc(p.title)}</a>` : esc(id);
}));

function stageItems(state, refs, only) {
  const rows = state.cur?.result?.district.rows ?? [];
  const used = new Set(rows.map((r) => r.id));
  const ids = Object.keys(stages).filter((id) => !only || used.has(id));
  return ids.map((id) => {
    const s = stages[id];
    const text = (part, params = {}) => t(`source.${id}.${part}`, params);
    const r = rows.find((x) => x.id === id);
    const value = r ? (typeof r.daily === "object" && r.daily ? dots(Object.entries(r.daily).map(([sp, v]) => `${speciesName(sp)} ${fmt(v, 1)}`)) : fmt(r.daily, 1)) : null;
    const unit = id === "road" ? t("unit.mPerDay") : t("unit.m3PerDay");
    const limit = text("limit");
    return `<article class="source" id="sources-${id}" data-search="${esc(`${rowName(id)} ${text("aliases")}`)}">
      <h3>${rowName(id)}</h3>
      <dl><dt>${t("sources.formula")}</dt><dd>${esc(text("formula", s.formula()))}</dd>
        <dt>${t("sources.refs")}</dt><dd>${refList(s.refsOf(), refs)}</dd>
        <dt>${t("sources.condition")}</dt><dd>${esc(text("condition", s.condition?.() ?? {}))}</dd>
        <dt>${t("sources.reason")}</dt><dd>${esc(text("reason"))}</dd>
        ${limit ? `<dt>${t("sources.limit")}</dt><dd>${esc(limit)}</dd>` : ""}
        ${r ? `<dt>${t("sources.current")}</dt><dd>${id === "setup" ? t("sources.lines", { n: r.geometry.lines }) : `${value} ${unit}`}${t("list.dot")}${days(r.days)}</dd>` : ""}</dl>
      <p class="note">${t("sources.changeAt")}<a href="#system">${t("sources.system")}</a></p></article>`;
  }).join("");
}

function businessItems(refs) {
  const b = defaultBusiness;
  const item = (id, params, ids, href) => [t(`sources.business.${id}`), t(`sources.business.${id}.value`, params), ids, href, t(`sources.business.${id}.aliases`)];
  const items = [
    item("salary", { salary: fmt(b.salary) }, ["rinya2025hakusho"], "#business/people"),
    item("benefits", { rate: fmt(b.benefitsRate * 100, 1), salary: fmt(b.salary), benefits: fmt(b.salary * b.benefitsRate) },
      ["kyoukaikenpo2026", "mhlw-rousai2025", "yamagata-koyou2026"], "#business/people"),
    item("workDays", { days: b.workDays }, ["nca2025chingin"], "#business/people"),
    ...b.management.map((m, i) => [t("sources.business.management", { label: managementLabel(m, i) }),
      t("sources.business.management.value", { amount: fmt(m.amount), note: m.id === "planner" ? t("sources.business.management.planner") : "" }),
      [], "#business/overhead", t("sources.business.management.aliases")]),
    item("thinningRate", { rate: b.subsidyRate }, ["shizuoka2026hojokinyoukou", "rinya-seibi-aramashi", "shizuoka2025hyojuntanka"], "#business/subsidy"),
    item("suppliesTransport", { supplies: fmt(b.supplies), transport: fmt(b.transport) }, [], "#business/machines"),
    item("prices", {}, [], "#business/sales"),
    item("volumePerHectare", { volume: b.volumePerHectare }, [], "#business/sales"),
    item("ownerPayment", { owner: fmt(b.ownerPayment) }, [], "#business/sales"),
    item("delivery", { delivery: fmt(b.delivery) }, ["jfic2025genboku"], "#business/sales"),
    item("salesExpense", { salesExpense: fmt(b.salesExpense) }, [], "#business/sales"),
    item("subsidyTable", {}, ["shizuoka2025hyojuntanka"], "#district/subsidy"),
  ];
  const machineNote = (type, m) => [m.priceSource === "author2026kikaikakaku" ? t("sources.business.machine.highPerformanceNote") : "",
    type.startsWith("forwarder-") ? t("sources.business.machine.forwarderNote") : "",
    type === "backhoe" ? t("sources.business.machine.backhoeNote") : ""].join("");
  const machines = Object.entries(defaultMachines).map(([type, m]) => [machineName(type),
    t("sources.business.machine.value", {
      price: fmt(m.purchasePrice), subsidy: fmt(m.purchaseSubsidy), life: m.lifeYears, repair: m.repairRate, hours: fmt(m.ratedHours),
      confidence: m.priceConfidence ? t("sources.business.machine.confidence", { level: t(`sources.business.machine.confidence.${m.priceConfidence}`) }) : "",
      wear: m.wearPerM3 ? t("sources.business.machine.wear", { wear: fmt(m.wearPerM3) }) : "",
      note: machineNote(type, m),
    }),
    [...new Set([m.source, m.priceSource].filter((id) => id && id !== "author"))],
    "#business/machines", t("sources.business.machine.aliases")]);
  return [...items, ...machines].map(([name, value, ids, href, aliases]) => `<tr data-search="${esc(`${name} ${aliases}`)}"><th scope="row">${esc(name)}</th>
    <td>${esc(value)}</td><td>${ids.length ? refList(ids, refs) : t("sources.author")}</td><td><a href="${href}">${t("sources.change")}</a></td></tr>`).join("");
}

const assumptionKeys = ["hours", "daily", "holding", "road", "capacity", "running", "stemVolume"];

function bibliography(refs) {
  const known = Object.entries(refs).map(([id, r]) => `<li id="ref-${esc(id)}">${esc(r.full)}${r.url ? ` <a href="${esc(r.url)}" rel="noopener">${esc(r.url)}</a>` : ""}</li>`);
  const pending = Object.entries(pendingSources).map(([id, p]) => `<li id="ref-${esc(id)}">${esc(p.title)}${p.url ? ` <a href="${esc(p.url)}" rel="noopener">${esc(p.url)}</a>` : ""}</li>`);
  return `<ol class="refs">${known.join("")}</ol><h3>${t("sources.pendingHeading")}</h3><ol class="refs">${pending.join("")}</ol>`;
}

export function sourcesPage(state) {
  const refs = state.refs ?? {};
  const all = state.open.allSources;
  return `<div class="panel sources-page">
    <div class="panel-head"><h2>${t("sources.title")}</h2><a href="#district">${t("nav.backToDistrict")}</a></div>
    <p class="note">${t("sources.lead", { version: esc(calcVersion) })}</p>
    <label class="search">${t("sources.search")} <input type="search" data-action="search-sources" value="${esc(state.query ?? "")}" placeholder="${esc(t("sources.searchExample"))}"></label>
    <h3>${t("sources.stages")}</h3>
    <label class="check"><input type="checkbox" data-action="all-sources" ${all ? "checked" : ""}>${t("sources.allStages")}</label>
    <div class="sources">${stageItems(state, refs, !all)}</div>
    <h3 id="sources-business">${t("sources.businessDefaults")}</h3>
    <div class="table-scroll"><table class="source-table"><thead><tr><th>${t("sources.col.value")}</th><th>${t("sources.col.default")}</th><th>${t("sources.col.refs")}</th><th>${t("sources.col.where")}</th></tr></thead><tbody>${businessItems(refs)}</tbody></table></div>
    <h3>${t("sources.assumptions")}</h3><ul class="note">${assumptionKeys.map((k) => `<li>${esc(t(`sources.assumption.${k}`, { hours: standardHours }))}</li>`).join("")}</ul>
    <h3>${t("sources.stemVolumeHeading")}</h3><p class="note">${esc(t("sources.stemVolume"))}</p>
    <h3>${t("sources.bibliography")}</h3>${bibliography(refs)}
  </div>`;
}

export function plansOverlay(state) {
  const all = full(state.saved);
  const districtRows = all.districts.map((d) => {
    const n = all.plans.filter((p) => p.districtId === d.id && !isExamplePlan(p.id)).length;
    const ex = isExampleDistrict(d.id);
    return `<tr><td>${ex ? esc(d.name) : `<input data-action="rename-district" data-id="${esc(d.id)}" value="${esc(d.name)}" aria-label="${t("plans.districtName")}">`}</td>
      <td>${ex ? t("plans.exampleDistrict") : t("plans.savedPlans", { n })}</td>
      <td class="actions"><button type="button" data-action="duplicate-district" data-id="${esc(d.id)}">${t("plans.duplicate")}</button>
        ${ex ? "" : `<button type="button" data-action="remove-district" data-id="${esc(d.id)}" data-count="${n}">${t("plans.remove")}</button>`}</td></tr>`;
  }).join("");
  const planRows = all.plans.map((p) => {
    const ex = isExamplePlan(p.id);
    const d = all.districts.find((x) => x.id === p.districtId);
    return `<tr><td>${ex ? esc(p.name) : `<input data-action="rename-plan" data-id="${esc(p.id)}" value="${esc(p.name)}" aria-label="${t("plans.planName")}">`}</td>
      <td>${esc(d?.name ?? t("plans.noDistrict"))}${t("list.dot")}${esc(crewTypeName(p.crewTypeId))}</td>
      <td class="actions"><button type="button" data-action="open-plan" data-id="${esc(p.id)}">${t("plans.open")}</button>
        <button type="button" data-action="duplicate-plan" data-id="${esc(p.id)}">${t("plans.duplicate")}</button>
        ${ex ? "" : `<button type="button" data-action="remove-plan" data-id="${esc(p.id)}">${t("plans.remove")}</button>`}</td></tr>`;
  }).join("");
  const types = Object.entries(crewTypes).map(([id, type]) => `<tr><td>${esc(crewTypeName(id))}</td><td>${t("unit.persons", { n: type.workers.length })}</td>
    <td class="actions"><button type="button" data-action="new-plan" data-type="${esc(id)}">${t("plans.newFromType")}</button></td></tr>`).join("");
  return `<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="plans-h"><div class="overlay-box">
    <div class="panel-head"><h2 id="plans-h">${t("plans.title")}</h2><a href="#${esc(state.back ?? "district")}" class="close">${t("plans.close")}</a></div>
    <h3>${t("plans.districts")}</h3><div class="table-scroll"><table>${districtRows}</table></div>
    <h3>${t("plans.plans")}</h3><div class="table-scroll"><table>${planRows}</table></div>
    <h3>${t("plans.crewTypes")}</h3>${guide(t("plans.crewTypesNote"))}<div class="table-scroll"><table>${types}</table></div>
    <h3>${t("plans.exportImport")}</h3>
    ${guide(t("plans.fileNote"))}
    <div class="inline"><label class="check"><input type="checkbox" data-action="opt-export-business"${state.exportBusiness ? " checked" : ""}>${t("plans.exportBusiness")}</label></div>
    <div class="inline"><label class="check"><input type="checkbox" data-action="opt-import-business"${state.importBusiness ? " checked" : ""}>${t("plans.importBusiness")}</label></div>
  </div></div>`;
}
