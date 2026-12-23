/** Steps of scripts/awin-run-all.mjs (pure, so the order and flags can be tested). */
const FLAGS = ["--check-only", "--skip-prices", "--scrape"];

export function planSteps(args = []) {
    const unknown = args.filter((a) => !FLAGS.includes(a));
    if (unknown.length) throw new Error(`Unknown option ${unknown.join(", ")}. Use: ${FLAGS.join(", ")}`);
    const check = args.includes("--check-only");
    const steps = [{
        id: "import",
        name: check ? "Compare AWIN feed (no import)" : "AWIN feed download + import",
        script: "scripts/awin-sync-now.mjs",
        args: [...(check ? ["--check-only"] : []), ...(args.includes("--scrape") && !check ? ["--scrape"] : [])],
    }];
    if (!args.includes("--skip-prices")) {
        steps.push({
            id: "prices",
            name: check ? "Shop prices (dry run)" : "Shop prices",
            script: "scripts/price-sync-now.mjs",
            args: check ? ["--dry-run"] : [],
        });
    }
    steps.push({ id: "tracking", name: "Click and sale tracking", script: "scripts/awin-click-audit.mjs", args: ["--days", "3"] });
    return steps;
}

/** What a step's exit code means. */
export function resultOf(step, code) {
    if (code === 0) return { ok: true, text: step.id === "tracking" ? "finished, see findings above" : "done" };
    if (step.id === "prices" && code === 3) return { ok: true, text: "skipped: the cron is updating prices right now" };
    return { ok: false, text: `needs attention (exit code ${code ?? "none"})` };
}
