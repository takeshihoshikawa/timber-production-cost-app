// 文献の一覧：docs/refs.bib から、値と出典で使う短い書誌と長い書誌を作る。
export function parseBib(text) {
  const out = {};
  for (const m of text.matchAll(/@\w+\{([^,\s]+),([\s\S]*?)\n\}/g)) {
    const fields = {};
    for (const f of m[2].matchAll(/(\w+)\s*=\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) fields[f[1].toLowerCase()] = f[2].replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
    // 和文の名前は姓名をつなげ「・」で並べる。欧文の名前は「姓 頭文字」を「, 」で並べる（姓と名がつながって読めなくなるため）。
    const names = (fields.author ?? fields.editor ?? "").split(/\s+and\s+/).filter(Boolean).map((a) => a.split(",").map((x) => x.trim()).filter(Boolean));
    const latin = names.length > 0 && names.every((n) => /^[\x00-\u024f\s.,'-]+$/.test(n.join("")));
    const authors = latin
      ? names.map(([family, given = ""]) => [family, given.split(/[\s-]+/).filter(Boolean).map((g) => `${g[0]}.`).join("")].filter(Boolean).join(" "))
      : names.map((n) => n.join(""));
    const sep = latin ? ", " : "・";
    const lead = latin ? names.map(([family]) => family) : authors;
    const who = lead.length > 2 ? `${lead[0]}ほか` : lead.join(sep);
    const where = [fields.journal ?? fields.booktitle ?? fields.publisher ?? fields.institution, fields.volume, fields.pages].filter(Boolean).join(", ");
    out[m[1]] = {
      short: `${who || fields.title}（${fields.year ?? "年不明"}）`,
      full: `${authors.join(sep)}（${fields.year ?? "年不明"}）${fields.title ?? ""}${where ? `．${where}` : ""}`,
      url: fields.url ?? null,
    };
  }
  return out;
}
