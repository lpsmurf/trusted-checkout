// Vercel build step (runs on the build machine only; never needed locally).
// Workspace packages point `main` at TypeScript source for tsx/vitest. Vercel does not compile
// TypeScript inside node_modules, so transpile each package's src/ to dist/ with esbuild
// (bundled with tsx) and point `main` at dist/index.js for this build.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const repo = new URL("../../", import.meta.url);
const tsxRequire = createRequire(createRequire(new URL("package.json", repo)).resolve("tsx/package.json"));
const esbuild = tsxRequire("esbuild");
const pkgs = new URL("packages/", repo);
for (const d of readdirSync(pkgs)) {
  const dir = new URL(`${d}/`, pkgs);
  const f = new URL("package.json", dir);
  const p = JSON.parse(readFileSync(f, "utf8"));
  if (p.main !== "src/index.ts") continue;
  const src = fileURLToPath(new URL("src/", dir));
  const entryPoints = readdirSync(src).filter((n) => n.endsWith(".ts") && !n.endsWith(".d.ts")).map((n) => src + n);
  await esbuild.build({ entryPoints, outdir: fileURLToPath(new URL("dist/", dir)), format: "esm", platform: "node", target: "node22", bundle: false, logLevel: "warning" });
  p.main = "dist/index.js";
  p.types = "src/index.ts"; // keep type-checking against the source
  writeFileSync(f, JSON.stringify(p, null, 2));
  console.log("built", p.name, "->", p.main);
}
