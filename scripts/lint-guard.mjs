// Lint guard beyond tsc: no floats for money, no console logging of key material.
import { execSync } from "node:child_process";
const hits = execSync(`git grep --untracked -nIE "parseFloat\\(|toFixed\\(|console\\.(log|error)\\([^)]*(privateKey|signKey|PRIVATE_KEY)" -- 'packages/*/src/*.ts' 'apps/demo/src/*.ts' 'scripts/*.ts' || true`, { encoding: "utf8" }).trim();
if (hits) { console.error("lint-guard:\n" + hits); process.exit(1); }
console.log("lint-guard: ok (no float money parsing, no key logging)");
