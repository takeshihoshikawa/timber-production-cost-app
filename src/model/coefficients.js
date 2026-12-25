// 係数と出典（計算仕様 4章・7章）。データだけを置く。
// 出典は refs（docs/refs.bib の key）で持つ。refs.bib に無い資料は pending（書誌と URL）に置く。
// range は式の観測範囲。外れても計算は止めず、注意（notes）を出す。

export const calcVersion = "2026-12-25.4"; // 同じ日に2度変えたときは .2 を付ける

export const standardHours = 6;

export const coefficients = {
  // 機械の回送費（静岡県の設計単価表 表7 と設計基準の算定基準）。1台片道 ＝ 1時間の運転費用 ×（beta × 片道 km ＋ alpha）分 ÷ 60 × 特大割増。
  // 搬入と搬出で trips 回。車種は設計基準の計算例の機械に合わせる。バックホウは作者がグラップルと同じ車種を当てた。
  // ここに無い機械は回送費を数えない（チェーンソーとウインチは単独で運ばない。タワーヤーダは自走）。
  haul: {
    beta: 4.8, oversize: 1.6, trips: 2,
    trucks: { t15: { hourly: 11953, alpha: 27 }, t11: { hourly: 10998, alpha: 21 }, t8: { hourly: 9315, alpha: 18 }, t6: { hourly: 8329, alpha: 16 } },
    machines: { "processor-025": "t15", "processor-045": "t15", "forwarder-4t": "t11", "forwarder-6t": "t11", swing: "t8", grapple: "t6", backhoe: "t6" },
    refs: [], pending: ["shizuoka2026tankahyo"],
  },
  stemVolume: {
    refs: ["rinya1970rituboku", "hosoda2010zaiseki", "stemv2024"],
  },
  // a × 胸高直径^b ＋ 定数 は1本の正味の秒数なので、other（伐倒その他）を足し、workShare（作業従事率）を掛けて1日に直す。
  fell: {
    a: 1.12, b: 1.25,
    constants: { sugi: { downhill: 69.5, uphill: 132.6 }, hinoki: { downhill: 106.5, uphill: 228.2 } },
    other: 0.388, workShare: 0.668,
    // 方向を指定しないときの上方の割合。ガイドラインの伐倒方向（斜面の下方向に対し左右105度まで＝210度）を下方とし、残りの150度を上方とみなす。
    standardUphillShare: 150 / 360,
    range: { dbh: [10, 35] },
    refs: ["nomura2015chainsaw", "takano2021kaibatsu"],
  },
  // a × 造材積^b m³/人日
  handBuck: { a: 29.994, b: 0.4796, range: { logVolume: [0.08, 1.1] }, refs: ["sasaki2011sagyokotei"] },
  // slope × 立木材積/本 ＋ intercept 秒/本
  "processor-025": { slope: 72.97, intercept: 197.38, refs: ["shiraishi2009kanbatsu"] },
  // base ＋ slope × (立木材積/本 − pivot) ＋ extra 秒/本。浜松の観測に長野の傾きを当て、extra に川根本町の丸太集積と枝条処理を足す。
  "processor-045": { base: 96.6, slope: 72.97, pivot: 0.50, extra: 58 + 20, refs: ["watai2012romitsudo", "shiraishi2009kanbatsu"] },
  // standingHourly は木寄せした立木の材積なので、利用の割合と実働時間を掛けて日生産性にする。
  direct: { standingHourly: 13.63, refs: ["miyazaki2011sagyokotei"] },
  // 併用区の平均材積/本 を、ウインチの秒/本 ＋ 移動・その他の秒/本 で割る（計算仕様 4章）。
  winchPair: { hourly: (14.7 / 58) * 3600 / (2355 / 18 + (1100 + 420) / 58), refs: ["narazaki2009biomass"] },
  winchSolo: { standingHourly: 5.80, refs: ["miyazaki2011sagyokotei"] },
  // 積載材積 ＝ 最大積載質量 × payloadShare ÷ density（生比重）。最大積載質量 4 t・6 t は設計基準の区分 L4・L6 の中ほど。
  forwarder: {
    payloadShare: 0.90, density: 0.80,
    payloads: { "forwarder-4t": 4, "forwarder-6t": 6 },
    conditions: {
      // 観測の時間の割合から走行速度と積み下ろしの秒/m³ を出すので、距離を変えると走行時間だけが変わる。
      nagano: { observed: { seconds: 12956, volume: 31.39, distance: 259.01, trips: 7,
        shares: { empty: 0.14, loading: 0.39, loaded: 0.10, unloading: 0.37 } },
      range: { distance: [0, 260] }, refs: ["shiraishi2009kanbatsu"] },
      mie: { speeds: { empty: 7.8, loaded: 6.7 }, loading: 146.2, unloading: 77.2, refs: ["nomura2017forwarder"] },
    },
    pending: ["ffpri-seika13"],
  },
  tower: { hourly: 3.5, refs: ["shizuoka2025sekkeikijun"] },
  // 開田の平均 77 m の観測。距離による補正はしない。
  swing: { stemsPerTrip: 2, secondsPerTrip: 335, refs: ["miyazaki2011sagyokotei"] },
  // 索線1本の秒数 ＝ secondsPerMeter × 距離 ＋ seconds。スイングヤーダは設計基準の分を秒に直した。
  // crew は設計基準の人員（別表2）で、これより少なくは組めない。人を足すと、人日が一定のまま日数が縮む
  // （Stampfer ほか：作業者 2〜4人の観測で、架設・撤去の人時は人数によらない）。
  setup: {
    tower: { secondsPerMeter: 8.1699, seconds: 3179.2, crew: 2 },
    swing: { secondsPerMeter: 0.2333 * 60, seconds: 60, crew: 3 },
    refs: ["shizuoka2025sekkeikijun", "stampfer2006installation"],
  },
  stack: { hourly: 15, refs: ["shizuoka2025sekkeikijun"] },
  road: { metersPerDay: 25, refs: ["ffpri2020sagyodo"] },
  subsidy: { refs: [], pending: ["shizuoka2025hyojuntanka"] },
};

// refs.bib に無い出典の書誌と URL。
export const pendingSources = {
  "mhlw-chainsaw2015": { title: "厚生労働省「チェーンソーによる伐木等作業の安全に関するガイドライン」（平成27年12月7日 基発1207第3号）", url: "https://www.mhlw.go.jp/content/11300000/001398723.pdf" },
  "shizuoka2026hojokinyoukou": { title: "静岡県 林業関係事業補助金交付要綱（令和8年3月31日改正）別表 森林環境保全直接支援事業",
    url: "https://www2.pref.shizuoka.jp/all/kenkoho.nsf/webview2/3F50E7DA14EC3BE349258C43000589BE/$FILE/ringyoukankeijigyoukouhuyoukou.pdf" },
  "rinya-seibi-aramashi": { title: "林野庁「森林整備事業のあらまし」（国の補助率 3/10、査定係数 170）",
    url: "https://www.rinya.maff.go.jp/j/seibi/zourinkikaku/attach/pdf/shinrinseibi_aramashi-99.pdf" },
  "shizuoka2025hyojuntanka": { title: "静岡県 令和7年度 森林整備事業 標準単価表（表4・5）", url: null },
  "rinya2025hakusho": { title: "林野庁「令和7年度 森林・林業白書」資料2-19 全産業と林業従事者の年間平均給与",
    url: "https://www.rinya.maff.go.jp/j/kikaku/hakusyo/r7hakusyo_h/all/chap2_1_3.html" },
  "nca2025chingin": { title: "全国農業会議所「農作業料金・農業労賃に関する調査結果 令和7年（概要）」表15",
    url: "https://www.nca.or.jp/upload/nousagyou_r7.pdf" },
  "kyoukaikenpo2026": { title: "協会けんぽ 令和8年度 都道府県単位保険料率（静岡支部）",
    url: "https://www.kyoukaikenpo.or.jp/about/business/insurance_rate/rate_prefectures/r08" },
  "mhlw-rousai2025": { title: "厚生労働省 労災保険率（令和7・8年度）",
    url: "https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/koyou_roudou/roudoukijun/rousai/rousaihoken06/rousai_hokenritsu_kaitei.html" },
  "yamagata-koyou2026": { title: "山形労働局 令和8年度の雇用保険料率",
    url: "https://jsite.mhlw.go.jp/yamagata-roudoukyoku/koyouhoken-20250213.html" },
  "rinya2021jirei5": { title: "林野庁 令和3年度 事例 No.5（取付ウインチの購入価格・2人の編成）",
    url: "https://www.rinya.maff.go.jp/j/kaihatu/attach/pdf/R3jirei-7.pdf" },
  "jfic2025genboku": { title: "日本林業調査会「健全で持続可能な原木・製品輸送の発展に向けて」（林野庁補助事業、2025年3月）図5-2-2-13 運送事業者への距離別委託支払い運賃（p.77）",
    url: "https://www.j-fic.com/wp/wp-content/uploads/2025/06/900800f6db275080d65d2e51ac420552.pdf" },
  "author2026kikaikakaku": { title: "作者の試算：高性能林業機械の購入価格（2026年12月）", url: null },
  "shizuoka2026tankahyo": { title: "静岡県 令和8年度県営林事業設計単価表（5月版）表7 トラック運転単価", url: null },
  "maff2016sonryo": { title: "農林水産省 土地改良事業等一般機械損料算定表 別表第1（2016年3月更新版）バックホウ標準型 0.28/0.2 m³ 第3次基準値の基礎価格", url: null },
  "ffpri-seika13": { title: "福井県の樹皮付きスギ丸太の生比重の試験（表1）",
    url: "https://www.ffpri.go.jp/pubs/documents/seika-13.pdf" },
};
