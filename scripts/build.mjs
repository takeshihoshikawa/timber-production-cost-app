// 公開する静的ファイルを dist/ に作る（GitHub Pages に出すもの）。
// 画面（web/）と計算（src/）はフォルダごと写し、ファイルの一覧を持たない。web/app.html は dist/index.html にする。
// 写したあと、dist/ の中の import と、index.html が読むファイルがすべてあるかを確かめる（無ければ失敗する）。

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseBib } from "./bib.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function build(out = join(root, "dist")) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(root, "web"), join(out, "web"), { recursive: true, filter: (path) => !path.endsWith("app.html") });
  cpSync(join(root, "web", "app.html"), join(out, "index.html"));
  cpSync(join(root, "src"), join(out, "src"), { recursive: true });
  mkdirSync(join(out, "examples"));
  cpSync(join(root, "examples", "example-plans.json"), join(out, "examples", "example-plans.json"));
  writeFileSync(join(out, "refs.json"), JSON.stringify(parseBib(readFileSync(join(root, "docs", "refs.bib"), "utf8"))));
  const missing = unresolved(out);
  if (missing.length) throw new Error(`dist/ に無いファイルを読んでいる：\n${missing.join("\n")}`);
  return out;
}

const files = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));

// dist/ の .js の import と、index.html の src・href（同じサイトの相対パス）が指すファイルを確かめる。
export function unresolved(out) {
  const missing = [];
  for (const file of files(out)) {
    const text = file.endsWith(".js") || file.endsWith(".html") ? readFileSync(file, "utf8") : "";
    const targets = file.endsWith(".js")
      ? [...text.matchAll(/(?:^|[\s;])(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']|(?:^|[\s;])import\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gm)].map((m) => m[1] ?? m[2] ?? m[3])
      : file.endsWith(".html") ? [...text.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]) : [];
    for (const target of targets) {
      if (!target.startsWith(".") && file.endsWith(".js")) { missing.push(`${relative(out, file)} → ${target}（相対パスでない）`); continue; }
      if (!existsSync(resolve(dirname(file), target))) missing.push(`${relative(out, file)} → ${target}`);
    }
  }
  return missing;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = build();
  console.log(`公開用のファイルを ${relative(process.cwd(), out) || "."} に出力しました。`);
}
