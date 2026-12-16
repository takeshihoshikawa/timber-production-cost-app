// 文献の一覧：docs/refs.bib から、値と出典で使う短い書誌と長い書誌を作る。
export function parseBib(text) {
  const out = {};
  for (const m of text.matchAll(/@\w+\{([^,\s]+),([\s\S]*?)\n\}/g)) {
    const fields = {};
    for (const f of m[2].matchAll(/(\w+)\s*=\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) fields[f[1].toLowerCase()] = f[2].replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
    const authors = (fields.author ?? fields.editor ?? "").split(/\s+and\s+/).filter(Boolean).map((a) => a.split(",").map((x) => x.trim()).filter(Boolean).join(""));
    const who = authors.length > 2 ? `${authors[0]}ほか` : authors.join("・");
    const where = [fields.journal ?? fields.booktitle ?? fields.publisher ?? fields.institution, fields.volume, fields.pages].filter(Boolean).join(", ");
    out[m[1]] = {
      short: `${who || fields.title}（${fields.year ?? "年不明"}）`,
      full: `${authors.join("・")}（${fields.year ?? "年不明"}）${fields.title ?? ""}${where ? `．${where}` : ""}`,
      url: fields.url ?? null,
    };
  }
  return out;
}
