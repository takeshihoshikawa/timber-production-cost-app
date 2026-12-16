// 立木幹材積（林野庁 1970「立木幹材積表 東日本編」、細田ら 2010 森林計画学会誌 44:23-39）。
// 静岡県は旧東京営林局の「東京スギ」「東京ヒノキ」を使う。係数と式は R パッケージ stemv 1.0.0
// （https://github.com/dulvrq/stemv、MIT License、Copyright (c) 2024 stemv authors）から、この2つだけを移した。
// v = 10^(a + b·log10(胸高直径 cm) + c·log10(樹高 m))。胸高直径の階で係数を切り替える（下限以上・上限未満）。
// 東京スギの胸高直径 36 cm 以上には、stemv が樹高の帯ごとに加える補正（材積表の値への直線の当てはめ）も移した。
// stemv の stemVolume() の「東京スギ」の分岐、linearImputeVolume()、calcStemVolumeMulti(adj = "3w") と同じ計算。

// stemv が警告を出す上限（胸高直径 999 cm 以上）。
export const stemVolumeDbhLimit = 999;

const tables = {
  sugi: { rows: [ // 東京スギ
    [0, 11, -4.172632, 1.753904, 1.040853],
    [11, 31, -4.219069, 1.849344, 1.008086],
    [31, 41, -4.211821, 1.944187, 0.894801],
    [41, 999, -3.921218, 1.600066, 1.075361],
  ] },
  hinoki: { rows: [ // 東京ヒノキ
    [0, 11, -4.230151, 1.906941, 0.942734],
    [11, 21, -4.354186, 1.867405, 1.108487],
    [21, 999, -4.229853, 1.710344, 1.175119],
  ] },
};

// 階ごとの式そのまま（補正なし）。stemv の calcStemVolume(eq_type = 1)。
function rawVolume(table, dbh, height) {
  const row = table.rows.find(([lower, upper]) => dbh >= lower && dbh < upper);
  if (!row) return null;
  const [, , a, b, c] = row;
  return 10 ** (a + b * Math.log10(dbh) + c * Math.log10(height));
}

const between = (d1, v1, d2, v2, d) => v1 + (v2 - v1) / (d2 - d1) * (d - d1);

// 東京スギの 36 cm 以上の補正。樹高の帯 [下限, 上限) ごとに、胸高直径の範囲 [d1, d2] を直線で当てはめる。
// 樹高 16.5 m 未満は d1 ＝ 36 cm の式の値、16.5 m 以上は d1 ＝ 40 cm で、40 cm の値は階の境目（41 cm）の前後
// 38・40・42 cm の平均（stemv の adj = "3w"）。
const sugiLargeBands = [
  [-Infinity, 11.5, 36, 70, false],
  [11.5, 12.5, 36, 68, false],
  [12.5, 14.5, 36, 62, false],
  [14.5, 16.5, 36, 60, false],
  [16.5, 18.5, 40, 60, true],
  [18.5, 19.5, 40, 58, true],
  [19.5, 20.5, 40, 54, true],
  [20.5, 21.5, 40, 52, true],
  [21.5, 22.5, 40, 50, true],
];

function sugiLarge(table, dbh, height) {
  const band = sugiLargeBands.find(([low, high, d1, d2]) => height >= low && height < high && dbh >= d1 && dbh <= d2);
  if (!band) return null;
  const [, , d1, d2, smoothed] = band;
  const v1 = smoothed
    ? (rawVolume(table, 38, height) + rawVolume(table, 40, height) + rawVolume(table, 42, height)) / 3
    : rawVolume(table, d1, height);
  return between(d1, v1, d2, rawVolume(table, d2, height), dbh);
}

export function stemVolume(species, dbh, height) {
  const table = tables[species];
  if (!table || !(dbh > 0) || !(dbh < stemVolumeDbhLimit) || !(height > 0)) return null;
  if (species === "sugi") {
    const corrected = sugiLarge(table, dbh, height);
    if (corrected !== null) return corrected;
  }
  return rawVolume(table, dbh, height);
}

