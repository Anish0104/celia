// Phone app tests:  npm test   (node app/_tests/run.mjs)
// Compiles the testable code (_lib, _views, tests) with the repo's TypeScript to a temp dir, then runs
// Node's built-in test runner. No extra packages.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(here, "../..");
const out = mkdtempSync(join(tmpdir(), "celia-app-tests-"));
execFileSync(join(web, "node_modules/.bin/tsc"), ["-p", join(here, "tsconfig.json"), "--outDir", out], { stdio: "inherit" });
const tests = readdirSync(join(out, "_tests")).filter((f) => f.endsWith(".test.js")).map((f) => join(out, "_tests", f));
execFileSync(process.execPath, ["--test", ...tests], {
  stdio: "inherit", env: { ...process.env, CELIA_REPO: web, NODE_PATH: join(web, "node_modules") },
});
