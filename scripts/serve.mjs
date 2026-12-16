// dist/ を手元で配信する（npm start）。先に npm run build で dist/ を作る。

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dist = resolve(fileURLToPath(new URL("../dist/", import.meta.url)));
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(request.url.split("?")[0]);
  const file = normalize(join(dist, path === "/" ? "index.html" : path));
  if (!file.startsWith(dist + "/") || !types[extname(file)]) {
    response.writeHead(404).end();
    return;
  }
  try {
    const contents = await readFile(file);
    response.writeHead(200, { "Content-Type": types[extname(file)], "Cache-Control": "no-cache" }).end(contents);
  } catch {
    response.writeHead(404).end();
  }
});
server.listen(Number(process.env.PORT ?? 4173), "127.0.0.1", () => {
  console.log(`http://127.0.0.1:${server.address().port}/`);
});
