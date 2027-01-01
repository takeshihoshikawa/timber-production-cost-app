// ナビゲーション、施業地・作業班・経営体・シナリオの一覧とシングルの始まり、試算の見出し、画面の下の帯と知らせ。

import { crewTypes, processChoice } from "../src/model/index.js";
import { annualProfit, beforeNote, businessFacts, pairFacts } from "./answers.js";
import { computeRefs, refsWith } from "./compute.js";
import { idleNotes, peopleText } from "./inputs.js";
import { emptySlots, find, kinds, listOf, refKey, usersOf } from "./objects.js";
import { commas, crewTypeName, days, dots, esc, fmt, machineName, man, t } from "./text.js";

const svg = (body) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const icons = {
  // 3つを1つに組み合わせた図
  scenario: svg('<circle cx="5" cy="5" r="2.2"/><circle cx="12" cy="5" r="2.2"/><circle cx="19" cy="5" r="2.2"/><path d="M5 7.2v3.6h14V7.2M12 7.2V15"/><rect x="7.5" y="15" width="9" height="6" rx="1.5"/>'),
  district: svg('<path d="M2 20 9 7l4 7 3-5 6 11z"/>'),
  crew: svg('<circle cx="4.5" cy="9.5" r="2.6"/><path d="M1.5 21v-2.5a3 3 0 0 1 6 0V21M12 17v-6.5h3.5l2.5 6.5M15 10.5 17 4l5 3.5V13"/><rect x="11" y="17" width="10.5" height="4" rx="2"/>'),
  business: svg('<path d="M4 21V5l9-2v18M13 9h7v12M2 21h20M7 8h3M7 12h3M7 16h3M16 13h1M16 17h1"/>'),
  // 2つを左右に並べた図
  compare: svg('<rect x="3" y="4" width="7.5" height="16" rx="1.5"/><rect x="13.5" y="4" width="7.5" height="16" rx="1.5"/><path d="M5.5 9h2.5M5.5 13h2.5M16 9h2.5M16 13h2.5"/>'),
  duplicate: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  export: svg('<path d="M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>'),
  undo: svg('<path d="M8 4 3.5 8.5 8 13M4 8.5h10a6 6 0 0 1 0 12H8"/>'),
  redo: svg('<path d="M16 4l4.5 4.5L16 13M20 8.5H10a6 6 0 0 0 0 12h6"/>'),
  remove: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>'),
};

export function navigation(state) {
  // 一度開いたものは、ほかの種類から戻っても開いたままにする。いまの種類をもう一度押すと、一覧だけに戻る
  const link = (kind) => {
    const current = state.route === kind;
    return `<a href="#${kind}${!current && state.isOpen[kind] ? "/open" : ""}" aria-current="${current}">${icons[kind]}<span>${t(`object.${kind}`)}</span></a>`;
  };
  const history = ["undo", "redo"].map((id) => {
    const last = state[id].at(-1);
    const label = esc(last ? t(`history.${id}Of`, { label: last.label }) : t(`history.${id}`));
    return `<button type="button" class="icon" data-action="${id}" title="${label}" aria-label="${label}" ${last ? "" : "disabled"}>${icons[id]}</button>`;
  }).join("");
  const divider = '<span class="divider" aria-hidden="true"></span>';
  return `<div class="objects-bar"><div class="wrap"><nav class="objects" aria-label="${t("nav.objects")}">${kinds.map(link).join("")}${divider}${link("scenario")}${divider}${link("compare")}</nav>
    <div class="history">${history}</div></div></div>`;
}

export const partNames = (saved, refs) => kinds.map((kind) => find(saved, kind, refs[refKey[kind]]).name).join(t("compare.times"));

// 名前を付けなくても見分けられるように、行に添える中身。名前にすると、中身を変えたときに食い違う。
const about = {
  scenario: (saved, x) => {
    const result = computeRefs(saved, x).result?.district;
    return [partNames(saved, x), result ? t("list.result", { profit: man(result.money.profit), days: days(result.hold.days) }) : t("list.notCalculated")];
  },
  // 空欄の面積は経営体の値から出すので、試算の経営体で計算する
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

// 一覧の1行。「表示中」は試算が使っているもの（シナリオは、試算と3つが同じもの）
function item(state, kind, x) {
  const { saved } = state;
  const isShown = (kind === "scenario" ? state.scenario?.id : saved.trial[refKey[kind]]) === x.id;
  const users = usersOf(saved, kind, x.id);
  const tags = [isShown ? t("list.shown") : "", kind !== "scenario" && !users.length ? t("list.unused") : ""].filter(Boolean);
  const detail = about[kind](saved, x).map((line) => `<small>${esc(line)}</small>`).join("");
  const data = `data-kind="${kind}" data-id="${esc(x.id)}"`;
  const removing = state.removing?.kind === kind && state.removing.id === x.id;
  const action = (id, extra = "") => `<button type="button" class="icon" data-action="${id}-object" ${data} title="${t(`list.${id}`)}" aria-label="${esc(t(`list.${id}Of`, { name: x.name }))}" ${extra}>${icons[id]}</button>`;
  return `<li ${isShown && state.isOpen[kind] ? 'aria-current="true"' : ""}><button type="button" class="pick" data-action="open-object" ${data}><span>${esc(x.name)}${tags.map((tag) => ` <em>${tag}</em>`).join("")}</span>${detail}</button>
    <span class="row-actions">${action("duplicate")}${action("export")}${action("remove", users.length ? `aria-expanded="${removing}"` : "")}</span>
    ${removing && users.length ? `<div class="removing" role="status">${t("list.usedBy", { names: esc(dots(users.map((s) => s.name))) })}
      <button type="button" class="danger" data-action="remove-users" ${data}>${t("list.removeUsers", { n: users.length })}</button></div>` : ""}</li>`;
}

// 新規のボタン。作業班は、出発点をメニューで選んでから作る。シナリオは今の試算の3つを使うので、すぐ作れる。
// 作業班が1つも無いときだけは、シナリオでも作業班の出発点を選ぶ。
function newButton(state) {
  const { kind, saved } = state;
  const label = t("list.new", { kind: t(`object.${kind}`) });
  if (kind !== "crew" && !(kind === "scenario" && !saved.crews.length)) return `<button type="button" data-action="create-object" data-kind="${kind}">${label}</button>`;
  const item = (data, text) => `<button type="button" data-action="create-object" data-kind="${kind}" ${data}>${esc(text)}</button>`;
  const templates = Object.keys(crewTypes).map((id) => item(`data-template="${id}"`, crewTypeName(id))).join("");
  return `<span class="new-wrap"><button type="button" data-action="toggle-new" aria-expanded="${Boolean(state.newOpen)}">${label}</button>${state.newOpen
    ? `<div class="new-menu">${item('data-template=""', t("new.blank"))}<div role="group" aria-label="${t("new.templates")}"><small>${t("new.templates")}</small>${templates}</div></div>` : ""}</span>`;
}

// 試算に空の枠があるときに、結果の代わりに出す。作業班を作れば、ほかの枠も埋まって結果が出る。
export function noResult(saved) {
  const names = commas(emptySlots(saved).map((kind) => t(`object.${kind}`)));
  return `<p class="note no-result">${saved.crews.length ? t("trial.choose", { kinds: names }) : t("trial.none")}</p>`;
}

// コレクション。行を押すと、下のシングルに中身が開き、試算のその1つ（シナリオなら3つとも）が替わる。
export function collection(state) {
  const { kind, saved } = state;
  return `<section class="panel collection" aria-label="${t("list.label", { kind: t(`object.${kind}`) })}">
    ${listOf(saved, kind).length ? `<ul class="object-list">${listOf(saved, kind).map((x) => item(state, kind, x)).join("")}</ul>` : ""}
    <div class="new-items">${newButton(state)}<label class="file-open">${t("list.import")}<input type="file" accept=".json,application/json" data-action="import"></label></div>${state.narrow && emptySlots(saved).length ? noResult(saved) : ""}</section>`;
}

// 作業班の選択欄で、一覧の id とテンプレートを見分ける
export const templatePrefix = "template:";

// 左で開いているもの。いつも試算が使っているもので、シナリオは試算と3つが同じもの
export const openedId = (state, kind) => (kind === "scenario" ? state.scenario?.id ?? null : state.saved.trial[refKey[kind]]);

// シングルの始まり。施業地・作業班・経営体の値の欄は、この下に続く（inputs.js）。state.cur は試算の計算。
export function singleHead(state) {
  const { kind, saved } = state;
  const now = find(saved, kind, openedId(state, kind));
  const name = `<div class="object-now"><label for="object-name">${t("list.name")}</label><input id="object-name" data-action="rename" value="${esc(now.name)}"></div>`;
  if (kind === "scenario") {
    const own = (k) => listOf(saved, k).map((x) => `<option value="${esc(x.id)}" ${x.id === now[refKey[k]] ? "selected" : ""}>${esc(x.name)}</option>`).join("");
    // 複製して作業班だけを替えられるように、テンプレートもここで選べる。選ぶと、その作業班を1つ作って使う
    const templates = Object.keys(crewTypes).map((id) => `<option value="${templatePrefix}${id}">${esc(crewTypeName(id))}</option>`).join("");
    const groups = (k) => (k === "crew" ? `<optgroup label="${t("new.own")}">${own(k)}</optgroup><optgroup label="${t("new.templates")}">${templates}</optgroup>` : own(k));
    const refs = kinds.map((k) => `<label for="ref-${k}">${t(`object.${k}`)}</label><select id="ref-${k}" data-action="choose-ref" data-kind="${k}">${groups(k)}</select>`).join("");
    return `<section class="panel single-head">${name}<div class="scenario-refs">${refs}</div></section>`;
  }
  // 値を直すと、ここに出るシナリオが全部変わる。直す前に気づけるように、値の欄より上にいつも出す
  const users = usersOf(saved, kind, now.id).map((s) => s.name);
  // 作業班の人数に入らない担当は、施業地の値で決まる。施業地の枠が空なら決まらない
  const idle = kind === "crew" && saved.trial.districtId !== null ? idleNotes(state.cur) : "";
  return `<section class="panel single-head">${name}<p class="note">${t("list.usedBy", { names: users.length ? esc(commas(users)) : t("none") })}</p>${idle}</section>`;
}

const openButton = (kind, id, name) => `<button type="button" class="link" data-action="open-object" data-kind="${kind}" data-id="${esc(id)}">${esc(name)}</button>`;

// 右の見出し：試算が使っている3つの名前。3つが同じシナリオがあれば、その名前を添える。押すと、左でその1件を開く。
export function trialHead(state) {
  const { saved, scenario } = state;
  const names = kinds.map((kind) => {
    const x = find(saved, kind, saved.trial[refKey[kind]]);
    return x ? openButton(kind, x.id, x.name) : t("trial.empty", { kind: t(`object.${kind}`) });
  }).join(t("compare.times"));
  return `<section class="panel order-compare shown-head" aria-label="${t("trial.title")}"><div>${names}${scenario ? ` <small>${t("trial.scenario", { name: openButton("scenario", scenario.id, scenario.name) })}</small>` : ""}</div></section>`;
}

// 狭い画面の戻るリンクと、下の帯。直した効き目を帯の利益で見せ、押すと結果へ移る。
export function backLink(state) {
  const { kind, page } = state;
  if (page === "list") return "";
  const single = page === "result" && state.isOpen[kind] && openedId(state, kind);
  const name = single ? find(state.saved, kind, openedId(state, kind)).name : t("list.label", { kind: t(`object.${kind}`) });
  return `<a class="back" href="#${kind}${single ? "/open" : ""}">${t("nav.backTo", { name: esc(name) })}</a>`;
}
// 経営体では、押した先と同じ1年間の値を出す
export function resultBand(state) {
  if (!state.trial) return "";
  const { result } = state.trial;
  const { name, value, before, blocked } = !result ? { name: t("table.profit"), value: null } : state.kind === "business" ? annualProfit(result.annual, state.before)
    : { name: t("table.profit"), value: result.district.money.profit, before: state.before?.profit };
  const text = !result ? t("list.notCalculated") : blocked ?? `${man(value)}${beforeNote(before, value, man).replace("<br>", " ")}`;
  return `<a class="band" href="#${state.kind}/result"><small class="band-names">${esc(partNames(state.saved, state.saved.trial))}</small><span>${name}</span><span>${text}</span><b>${t("nav.toResult")}</b></a>`;
}

// 操作を止めない知らせ。画面の下に出す。
export function notices({ toast }) {
  return `<div class="notices" role="status">${!toast ? "" : `<div class="notice ${toast.error ? "error" : ""}"><span>${esc(toast.text)}</span>${toast.undo ? `<button type="button" data-action="undo">${t("history.undo")}</button>` : ""}<button type="button" data-action="close-toast">${t("notice.close")}</button></div>`}</div>`;
}
