// 補助金の見込額（計算仕様 10章）。令和7年度の静岡県標準単価表4・5を収録。
// settings の thinningRate・roadRate は小数（0.68 なら 68%）。input.js が % から換算した経営体の補助率（間伐・作業道で共通）。

const ratesWithoutSatellite = {
  low: [106, 92, 95, 82, 62],
  vehicle: [[180,154,157,145,125],[254,217,220,207,187],[329,279,282,270,250],[403,342,345,332,312],
    [477,404,407,395,375],[551,467,470,457,437],[626,529,532,520,500],[700,592,595,582,562]],
  manual: [[213,184,186,174,154],[320,276,278,266,246],[428,367,370,358,338],[535,459,462,450,430],
    [642,551,554,541,522],[749,643,646,633,613],[857,735,737,725,705],[964,827,829,817,797]],
  cable: [[197,168,170,158,138],[288,243,246,234,214],[379,319,322,309,290],[470,395,397,385,365],
    [561,470,473,461,441],[653,546,549,536,517],[744,622,624,612,592],[835,697,700,688,668]],
};

const ratesWithSatellite = {
  low: [107, 93, 95, 83, 63],
  vehicle: [[182,156,158,146,126],[257,219,222,209,189],[332,282,285,272,252],[407,345,348,335,315],
    [481,408,411,398,378],[556,471,474,461,442],[631,534,537,525,505],[706,597,600,588,568]],
  manual: [[215,185,188,176,156],[323,278,281,268,248],[432,371,373,361,341],[540,463,466,454,434],
    [648,556,559,546,526],[756,649,651,639,619],[865,741,744,732,712],[973,834,837,824,804]],
  cable: [[199,169,172,159,139],[291,246,248,236,216],[383,322,325,312,292],[475,398,401,389,369],
    [567,475,477,465,445],[659,551,554,541,521],[751,627,630,618,598],[843,704,707,694,674]],
};

// 収録した年度（令和7年度・静岡県）と、施業区分（表の列の順）。名前は画面の文言の表に置く。
export const subsidyYears = [2025];
export const subsidyMethods = ["selective", "row", "individual", "mosaic", "multi"];

// 作業道開設の標準単価（表5、円/m）。地山傾斜 15度以上と、15度未満（支障木の伐採あり・なし）。
export const roadUnits = { steep: 3000, gentle: 1300, gentleClear: 1100 };

export function subsidyEstimate(settings, system, { area, volume, road }) {
  const table = settings.satellite ? ratesWithSatellite : ratesWithoutSatellite;
  const yearSupported = subsidyYears.includes(settings.year);
  // 区分の境目が丸めの誤差で下の区分にならないようにする。
  const density = area > 0 ? volume / area + 1e-9 : 0;
  const ageRule = system === "vehicle" && settings.thinning === "selective";
  const method = ageRule && settings.age !== null && settings.age <= 7 ? "row" : settings.thinning;
  const row = density < 10 ? table.low : table[system][Math.min(7, Math.floor(density / 10) - 1)];
  const thinning = yearSupported ? row[subsidyMethods.indexOf(method)] * 1000 : null;
  const narrowValid = !settings.roadNarrow || (settings.roadSlope >= 15 && settings.narrowEligible);
  const roadUnit = yearSupported && narrowValid ? (settings.roadSlope >= 15 ? roadUnits.steep : settings.obstacles ? roadUnits.gentle : roadUnits.gentleClear) : null;
  const thinningReady = yearSupported && settings.thinningEligible && settings.thinningRate !== null && (!ageRule || settings.age !== null);
  const roadReady = settings.roadEligible && settings.roadRate !== null && roadUnit !== null;
  const thinningAmount = thinningReady ? area * thinning * settings.thinningRate : 0;
  const roadAmount = roadReady ? road * roadUnit * settings.roadRate : 0;
  return { thinning, roadUnit, thinningAmount, roadAmount, amount: thinningAmount + roadAmount,
    thinningReady, roadReady, density, method };
}
