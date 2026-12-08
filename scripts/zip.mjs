// Packs dist/chrome and dist/firefox into zips for uploading to the stores.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { zipSync } from "fflate";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));

function collect(dir, base = dir, out = {}) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) collect(p, base, out);
    else out[relative(base, p).split("\\").join("/")] = [readFileSync(p), { level: name.endsWith(".wasm") ? 6 : 9 }];
  }
  return out;
}

for (const target of ["chrome", "firefox"]) {
  const dir = resolve("dist", target);
  const file = resolve("dist", `video-converter-${pkg.version}-${target}.zip`);
  writeFileSync(file, zipSync(collect(dir)));
  console.log(`→ ${relative(process.cwd(), file)}`);
}
