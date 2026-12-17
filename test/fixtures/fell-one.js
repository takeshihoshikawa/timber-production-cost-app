// 伐倒1人の車両系の班（計算仕様 6.1 の (1)・(2)）。
// テンプレートは伐倒2人だが、伐倒1人のシナリオも組めるシナリオの一つなので、
// 編集の規則や計算の性質を確かめるテストは、確かめた値を持つこの班でそのまま続ける。

import { exampleSaved } from "../../src/model/index.js";

const rows = {
  mechanical: [
    { id: "road", workers: [], machines: [] },
    { id: "fell", workers: ["A"], machines: ["chainsaw:1"] },
    { id: "winch", workers: ["B"], machines: ["grapple:1", "winch:1"] },
    { id: "process", workers: ["B"], machines: ["processor-025:1"] },
    { id: "carry", workers: ["C"], machines: ["forwarder-4t:1"] },
  ],
  manual: [
    { id: "road", workers: [], machines: [] },
    { id: "fell", workers: ["A"], machines: ["chainsaw:1"] },
    { id: "direct", workers: ["B"], machines: ["grapple:1"] },
    { id: "winch", workers: ["B"], machines: ["grapple:1", "winch:1"] },
    { id: "process", workers: ["B", "C"], machines: ["chainsaw:2", "chainsaw:3"] },
    { id: "carry", workers: ["D"], machines: ["forwarder-4t:1"] },
  ],
};

// planFromCrewType と同じ形のシナリオを返す。
export function fellOnePlan(crewTypeId, districtId = "example", id = `example-${crewTypeId}`) {
  const r = structuredClone(rows[crewTypeId]);
  return { id, name: null, districtId, crewTypeId, workers: [...new Set(r.flatMap((x) => x.workers))].sort(), rows: r };
}

// 例の保存データの車両系の2つのシナリオを、伐倒1人の班に替える。
export function fellOneSaved() {
  const saved = exampleSaved();
  saved.plans = saved.plans.map((p) => (Object.hasOwn(rows, p.crewTypeId) ? fellOnePlan(p.crewTypeId, p.districtId, p.id) : p));
  return saved;
}
