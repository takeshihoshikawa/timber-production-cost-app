// 文言の表（web/text/ja.js）の点検。
// 1. 画面と計算のコードに文を書かない（コメントと出典の書名は除く）。
// 2. コードが引く key と、計算が返す id から作る key が、表にそろっている。

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  adjustmentKeys, crewTypes, defaultBusiness, defaultMachines, grades, measuredKeys, rowOrder, species, subsidyMethods,
} from "../src/model/index.js";
import { ja } from "../web/text/ja.js";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const jsFiles = (dir) => readdirSync(new URL(dir, root)).filter((f) => f.endsWith(".js")).map((f) => `${dir}${f}`);

// 日本語の字（かな・漢字・全角の記号）
const japanese = /[　-〿぀-ヿ一-鿿＀-￯]/;
// 行ごとのコメントを除いた部分。文字列の中の " // " はこのリポでは使っていない。
const codeOf = (line) => {
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return "";
  return line.replace(/\s\/\/\s.*$/, "");
};

test("画面のコードに文を書かない（文は web/text/ja.js）", () => {
  const found = [];
  for (const file of jsFiles("web/")) {
    read(file).split("\n").forEach((line, i) => {
      if (japanese.test(codeOf(line))) found.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
});

test("計算のコードに文を書かない（出典の書名は除く）", () => {
  const found = [];
  for (const file of jsFiles("src/model/")) {
    read(file).split("\n").forEach((line, i) => {
      const code = codeOf(line);
      if (file.endsWith("coefficients.js") && /^\s*"[\w-]+": \{ title: "/.test(code)) return;
      if (japanese.test(code)) found.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
});

test("コードが t() で引く key は表にある", () => {
  const missing = [];
  for (const file of jsFiles("web/")) {
    const source = read(file);
    for (const [, key] of source.matchAll(/\bt\("([^"]+)"/g)) if (!Object.hasOwn(ja, key)) missing.push(`${file}: ${key}`);
    // t(`prefix.${id}`) は、その prefix の key が少なくとも1つあること
    for (const [, prefix] of source.matchAll(/\bt\(`([\w.]+\.)\$\{/g)) {
      if (!Object.keys(ja).some((k) => k.startsWith(prefix))) missing.push(`${file}: ${prefix}*`);
    }
  }
  assert.deepEqual(missing, []);
});

test("計算の id から作る key は表にある", () => {
  const keys = [
    ...rowOrder.map((id) => `row.${id}`),
    ...species.map((s) => `species.${s}`),
    ...Object.keys(defaultMachines).map((type) => `machine.${type}`),
    ...Object.keys(crewTypes).map((id) => `crewType.${id}`),
    ...subsidyMethods.map((id) => `subsidyMethod.${id}`),
    ...defaultBusiness.management.map((item) => `management.${item.id}`),
    ...["standard", "downhill", "uphill", "mixed"].map((id) => `direction.${id}`),
    ...grades.map(() => "grade"),
    ...adjustmentKeys.map((key) => `adjust.${key}`), ...measuredKeys.map(([key]) => `adjust.${key}`),
  ];
  // 計算が返す誤り・注意の id（src/model の push({ id: "…" }) と { id: "…", values }）
  for (const file of jsFiles("src/model/")) {
    for (const [, a, b] of read(file).matchAll(/push\(\{ id: "(\w+)"|\{ id: "(\w+)", values/g)) if ((a ?? b) !== "outOfRange") keys.push(`error.${a ?? b}`);
  }
  // 画面が自分で作る誤り
  for (const file of jsFiles("web/")) {
    for (const [, id] of read(file).matchAll(/\{ id: "(\w+)", values/g)) keys.push(`error.${id}`);
  }
  const missing = [...new Set(keys)].filter((k) => !Object.hasOwn(ja, k));
  assert.deepEqual(missing, []);
});

test("誤りの文に出す入力欄の名前は、保存データの場所から作る", async () => {
  const { fieldLabel } = await import("../web/inputs.js");
  const saved = { business: { management: [{ label: null }, { label: "車両費" }] } };
  const cases = {
    "business.salary": "給与",
    "business.workDays": "勤務日数",
    "business.owned.workers": "保有する作業者",
    "business.owned.machines.forwarder-4t": `${ja["machine.forwarder-4t"]}の保有台数`,
    "business.machines.processor-025.lifeYears": `${ja["machine.processor-025"]}の使用年数`,
    "business.management.0": ja["management.planner"],
    "business.management.1": "車両費",
    "business.overhead.rate": "一般管理費の率",
    "business.prices.sugi.A": "スギA材の単価",
    "business.ratios.hinoki": "ヒノキの A／B／C",
    "business.subsidyRate": "補助率（標準経費に対して）",
    "district.dbh": "平均胸高直径",
    "district.species.hinoki.prices.B": "ヒノキB材の単価",
    "district.distance": "平均搬出距離",
    "district.field.winchShare": "ウインチの材積割合",
    "adjustments.k.fell": "伐倒の倍率",
    "adjustments.measured.forwarder-4t": "フォワーダ 4 tの実測値",
  };
  for (const [path, label] of Object.entries(cases)) assert.equal(fieldLabel(path, saved), label, path);
});
