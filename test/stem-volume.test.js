import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { stemVolume } from "../src/model/stem-volume.js";

const rows = (name) => {
  const [, ...lines] = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8").trim().split("\n");
  return lines.map((line) => line.split(",").map(Number));
};

// test/fixtures/stemv-tokyo.csv は R の stemv 1.0.0 で stemVolume("東京スギ"/"東京ヒノキ", D, H) を計算した値。
test("東京スギ・東京ヒノキの材積は stemv の計算と一致する（胸高直径 36 cm 未満、階の境目を含む）", () => {
  for (const [dbh, height, sugi, hinoki] of rows("stemv-tokyo.csv")) {
    assert.ok(Math.abs(stemVolume("sugi", dbh, height) - sugi) < 1e-12, `スギ ${dbh} cm ${height} m`);
    assert.ok(Math.abs(stemVolume("hinoki", dbh, height) - hinoki) < 1e-12, `ヒノキ ${dbh} cm ${height} m`);
  }
  assert.equal(stemVolume("sugi", 0, 20), null);
  assert.equal(stemVolume("sugi", 999, 20), null);
  assert.equal(stemVolume("karamatsu", 20, 20), null);
});

// test/fixtures/stemv-tokyo-large.csv は、R の stemv 1.0.0 で胸高直径 35〜75 cm（0.5 cm 刻み）と
// 樹高の帯の境目（11.5・12.5・14.5・16.5・18.5・19.5・20.5・21.5・22.5 m の前後）を計算した値。
// 東京スギの 36 cm 以上の補正（樹高の帯ごとの直線の当てはめ）と、補正の範囲の外を含む。
test("東京スギの胸高直径 36 cm 以上は stemv の補正と一致する", () => {
  for (const [dbh, height, sugi, hinoki] of rows("stemv-tokyo-large.csv")) {
    assert.ok(Math.abs(stemVolume("sugi", dbh, height) / sugi - 1) < 1e-12, `スギ ${dbh} cm ${height} m`);
    assert.ok(Math.abs(stemVolume("hinoki", dbh, height) / hinoki - 1) < 1e-12, `ヒノキ ${dbh} cm ${height} m`);
  }
});
