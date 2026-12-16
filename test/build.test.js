// ビルド（scripts/build.mjs）が、画面の読むファイルをすべて dist/ に入れることを確かめる。

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build, unresolved } from "../scripts/build.mjs";

test("ビルドした dist/ の import と index.html の読むファイルがすべてある", () => {
  const out = build(mkdtempSync(join(tmpdir(), "timber-dist-")));
  try {
    assert.deepEqual(unresolved(out), []);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("無いファイルを読む import は見つける", () => {
  const out = mkdtempSync(join(tmpdir(), "timber-missing-"));
  try {
    writeFileSync(join(out, "a.js"), 'import {\n  x,\n} from "./b.js";\nexport { y } from "./c.js";\nimport "../outside.js";\n');
    writeFileSync(join(out, "b.js"), "export const x = 1;\n");
    writeFileSync(join(out, "index.html"), '<script type="module" src="a.js"></script><link href="d.css" rel="stylesheet">');
    assert.deepEqual(unresolved(out).sort(), ["a.js → ../outside.js", "a.js → ./c.js", "index.html → d.css"]);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
