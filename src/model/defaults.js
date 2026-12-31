// 公開版の標準値（費用データと出典、計算仕様 3章）。経営体の設定・例の施業地・テンプレート。
// 画面と同じ単位（比率は %）で持つ。小数への換算は input.js だけで行う。

import { standardHours } from "./coefficients.js";

const county = "shizuoka2025sekkeikijun";
// 静岡県 設計基準 別表1 の燃料・油脂費は円/時で示されているので、円/日（× 標準実働 6時間）で持つ。
// 燃料の消費量（L/日）と単価（円/L）を入れたときは、その積を使う（input.js）。
// 機械の年間稼働日数は持たない。機械は班と一緒に動くとみなし、償却の分母も年間能力も作業者の勤務日数で数える（計算仕様 8章）。
// 機械の名前は画面の文言の表（web/text/ja.js）に置く。行末のコメントはアプリの機種の区分。
const countyMachine = (purchasePrice, repairRate, ratedHours, fuelPerHour, extra = {}) => ({
  purchasePrice, purchaseSubsidy: 0, lifeYears: 6, repairRate, ratedHours,
  fuelLitersPerDay: null, fuelPrice: null, fuelPerDay: fuelPerHour * standardHours, wearPerM3: 0,
  source: county, priceSource: county, priceConfidence: null, ...extra,
});
// 高性能林業機械の購入価格は、設計基準の価格が古いので作者が置いた案（確かさ low・mid・high を値と出典に出す）。
// 購入補助は高性能林業機械だけ購入価格の 50%（作者の仮定）。修理費率・耐用時間・燃料は設計基準のまま。
const highPerformance = (purchasePrice, priceConfidence) => ({
  purchasePrice, purchaseSubsidy: purchasePrice * 0.5, priceSource: "author2026kikaikakaku", priceConfidence,
});

export const defaultMachines = {
  chainsaw: countyMachine(202000, 85, 3330, 264, { lifeYears: 3, wearPerM3: 20 }), // チェーンソー
  "processor-025": countyMachine(0, 30, 7225, 332.1, highPerformance(20000000, "low")), // プロセッサ 0.25型
  "processor-045": countyMachine(0, 30, 7225, 628.2, highPerformance(31000000, "mid")), // プロセッサ 0.45型
  grapple: countyMachine(8500000, 40, 8500, 376.1), // グラップル 0.25型
  // 積載 4 t・6 t は、設計基準の区分 L4（3 t 以上 5 t 未満）・L6（5 t 以上 7 t 未満）の修理費率・耐用時間・燃料。
  "forwarder-4t": countyMachine(0, 70, 5525, 458.5, highPerformance(12500000, "mid")), // フォワーダ 4 t
  "forwarder-6t": countyMachine(0, 70, 5525, 832.5, highPerformance(18500000, "mid-high")), // フォワーダ 6 t
  tower: countyMachine(0, 27, 6300, 571.1, { wearPerM3: 86, ...highPerformance(32000000, "low") }), // 中型タワーヤーダ（主索式）
  swing: countyMachine(0, 20, 6800, 229, highPerformance(32500000, "mid")), // スイングヤーダ 0.45型
  // 取付ウインチは主機の燃料を使う（燃料 0）。修理費算出用の耐用時間は 6年 × 200日 × 6時間。
  winch: { purchasePrice: 900000, purchaseSubsidy: 0, lifeYears: 6,
    repairRate: 0, ratedHours: 7200, fuelLitersPerDay: null, fuelPrice: null, fuelPerDay: 0, wearPerM3: 0,
    source: "rinya2021jirei5", priceSource: "rinya2021jirei5", priceConfidence: null },
  // バックホウの価格は農水省の損料算定表の基礎価格。修理費率・耐用時間・燃料は作者の計算表（Excel）の値（作者の仮定値）。
  backhoe: { purchasePrice: 7070000, purchaseSubsidy: 0, lifeYears: 6,
    repairRate: 40, ratedHours: 7200, fuelLitersPerDay: 30, fuelPrice: 120, fuelPerDay: null, wearPerM3: 0,
    source: "author", priceSource: "maff2016sonryo", priceConfidence: null },
};

// other は利用者が名前を付ける3つ目の樹種。作業（材積・生産性）はスギと同じに扱い、売上の比率と単価だけを別に持つ。
export const species = ["sugi", "hinoki", "other"];
export const grades = ["A", "B", "C"];

export const defaultBusiness = {
  salary: 3610000,
  benefits: null, // 空欄なら 給与 × benefitsRate（input.js）
  benefitsRate: 0.21, // 法定の事業主負担の率の合計 21.0%（費用データと出典）
  workDays: 217,
  // 一般管理費は作者の計算表（Excel）の6費目（作者の仮定値）。管理人件費はプランナー1人分。
  management: [
    { id: "planner", amount: 10000000 },
    { id: "travel", amount: 500000 },
    { id: "office", amount: 100000 },
    { id: "operations", amount: 100000 },
    { id: "taxes", amount: 100000 },
    { id: "facilities", amount: 1000000 },
  ],
  overhead: { method: "daily", rate: null },
  machines: defaultMachines,
  // 保有する人と機械：null は「シナリオの班に合わせる」。指定するときは { workers, machines: { 種類: 台数 } }。
  owned: null,
  mix: { sugi: 50, hinoki: 50, other: 0 },
  // A＋B＋C は立木材積に対する割合。残りの 20% は林地残材。
  ratios: { sugi: { A: 30, B: 30, C: 20 }, hinoki: { A: 30, B: 30, C: 20 }, other: { A: 30, B: 30, C: 20 } },
  prices: { sugi: { A: 15000, B: 12000, C: 7000 }, hinoki: { A: 20000, B: 15000, C: 7000 }, other: { A: 15000, B: 12000, C: 7000 } },
  // 年間の事業量は面積で入れ、販売材積は ha あたり販売材積を掛けて求める。空欄（null）なら確保済みの事業量は出さない。
  annualArea: null,
  volumePerHectare: 80,
  // 事業面積 1 ha あたりに新しく開設する作業道（m）。既設を使えるかで変わり、0 にもなるので、施業地の延長からは求めない。
  roadLengthPerHectare: 0,
  ownerPayment: 1000,
  delivery: 2000,
  // 販売経費。作者の計算表（Excel）「施業提案書（収支計算表）」の値（作者の仮定値）。木材運搬費とは別。
  salesExpense: 2000,
  // 間伐・作業道で共通の補助率（%、標準経費に対して）。静岡県の林業関係事業補助金交付要綱で事業費の 4/10（林野庁の資料では国 3/10・県 1/10）、
  // 事業費 ＝ 標準経費 × 査定係数 170/100 なので標準経費の 68%。市町村の上乗せは別（含めない）
  subsidyRate: 68,
  targetProfit: 0,
  // フォワーダの走行と積み下ろしの速さの出典、1回に積む材積（m³、機械の種類ごと。空欄は最大積載質量から）
  forwarder: { condition: "nagano", loads: {} },
};

// 施業地の条件の標準値（空欄を埋める値）。
// 樹種を分けず1組（2026-12-21）。
export const defaultTree = { dbh: 25, height: 21 };

export const defaultField = {
  direction: "standard", uphillShare: 42,
  winchShare: 10,
  soloWinch: { source: "saku", daily: null, evidence: "" },
  roadSpacing: 40, slope: null, roadGrade: null, shortSegment: false,
  fellReach: 15, cableDistance: null, machineReach: null, access: null, landing: null,
};

// 架線の標準値（計算仕様 4章）。機種で変わるので、空欄のときに機種から選ぶ。
export const cableDefaults = { tower: { cableDistance: 250, machineReach: 30 }, swing: { cableDistance: 75, machineReach: 10 } };
export const vehicleMachineReach = 25;

export const defaultDistrictConditions = {
  distance: 200, roadLength: 0,
  // 機械の回送の片道距離（km）。根拠の無い作者の仮定値。
  haulDistance: 20,
};

export const defaultSubsidy = {
  year: 2025, thinning: "selective", age: null, satellite: false,
  thinningEligible: true, roadEligible: true, roadSlope: 15, roadNarrow: false, narrowEligible: false, obstacles: true,
};

// 例の施業地（作者の仮定）。
// 補助金の条件：定性間伐、10齢級（補助対象の8齢級以上から作者が選んだ値）。
export const exampleDistrict = {
  id: "example", name: null, example: true, // 名前は画面がつける（例の施業地）
  area: 10,
  standingTotal: 1000, sugiShare: null, otherShare: null, dbh: null, height: null,
  species: {
    sugi: { ratios: null, prices: null },
    hinoki: { ratios: null, prices: null },
    other: { ratios: null, prices: null },
  },
  distance: null, roadLength: null, roadDaily: null, haulDistance: null, ownerPayment: null, delivery: null,
  field: {}, subsidy: { thinning: "selective", standAge: 50, thinningEligible: true },
};

// テンプレート（割り当ての初めの形）。名前は画面の文言の表に置く。行は工程（計算仕様 6章の i）。機械は「種類:番号」の1台ごと。
// 作業道開設には班の1人とバックホウを初めから割り当てる（開設延長が 0 なら計算に入れない）。
// 車両系の木寄せは、木寄せ（直取り、direct）と木寄せ（winch）の2行。ウインチの材積割合は施業地の現場条件。
// 機械造材では、直取りの分をプロセッサが伐倒位置から掴む（造材に含める）ので、直取りの行を置かない。
export const crewTypes = {
  // 機械造材（mechanical）と手造材（manual）は伐倒を2人にする。伐倒1人ではどちらのシナリオも伐倒が詰まり、造材の方法を
  // 変えても工期が変わらないため。伐倒2人ではボトルネックが造材を受け持つ人に移る（計算仕様 6.1 の (5) と (3)）。
  mechanical: {
    system: "vehicle",
    workers: ["A", "B", "C", "D", "E"],
    rows: [
      { id: "road", workers: ["E"], machines: ["backhoe:1"] },
      { id: "fell", workers: ["A", "B"], machines: ["chainsaw:1", "chainsaw:2"] },
      { id: "winch", workers: ["C"], machines: ["grapple:1", "winch:1"] },
      { id: "process", workers: ["C"], machines: ["processor-025:1"] },
      { id: "carry", workers: ["D"], machines: ["forwarder-4t:1"] },
    ],
  },
  manual: {
    system: "vehicle",
    workers: ["A", "B", "C", "D", "E", "F"],
    rows: [
      { id: "road", workers: ["F"], machines: ["backhoe:1"] },
      { id: "fell", workers: ["A", "B"], machines: ["chainsaw:1", "chainsaw:2"] },
      { id: "direct", workers: ["C"], machines: ["grapple:1"] },
      { id: "winch", workers: ["C"], machines: ["grapple:1", "winch:1"] },
      { id: "process", workers: ["C", "D"], machines: ["chainsaw:3", "chainsaw:4"] },
      { id: "carry", workers: ["E"], machines: ["forwarder-4t:1"] },
    ],
  },
  // 機械造材と同じ人数の手造材（計算仕様 6.1 の (2)）。人件費をそろえて、プロセッサを入れる班と入れない班の年間の採算を比べるため。
  manualOneFeller: {
    system: "vehicle",
    workers: ["A", "B", "C", "D", "E"],
    rows: [
      { id: "road", workers: ["E"], machines: ["backhoe:1"] },
      { id: "fell", workers: ["A"], machines: ["chainsaw:1"] },
      { id: "direct", workers: ["B"], machines: ["grapple:1"] },
      { id: "winch", workers: ["B"], machines: ["grapple:1", "winch:1"] },
      { id: "process", workers: ["B", "C"], machines: ["chainsaw:2", "chainsaw:3"] },
      { id: "carry", workers: ["D"], machines: ["forwarder-4t:1"] },
    ],
  },
  // 架設・撤去は班の全員で受け持つ（設計基準の人員より多いので、そのぶん日数が縮む。計算仕様 4章）。
  tower: {
    system: "cable",
    workers: ["A", "B", "C", "D", "E", "F", "G"],
    rows: [
      { id: "road", workers: ["G"], machines: ["backhoe:1"] },
      { id: "fell", workers: ["A", "B"], machines: ["chainsaw:1", "chainsaw:2"] },
      { id: "cable", workers: ["C", "D", "E"], machines: ["tower:1"] },
      { id: "setup", workers: ["A", "B", "C", "D", "E", "F"], machines: ["tower:1"] },
      { id: "process", workers: ["F"], machines: ["processor-045:1"] },
    ],
  },
  swing: {
    system: "cable",
    workers: ["A", "B", "C", "D", "E", "F"],
    rows: [
      { id: "road", workers: ["F"], machines: ["backhoe:1"] },
      { id: "fell", workers: ["A", "B"], machines: ["chainsaw:1", "chainsaw:2"] },
      { id: "cable", workers: ["C", "D"], machines: ["swing:1"] },
      { id: "setup", workers: ["A", "B", "C", "D", "E"], machines: ["swing:1"] },
      { id: "process", workers: ["E"], machines: ["processor-045:1"] },
    ],
  },
};

// テンプレートからシナリオを作る。割り当てはテンプレートのまま。
export function planFromCrewType(crewTypeId, districtId = exampleDistrict.id, id = `example-${crewTypeId}`) {
  const type = crewTypes[crewTypeId];
  return {
    id, name: null, districtId, crewTypeId, // 名前は画面がつける（テンプレートの名前）
    workers: [...type.workers],
    rows: type.rows.map((row) => ({ id: row.id, workers: [...row.workers], machines: [...row.machines] })),
  };
}
