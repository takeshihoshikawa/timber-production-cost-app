// ナビゲーション、シナリオ・施業地・作業班・経営体の一覧とシングルの始まり、表示中のシナリオの見出し、画面の下の帯と知らせ。

import { crewTypes, processChoice } from "../src/model/index.js";
import { businessFacts, pairFacts } from "./answers.js";
import { computeRefs, refsWith } from "./compute.js";
import { idleNotes, peopleText } from "./inputs.js";
import { find, kinds, listOf, refKey, shown, usersOf } from "./objects.js";
import { crewTypeName, days, dots, esc, fmt, machineName, man, t } from "./text.js";

const svg = (body) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const icons = {
  // 3つを1つに組み合わせた図
  scenario: svg('<circle cx="5" cy="5" r="2.2"/><circle cx="12" cy="5" r="2.2"/><circle cx="19" cy="5" r="2.2"/><path d="M5 7.2v3.6h14V7.2M12 7.2V15"/><rect x="7.5" y="15" width="9" height="6" rx="1.5"/>'),
  district: svg('<path d="M2 20 9 7l4 7 3-5 6 11z"/>'),
  crew: svg('<circle cx="4.5" cy="9.5" r="2.6"/><path d="M1.5 21v-2.5a3 3 0 0 1 6 0V21M12 17v-6.5h3.5l2.5 6.5M15 10.5 17 4l5 3.5V13"/><rect x="11" y="17" width="10.5" height="4" rx="2"/>'),
  business: svg('<path d="M4 21V5l9-2v18M13 9h7v12M2 21h20M7 8h3M7 12h3M7 16h3M16 13h1M16 17h1"/>'),
  duplicate: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  export: svg('<path d="M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>'),
  undo: svg('<path d="M8 4 3.5 8.5 8 13M4 8.5h10a6 6 0 0 1 0 12H8"/>'),
  redo: svg('<path d="M16 4l4.5 4.5L16 13M20 8.5H10a6 6 0 0 0 0 12h6"/>'),
  remove: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>'),
};

export function navigation(state) {
  // 一度開いたものは、ほかの種類から戻っても開いたままにする。いまの種類をもう一度押すと、一覧だけに戻る
  const link = (kind) => {
    const current = state.route !== "sources" && state.kind === kind;
    return `<a href="#${kind}${!current && state.isOpen[kind] ? "/open" : ""}" aria-current="${current}">${icons[kind]}<span>${t(`object.${kind}`)}</span></a>`;
  };
  const history = ["undo", "redo"].map((id) => {
    const last = state[id].at(-1);
    const label = esc(last ? t(`history.${id}Of`, { label: last.label }) : t(`history.${id}`));
    return `<button type="button" class="icon" data-action="${id}" title="${label}" aria-label="${label}" ${last ? "" : "disabled"}>${icons[id]}</button>`;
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
  // 空欄の面積は経営体の値から出すので、表示中のシナリオの経営体で計算する
  district: (saved, x) => {
    const c = computeRefs(saved, refsWith(saved, { districtId: x.id, crewId: null }));
    const d = c.input?.district;
    return d ? [t("list.district", { area: fmt(c.result?.district.area ?? d.area, 1), standing: fmt(d.standingTotal), distance: fmt(d.distance) })] : [];
  },
  crew: (saved, x) => {
    const c = computeRefs(saved, refsWith(saved, { crewId: x.id }));
    const machine = (id) => c.plan.rows.find((r) => r.id === id && r.workers.length)?.machines[0]?.split(":")[0];
    if (!machine("process") && !c.plan.rows.some((r) => r.workers.length)) return [t("list.noWorkers")];
    const names = [machine("cable"), machine("carry")].map((type) => type && machineName(type));
    return [dots([peopleText(c.plan), names[0], machine("process") && t(`processChoice.${processChoice(c.plan)}`), names[1]].filter(Boolean))];
  },
  // 値が多いので、標準値から変えた値を出す。変えていなければ給与と勤務日数
  business: (saved, x) => {
    const [facts, base] = [x.id, null].map((businessId) => businessFacts(computeRefs(saved, refsWith(saved, { districtId: null, crewId: null, businessId }))));
    const changed = pairFacts(facts, base);
    const shown = changed.length ? changed.slice(0, 2) : facts.filter(([name]) => [t("business.salary"), t("business.workDays")].includes(name));
    const rest = changed.length - shown.length;
    return shown.length ? [`${dots(shown.map(([name, value]) => `${name} ${value}`))}${rest > 0 ? t("fig.moreConditions", { n: rest }) : ""}`] : [];
  },
};

// 表示中のシナリオの呼び方。2つ並べたときだけ A・B を付ける
const sideName = (i) => t(i ? "col.b" : "col.a");
const badge = (i) => `<b class="side"><span class="swatch ${i ? "sw-base" : "sw-cur"}"></span>${sideName(i)}</b>`;

function item(state, kind, x) {
  const { saved } = state;
  const now = shown(saved);
  const scenario = kind === "scenario";
  const place = now.findIndex((s) => s.id === x.id);
  const current = state.isOpen[kind] && state.opened[kind] === x.id;
  const users = usersOf(saved, kind, x.id);
  const using = scenario ? [] : now.map((s, i) => (s[refKey[kind]] === x.id ? i : -1)).filter((i) => i >= 0);
  const tags = [!scenario && !users.length ? t("list.unused") : "",
    !using.length ? "" : now.length > 1 ? t("list.usingBy", { sides: dots(using.map(sideName)) }) : t("list.using")].filter(Boolean);
  const detail = about[kind](saved, x).map((line) => `<small>${esc(line)}</small>`).join("");
  const data = `data-kind="${kind}" data-id="${esc(x.id)}"`;
  const removing = state.removing?.kind === kind && state.removing.id === x.id;
  const action = (id, extra = "") => `<button type="button" class="icon" data-action="${id}-object" ${data} title="${t(`list.${id}`)}" aria-label="${esc(t(`list.${id}Of`, { name: x.name }))}" ${extra}>${icons[id]}</button>`;
  // 印は2つまで。先に付けたものを自動で外すと、頼んでいないものが消える。最後の1つを外すと右に出すものがなくなる
  const locked = place < 0 ? now.length > 1 : now.length === 1;
  const mark = scenario ? `<label class="mark"><input type="checkbox" data-action="show" data-id="${esc(x.id)}" ${place >= 0 ? "checked" : ""} ${locked ? "disabled" : ""} aria-label="${esc(t("compare.show", { name: x.name }))}"></label>` : "";
  return `<li ${current ? 'aria-current="true"' : ""}>${mark}<button type="button" class="pick" data-action="open-object" ${data}><span>${scenario && place >= 0 && now.length > 1 ? badge(place) : ""}${esc(x.name)}${tags.map((tag) => ` <em>${tag}</em>`).join("")}</span>${detail}</button>
    <span class="row-actions">${action("duplicate")}${action("export")}${action("remove", users.length ? `aria-expanded="${removing}"` : "")}</span>
    ${removing && users.length ? `<div class="removing" role="status">${t("list.usedBy", { names: esc(dots(users.map((s) => s.name))) })}
      <button type="button" class="danger" data-action="remove-users" ${data}>${t("list.removeUsers", { n: users.length })}</button></div>` : ""}</li>`;
}

// 新規のボタン。作業班とシナリオは、出発点にする作業班をメニューで選んでから作る（施業地と経営体は出発点が1つなので、すぐ作る）。
function newButton(state) {
  const { kind, saved } = state;
  const label = t("list.new", { kind: t(`object.${kind}`) });
  if (kind === "district" || kind === "business") return `<button type="button" data-action="create-object" data-kind="${kind}">${label}</button>`;
  const item = (data, text) => `<button type="button" data-action="create-object" data-kind="${kind}" ${data}>${esc(text)}</button>`;
  const templates = Object.keys(crewTypes).map((id) => item(`data-template="${id}"`, crewTypeName(id))).join("");
  const own = kind === "scenario" ? saved.crews.map((c) => item(`data-id="${esc(c.id)}"`, c.name)).join("") : "";
  const group = (key, items) => (items ? `<div role="group" aria-label="${t(key)}"><small>${t(key)}</small>${items}</div>` : "");
  const blank = item('data-template=""', t("new.blank"));
  return `<span class="new-wrap"><button type="button" data-action="toggle-new" aria-expanded="${Boolean(state.newOpen)}">${label}</button>${state.newOpen
    ? `<div class="new-menu">${kind === "scenario" ? group("new.own", own) + group("new.templates", templates) + blank : blank + group("new.templates", templates)}</div>` : ""}</span>`;
}

// シナリオが1つも無いときに、結果の代わりに出す
export const noScenario = () => `<p class="note no-scenario">${t("shown.none")}</p>`;

// コレクション。行を押すと、下のシングルに中身が開く。シナリオは、印を付けたものを右に並べて比べる。
export function collection(state) {
  const { kind, saved } = state;
  return `<section class="panel collection" aria-label="${t("list.label", { kind: t(`object.${kind}`) })}">
    ${kind === "scenario" && saved.scenarios.length ? `<p class="mark-head">${t("compare.mark")}</p>` : ""}
    ${listOf(saved, kind).length ? `<ul class="object-list">${listOf(saved, kind).map((x) => item(state, kind, x)).join("")}</ul>` : ""}
    <div class="new-items">${newButton(state)}<label class="file-open">${t("list.import")}<input type="file" accept=".json,application/json" data-action="import"></label></div>${state.narrow && kind === "scenario" && !saved.scenarios.length ? noScenario() : ""}</section>`;
}

// 作業班の選択欄で、一覧の id とテンプレートを見分ける
export const templatePrefix = "template:";

// シングルの始まり。施業地・作業班・経営体の値の欄は、この下に続く（inputs.js）。state.cur は、開いているものを使う組み合わせの計算。
export function singleHead(state) {
  const { kind, saved } = state;
  const now = find(saved, kind, state.opened[kind]);
  const name = `<div class="object-now"><label for="object-name">${t("list.name")}</label><input id="object-name" data-action="rename" value="${esc(now.name)}"></div>`;
  if (kind === "scenario") {
    const own = (k) => listOf(saved, k).map((x) => `<option value="${esc(x.id)}" ${x.id === now[refKey[k]] ? "selected" : ""}>${esc(x.name)}</option>`).join("");
    // 複製して作業班だけを替えられるように、テンプレートもここで選べる。選ぶと、その作業班を1つ作って使う
    const templates = Object.keys(crewTypes).map((id) => `<option value="${templatePrefix}${id}">${esc(crewTypeName(id))}</option>`).join("");
    const groups = (k) => (k === "crew" ? `<optgroup label="${t("new.own")}">${own(k)}</optgroup><optgroup label="${t("new.templates")}">${templates}</optgroup>` : own(k));
    const refs = kinds.map((k) => `<label for="ref-${k}">${t(`object.${k}`)}</label><select id="ref-${k}" data-action="choose-ref" data-kind="${k}">${groups(k)}</select>`).join("");
    return `<section class="panel single-head">${name}<div class="scenario-refs">${refs}</div>${idleNotes(state.cur)}</section>`;
  }
  const count = usersOf(saved, kind, now.id).length;
  // 2つ表示しているときは、どちらをもとにするかを名前で選ぶ。既に使っているシナリオから作ると、同じものがもう1つできるだけなので出さない
  const object = t(`object.${kind}`);
  const sides = shown(saved);
  const make = sides.filter((s) => s[refKey[kind]] !== now.id)
    .map((s) => `<button type="button" data-action="make-scenario" data-kind="${kind}" data-id="${esc(now.id)}" data-base="${esc(s.id)}">${esc(sides.length > 1 ? t("list.makeFrom", { base: s.name, kind: object }) : t("list.makeScenario", { kind: object }))}</button>`).join("");
  return `<section class="panel single-head">${name}<p class="note">${t("list.used", { n: count })}</p>${make}</section>`;
}

// 右の見出し：表示中のシナリオ。押すと、そのシナリオの中身を開く。
export function shownHead(state) {
  const { saved } = state;
  const now = shown(saved);
  return `<section class="panel order-compare shown-head" aria-label="${t("compare.title")}">${now.map((s, i) => `<div>${now.length > 1 ? badge(i) : ""}
    <button type="button" class="link" data-action="open-object" data-kind="scenario" data-id="${esc(s.id)}">${esc(s.name)}</button> <small>${esc(partNames(saved, s))}</small></div>`).join("")}</section>`;
}

// 狭い画面の戻るリンクと、下の帯。直した効き目を帯の利益で見せ、押すと結果へ移る。
export function backLink(state) {
  const { kind, page } = state;
  if (page === "list") return "";
  const single = page === "result" && state.isOpen[kind];
  const name = single ? find(state.saved, kind, state.opened[kind]).name : t("list.label", { kind: t(`object.${kind}`) });
  return `<a class="back" href="#${kind}${single ? "/open" : ""}">${t("nav.backTo", { name: esc(name) })}</a>`;
}
export function resultBand(state) {
  if (!state.cur) return "";
  const cols = [[state.cur, state.before?.a], [state.base, state.before?.b]].filter(([c]) => c);
  const text = cols.map(([c, before], i) => {
    const profit = c.result?.district.money.profit;
    const was = before?.profit;
    const changed = profit !== undefined && was !== null && was !== undefined && Math.abs(was - profit) > 1e-6;
    return `<span>${cols.length > 1 ? `${sideName(i)} ` : ""}${profit === undefined ? t("list.notCalculated") : man(profit)}${changed ? ` <small>${t("before.value", { v: man(was) })}</small>` : ""}</span>`;
  }).join("");
  return `<a class="band" href="#${state.kind}/result"><span>${t("table.profit")}</span>${text}<b>${t("nav.toResult")}</b></a>`;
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
    const buttons = shown(state.saved).filter((x) => notice.users.includes(x.id))
      .map((x) => `<button type="button" data-action="split" data-id="${esc(x.id)}">${esc(t("notice.split", { name: x.name }))}</button>`).join("");
    parts.push(`<div class="notice"><span>${esc(t("notice.shared", { name, n: notice.users.length }))}</span>${buttons}${close("notice")}</div>`);
  }
  return `<div class="notices" role="status">${parts.join("")}</div>`;
}
