// 読み込みの規則。画面は計算の入口 src/model/index.js だけを読み、計算は画面を読まない。

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const imports = (dir) => readdirSync(new URL(dir, import.meta.url)).filter((f) => f.endsWith(".js")).flatMap((file) => {
  const text = readFileSync(new URL(`${dir}${file}`, import.meta.url), "utf8");
  return [...text.matchAll(/(?:^|[\s;])(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']/gm)].map((m) => [file, m[1]]);
});

test("画面は計算の入口 index.js だけを読む", () => {
  const outside = imports("../web/").filter(([, target]) => target.includes("src/") && target !== "../src/model/index.js");
  assert.deepEqual(outside, []);
});

test("計算は画面と Node の機能を読まない", () => {
  const outside = imports("../src/model/").filter(([, target]) => !target.startsWith("./"));
  assert.deepEqual(outside, []);
});
