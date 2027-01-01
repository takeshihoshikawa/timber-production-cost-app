// 内訳のウィンドウに出す「計算の過程」（日数 × 人数 × 日額など）。c は計算結果の施業地の部分、id は費目か stage-工程。

import { assetName, commas, days, dots, fmt, man, t, workerNo, yen } from "./text.js";

const overheadShare = (rate) => (rate === null || rate === undefined ? t("cost.overheadShareNone") : t("cost.overheadShare", { rate: fmt(rate * 100, 1) }));

export function costBasis(c, id) {
  const rt = c.rates;
  const k = c.costs;
  const machineDaily = (m) => yen(rt.machines[m.split(":")[0]].daily);
  if (id.startsWith("stage-")) {
    const r = c.rows.find((x) => `stage-${x.id}` === id);
    if (!r) return `<p class="note">${t("cost.basis.noStage")}</p>`;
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
      ${r.geometry ? `<li>${t("cost.basis.lines", { n: r.geometry.lines, width: fmt(r.geometry.width), area: fmt(r.geometry.lineArea, 2), hours: fmt(r.geometry.hoursPerLine, 2), crew: r.crew, n2: r.workers.length })}</li>` : ""}</ul>`;
  }
  if (id === "labor") {
    const personDays = c.rows.reduce((total, r) => total + r.personDays, 0);
    return `<ul><li>${t("cost.basis.laborWork", { personDays: fmt(personDays, 1), labor: yen(rt.labor), amount: man(k.work.labor) })}</li>
      <li>${t("cost.basis.waitingTotal", { amount: man(k.waiting.labor) })}${t("cost.basis.holding", { days: days(c.hold.days) })}
        <ul>${Object.entries(k.waiting.workers).filter(([, d]) => d > 1e-9).map(([w, d]) => `<li>${t("cost.basis.waitingWorker", { worker: workerNo(w), days: days(d), labor: yen(rt.labor) })}</li>`).join("")}</ul></li></ul>`;
  }
  if (id === "repairWear") return `<ul><li>${t("cost.basis.repairWear", { repair: man(k.running.repair), wear: man(k.running.wear) })}</li></ul>`;
  if (id === "fuel") return `<ul><li>${t("cost.basis.fuel", { fuel: man(k.running.fuel) })}</li></ul>`;
  if (id === "transport") return `<ul><li>${t("cost.basis.haul", { distance: fmt(k.haul.distance) })}</li>
    ${k.haul.items.map(({ asset, amount }) => `<li>${t("cost.basis.haulMachine", { machine: assetName(asset), amount: man(amount) })}</li>`).join("")}</ul>`;
  if (id === "overhead") return `<ul><li>${k.overhead.method === "daily" ? `${t("cost.basis.overheadDaily", { management: yen(rt.management), personDays: fmt(k.personDays, 1) })}</li><li>${t("cost.basis.managementPerDay")}` : t("cost.basis.overheadRate")}</li>
    <li>${overheadShare(k.overhead.rate)}</li></ul>`;
  if (id === "delivery") return `<ul><li>${t("cost.basis.delivery", { volume: fmt(c.volumes.salesVolume) })}</li></ul>`;
  if (id === "salesExpense") return `<ul><li>${t("cost.basis.salesExpense", { volume: fmt(c.volumes.salesVolume) })}</li></ul>`;
  if (id === "depreciation") {
    return `<ul><li>${t("cost.basis.depreciation")}</li>
      <li>${t("cost.basis.depreciationWork", { amount: man(k.work.depreciation) })}</li>
      <li>${t("cost.basis.waitingTotal", { amount: man(k.waiting.machines) })}${t("cost.basis.holding", { days: days(c.hold.days) })}
        <ul>${Object.entries(k.waiting.assets).filter(([, d]) => d > 1e-9).map(([m, d]) => `<li>${t("cost.basis.waitingMachine", { machine: assetName(m), days: days(d), daily: machineDaily(m) })}</li>`).join("")}</ul></li></ul>`;
  }
  return "";
}
