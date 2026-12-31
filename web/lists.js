// ナビゲーション、シナリオ・施業地・作業班・経営体の一覧、比べる相手、画面の下の知らせ。

import { processChoice } from "../src/model/index.js";
import { businessFacts, pairFacts } from "./answers.js";
import { computeRefs } from "./compute.js";
import { crewSize } from "./inputs.js";
import { find, isExample, kinds, listOf, openScenario, refKey, usersOf } from "./objects.js";
import { days, dots, esc, fmt, machineName, man, t } from "./text.js";

const svg = (body) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const icons = {
  // 3つを1つに組み合わせた図
  scenario: svg('<circle cx="5" cy="5" r="2.2"/><circle cx="12" cy="5" r="2.2"/><circle cx="19" cy="5" r="2.2"/><path d="M5 7.2v3.6h14V7.2M12 7.2V15"/><rect x="7.5" y="15" width="9" height="6" rx="1.5"/>'),
  district: svg('<path d="M2 20 9 7l4 7 3-5 6 11z"/>'),
  crew: svg('<circle cx="6" cy="6" r="2.5"/><path d="M2 20v-5a4 4 0 0 1 7-2.6"/><path d="M11 16v-5h5l3 5"/><rect x="10" y="16" width="12" height="4" rx="2"/>'),
  business: svg('<path d="M4 21V5l9-2v18M13 9h7v12M2 21h20M7 8h3M7 12h3M7 16h3M16 13h1M16 17h1"/>'),
  duplicate: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  export: svg('<path d="M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>'),
  remove: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>'),
};

export function navigation(state) {
  const link = (kind) => `<a href="#${kind}" aria-current="${state.route !== "sources" && state.kind === kind}">${icons[kind]}<span>${t(`object.${kind}`)}</span></a>`;
  const history = ["undo", "redo"].map((id) => {
    const last = state[id].at(-1);
    return `<button type="button" data-action="${id}" ${last ? `title="${esc(t(`history.${id}Of`, { label: last.label }))}"` : "disabled"}>${t(`history.${id}`)}</button>`;
  }).join("");
  return `<div class="objects-bar"><div class="wrap"><nav class="objects" aria-label="${t("nav.objects")}">${link("scenario")}<span class="divider" aria-hidden="true"></span>${kinds.map(link).join("")}</nav>
    <div class="history">${history}</div></div></div>`;
}

const partNames = (saved, refs) => kinds.map((kind) => find(saved, kind, refs[refKey[kind]]).name).join(t("compare.times"));

// 名前を付けなくても見分けられるように、行に添える中身。名前にすると、中身を変えたときに食い違う。
const about = {
  scenario: (saved, x) => {
    const result = computeRefs(saved, x).result?.district;
    return [partNames(saved, x), result ? t("list.result", { profit: man(result.money.profit), days: days(result.hold.days) }) : t("list.notCalculated")];
  },
  // 空欄の面積は経営体の値から出すので、開いているシナリオの経営体で計算する
  district: (saved, x) => {
    const c = computeRefs(saved, { ...openScenario(saved), districtId: x.id, crewId: "example-mechanical" });
    const d = c.input?.district;
    return d ? [t("list.district", { area: fmt(c.result?.district.area ?? d.area, 1), standing: fmt(d.standingTotal), distance: fmt(d.distance) })] : [];
  },
  crew: (saved, x) => {
    const c = computeRefs(saved, { ...openScenario(saved), crewId: x.id });
    const machine = (id) => c.plan.rows.find((r) => r.id === id && r.workers.length)?.machines[0]?.split(":")[0];
    const names = [machine("cable"), machine("carry")].map((type) => type && machineName(type));
    return [dots([t("unit.persons", { n: crewSize(c) }), names[0], t(`processChoice.${processChoice(c.plan)}`), names[1]].filter(Boolean))];
  },
  // 値が多いので、例から変えた値を出す。変えていなければ給与と勤務日数
  business: (saved, x) => {
    const [facts, base] = [x.id, "example"].map((businessId) => businessFacts(computeRefs(saved, { id: "example", districtId: "example", crewId: "example-mechanical", businessId })));
    const changed = pairFacts(facts, base);
    const shown = changed.length ? changed.slice(0, 2) : facts.filter(([name]) => [t("business.salary"), t("business.workDays")].includes(name));
    const rest = changed.length - shown.length;
    return shown.length ? [`${dots(shown.map(([name, value]) => `${name} ${value}`))}${rest > 0 ? t("fig.moreConditions", { n: rest }) : ""}`] : [];
  },
};

function item(state, kind, x) {
  const { saved } = state;
  const open = openScenario(saved);
  const current = kind === "scenario" ? open.id === x.id : open[refKey[kind]] === x.id;
  const users = usersOf(saved, kind, x.id);
  const tag = isExample(x.id) ? t("list.example") : kind !== "scenario" && !users.length && !current ? t("list.unused") : "";
  const detail = about[kind](saved, x).map((line) => `<small>${esc(line)}</small>`).join("");
  const data = `data-kind="${kind}" data-id="${esc(x.id)}"`;
  const removing = state.removing?.kind === kind && state.removing.id === x.id;
  const action = (id, extra = "") => `<button type="button" class="icon" data-action="${id}-object" ${data} title="${t(`list.${id}`)}" aria-label="${esc(t(`list.${id}Of`, { name: x.name }))}" ${extra}>${icons[id]}</button>`;
  // 例はどのブラウザにもあり、削除もできないので、複製だけを置く
  return `<li ${current ? 'aria-current="true"' : ""}><button type="button" class="pick" data-action="choose" ${data}><span>${esc(x.name)}${tag ? ` <em>${tag}</em>` : ""}</span>${detail}</button>
    <span class="row-actions">${action("duplicate")}${isExample(x.id) ? "" : `${action("export")}${action("remove", users.length ? `aria-expanded="${removing}"` : "")}`}</span>
    ${removing && users.length ? `<div class="removing" role="status">${t("list.usedBy", { names: esc(dots(users.map((s) => s.name))) })}
      <button type="button" class="danger" data-action="remove-users" ${data}>${t("list.removeUsers", { n: users.length })}</button></div>` : ""}</li>`;
}

// コレクション。選んだものを、そのすぐ下のシングルに開く。
export function collection(state) {
  const { kind, saved } = state;
  return `<section class="panel collection" aria-label="${t("list.label", { kind: t(`object.${kind}`) })}">
    <ul class="object-list">${listOf(saved, kind).map((x) => item(state, kind, x)).join("")}</ul>
    <div class="new-items"><button type="button" data-action="create-object" data-kind="${kind}">${t("list.new", { kind: t(`object.${kind}`) })}</button><label class="file-open">${t("list.import")}<input type="file" accept=".json,application/json" data-action="import"></label></div></section>`;
}

// シングルの始まり。施業地・作業班・経営体の値の欄は、この下に続く（inputs.js）。
export function singleHead(state) {
  const { kind, saved } = state;
  const open = openScenario(saved);
  const now = kind === "scenario" ? open : find(saved, kind, open[refKey[kind]]);
  const count = usersOf(saved, kind, now.id).length + (isExample(open.id) ? 1 : 0);
  const refs = kinds.map((k) => `<label for="ref-${k}">${t(`object.${k}`)}</label><select id="ref-${k}" data-action="choose-ref" data-kind="${k}">${listOf(saved, k)
    .map((x) => `<option value="${esc(x.id)}" ${x.id === open[refKey[k]] ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>`).join("");
  return `<section class="panel single-head"><div class="object-now"><label for="object-name">${t("list.name")}</label>
      <input id="object-name" data-action="rename" value="${esc(now.name)}"></div>
    ${kind === "scenario" ? `<div class="scenario-refs">${refs}</div>` : `<p class="note">${t("list.used", { n: count })}</p>`}</section>`;
}

// 比べる相手：ほかのシナリオか、1つだけ替えたもの。
export function compareHead(state) {
  const { saved } = state;
  const open = openScenario(saved);
  const { partner } = saved.selection;
  const option = (kind, x) => `<option value="${esc(`${kind}:${x.id}`)}" ${partner?.kind === kind && partner.id === x.id ? "selected" : ""}>${esc(kind === "scenario" ? x.name : t("partner.replaced", { name: x.name }))}</option>`;
  const groups = ["scenario", "crew", "district", "business"].map((kind) => {
    const used = kind === "scenario" ? open.id : open[refKey[kind]];
    const items = listOf(saved, kind).filter((x) => x.id !== used);
    return items.length ? `<optgroup label="${t(`partner.group.${kind}`)}">${items.map((x) => option(kind, x)).join("")}</optgroup>` : "";
  }).join("");
  return `<section class="panel order-compare compare-bar" aria-label="${t("compare.title")}">
    <div class="compare-now"><span class="swatch sw-cur"></span><strong>${t("col.a")}</strong> <b>${esc(open.name)}</b> <small>${esc(partNames(saved, open))}</small></div>
    <div class="compare-with"><label for="base-select"><span class="swatch sw-base"></span>${t("col.b")}</label>
    <select id="base-select" data-action="select-partner" aria-label="${t("compare.base")}" class="${partner ? "" : "empty"}"><option value="">${t("compare.chooseBase")}</option>${groups}</select>
    <button type="button" data-action="swap" title="${t("compare.swap")}" aria-label="${t("compare.swap")}" ${partner ? "" : "disabled"}>${t("compare.swapMark")}</button></div></section>`;
}

// 操作を止めない知らせ。画面の下に出す。
export function notices(state) {
  const { notice, toast } = state;
  const close = (id) => `<button type="button" data-action="close-${id}">${t("notice.close")}</button>`;
  const parts = [];
  if (toast) {
    parts.push(`<div class="notice ${toast.error ? "error" : ""}"><span>${esc(toast.text)}</span>${toast.undo ? `<button type="button" data-action="undo">${t("history.undo")}</button>` : ""}${close("toast")}</div>`);
  }
  if (notice) {
    const name = find(state.saved, notice.kind, notice.id)?.name ?? "";
    parts.push(`<div class="notice"><span>${esc(t("notice.shared", { name, n: notice.others.length }))}</span>
      <button type="button" data-action="split">${t(notice.side === "b" ? "notice.splitB" : "notice.split")}</button>${close("notice")}</div>`);
  }
  return `<div class="notices" role="status">${parts.join("")}</div>`;
}
