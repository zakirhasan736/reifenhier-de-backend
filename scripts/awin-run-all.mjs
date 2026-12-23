#!/usr/bin/env node
/**
 * The whole AWIN cycle now, in the order the cron uses, one step after the other:
 *   1. download the CSV feed, import new / changed / removed products, compare prices
 *   2. price cycle: remove dead offers, read the shop prices
 *   3. tracking check: clicks vs. AWIN, sales vs. our database (read-only)
 *
 *   npm run awin:run-all
 *   npm run awin:run-all -- --skip-prices     # steps 1 and 3 (the price step takes longest)
 *   npm run awin:run-all -- --check-only      # changes nothing: compare feed, dry-run prices, tracking
 *   npm run awin:run-all -- --scrape          # also reviews and product images after the import
 *
 * Safe next to the cron: every step uses the same locks (it waits for a running
 * import and never starts a second price cycle). Exit code 1 = a step needs attention.
 */
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { planSteps, resultOf } from "../src/api/utils/awinRunPlan.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

let steps;
try {
  steps = planSteps(process.argv.slice(2));
} catch (e) {
  console.error(e.message);
  process.exit(2);
}

const run = (step) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(root, step.script), ...step.args], { cwd: root, stdio: "inherit" });
    child.on("error", (e) => { console.error(e.message); resolve(null); });
    child.on("close", resolve);
  });

const summary = [];
for (const [i, step] of steps.entries()) {
  console.log(`\n━━━ ${i + 1}/${steps.length} ${step.name} ━━━`);
  const started = Date.now();
  const result = resultOf(step, await run(step));
  summary.push({ step: step.name, result: result.text, minutes: +((Date.now() - started) / 60000).toFixed(1), ok: result.ok });
}

console.log("\n━━━ Summary ━━━");
console.table(summary.map(({ ok, ...row }) => ({ "": ok ? "✓" : "⚠", ...row })));
process.exit(summary.every((s) => s.ok) ? 0 : 1);
