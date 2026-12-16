import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { coefficients, pendingSources } from "../src/model/coefficients.js";
import { defaultMachines } from "../src/model/defaults.js";

const bib = readFileSync(new URL("../docs/refs.bib", import.meta.url), "utf8");
const keys = new Set([...bib.matchAll(/^@\w+\{([^,]+),/gm)].map(([, key]) => key));

// 係数と機械の費用の出典は、refs.bib の key か、refs.bib に無い資料（pendingSources）のどちらか。
test("係数の出典 id はすべて docs/refs.bib にある", () => {
  const refs = Object.values(coefficients).flatMap((c) => [...(c.refs ?? []), ...Object.values(c.conditions ?? {}).flatMap((x) => x.refs ?? [])]);
  assert.ok(refs.length > 10);
  assert.deepEqual(refs.filter((key) => !keys.has(key)), []);
});

test("refs.bib に無い出典は pendingSources にあり、refs.bib の key と重ならない", () => {
  const pending = [
    ...Object.values(coefficients).flatMap((c) => c.pending ?? []),
    ...Object.values(defaultMachines).map(({ source }) => source).filter((id) => id !== "author" && !keys.has(id)),
  ];
  assert.deepEqual(pending.filter((id) => !Object.hasOwn(pendingSources, id)), []);
  assert.deepEqual(Object.keys(pendingSources).filter((id) => keys.has(id)), []);
  for (const { url } of Object.values(pendingSources)) assert.ok(url === null || url.startsWith("https://"));
});
