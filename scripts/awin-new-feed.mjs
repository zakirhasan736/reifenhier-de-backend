#!/usr/bin/env node
/**
 * After changing AWIN_CSV_URL in .env. The new CSV decides what is listed:
 *   - every shop and product in it is imported,
 *   - a shop that is not in it is removed from all tyres and wheels,
 *   - a tyre or wheel that is not in it any more is deleted.
 *
 *   npm run awin:new-feed -- --check-only   # only check, changes nothing
 *   npm run awin:new-feed                   # check, import, remove what is not in the feed, restart cron, images
 *   npm run awin:new-feed -- --force        # go on although more than half of the tyres would be deleted or a feed is empty
 *   npm run awin:new-feed -- --no-shops     # images only from AWIN data, do not read shop pages (faster)
 *
 * The link and the API key are never printed.
 */
import fs from "fs";
import path from "path";
import { spawn, spawnSync } from "child_process";
import { fileURLToPath } from "url";
import csv from "csv-parser";
import dotenv from "dotenv";
import mongoose from "mongoose";
import Product from "../src/models/product.js";
import ImportMeta from "../src/models/ImportMeta.js";
import Wheel from "../src/models/wheel.js";
import { purgeMissing, purgeWheel, shopFilter } from "../src/api/utils/feedPurge.js";
import { isReifenComRow } from "../src/api/utils/reifenCom.js";
import { isValidSecondCategory, isValidThirdCategory } from "../src/api/utils/validators.js";
import { otherShopTyresEnabled } from "../src/api/utils/otherShopTyres.js";
import { downloadAwinFeed } from "../src/api/utils/awinFeedDownload.js";
import { detectCsvSeparator } from "../src/api/utils/awinCsv.js";
import { getFeedProductKey } from "../src/api/utils/offerPricing.js";
import { collectFeedImages, hasAwinAffiliateLink } from "../src/api/utils/offerUtils.js";
import { isWheelRow } from "../src/api/wheels/parse.js";
import { checkColumns, checkFeedUrl, compareCatalogue, feedSettings } from "../src/api/utils/feedCheck.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
dotenv.config();
const args = process.argv.slice(2);
const KNOWN = ["--check-only", "--force", "--no-shops"];
const unknown = args.filter((a) => !KNOWN.includes(a));
if (unknown.length) { console.error(`Unknown option ${unknown.join(", ")}. Use: ${KNOWN.join(", ")}`); process.exit(2); }
const hide = (t) => String(t).replace(/apikey\/[^/\s]+/gi, "apikey/***");
const stopWith = (msg) => { console.error(`\n❌ ${hide(msg)}\nNothing was changed.`); process.exit(1); };

// ---- 1. link in .env
console.log("1) Link in .env");
const url = process.env.AWIN_CSV_URL;
const names = fs.existsSync(".env") ? feedSettings(fs.readFileSync(".env", "utf8")) : [];
const c = checkFeedUrl(url);
if (c.error) stopWith(`${c.error}${names.length ? `. AWIN feed links found under: ${names.join(", ")}` : ""}`);
if (names.filter((n) => n === "AWIN_CSV_URL").length > 1) console.log("⚠ AWIN_CSV_URL is in .env more than once: the last one counts. Delete the old line.");
const others = [...new Set(names)].filter((n) => n !== "AWIN_CSV_URL");
if (others.length) console.log(`⚠ More AWIN links in .env: ${others.join(", ")}. The import reads only AWIN_CSV_URL${others.includes("AWIN_QUICK_PRICE_URL") ? "; the price update reads AWIN_QUICK_PRICE_URL, change it too if it is the old feed" : ""}.`);
console.log(`   ${c.feeds.length ? `${c.feeds.length} feeds selected` : "no feed selected: all shops you have joined"}, ${c.columns.length || "default"} columns`);

// ---- 2. download + columns
console.log("\n2) Download");
let dl;
try { dl = await downloadAwinFeed(url, { log: (m) => console.log(`   ${hide(m)}`) }); } catch (e) { stopWith(`Download failed: ${e.message}`); }
const shops = new Map();
const keys = new Set(), carTyres = new Set(); // carTyres: reifen.com says it is a car tyre
let columns = [], rows = 0;
await new Promise((resolve, reject) => {
    fs.createReadStream(dl.file).pipe(csv({ separator: detectCsvSeparator(dl.file) }))
        .on("headers", (h) => { columns = h.map((x) => String(x).replace(/^\uFEFF/, "")); })
        .on("data", (r) => {
            rows++;
            const name = String(r.merchant_name || "?").trim();
            const s = shops.get(name) || shops.set(name, { Shop: name, id: String(r.merchant_id || ""), Rows: 0, Wheels: 0, "With image": 0, "Without EAN": 0, "Without AWIN link": 0 }).get(name);
            s.Rows++;
            if (collectFeedImages([r], r).length) s["With image"]++;
            if (!hasAwinAffiliateLink(r)) return void s["Without AWIN link"]++;
            const key = getFeedProductKey(r);
            if (!key) return void s["Without EAN"]++;
            if (isWheelRow(r, { dedicatedFeed: false })) return void s.Wheels++;
            keys.add(key);
            if (isReifenComRow(r) && isValidSecondCategory(r) && isValidThirdCategory(r)) carTyres.add(key);
        })
        .on("end", resolve).on("error", reject);
});
fs.rmSync(dl.file, { force: true });
const col = checkColumns(columns);
if (!rows) stopWith("The feed is empty");
if (col.missing.length) stopWith(`The new feed misses columns the site needs: ${col.missing.join(", ")}. In AWIN: Create-a-Feed > tick these columns (or all), copy the new link into .env`);
console.table([...shops.values()].sort((a, b) => b.Rows - a.Rows).map(({ id: _id, ...row }) => row));
if (col.missingImages.length) console.log(`⚠ Image columns not in this feed: ${col.missingImages.join(", ")}. Tick them in AWIN to get more photos.`);

// ---- 3. compare with the site
console.log("\n3) Compared with the site");
await mongoose.connect(process.env.MONGODB_URI);
const tyres = await Product.find({}, { ean: 1, "offers.vendor": 1, "offers.vendor_id": 1 }).lean();
const wheels = await Wheel.find({}, { "offers.vendor": 1, "offers.vendor_id": 1, "offers.price": 1 }).lean();
await mongoose.disconnect();
const feedShops = [...shops.values()].filter((s) => s.Rows > s["Without AWIN link"]).map((s) => ({ id: s.id, name: s.Shop }));
const listable = otherShopTyresEnabled() ? keys : carTyres;
const cmp = compareCatalogue(tyres, listable, feedShops, { emptyFeeds: (dl.feeds || []).filter((f) => !f.rows).map((f) => f.name) });
const inFeed = shopFilter(feedShops);
const live = tyres.flatMap((t) => t.offers || []);
const isLive = shopFilter([...new Map(live.map((o) => [o.vendor, { id: o.vendor_id, name: o.vendor }])).values()]);
const fresh = feedShops.filter((s) => !isLive({ vendor: s.name, vendor_id: s.id }));
// wheels can also come from extra wheel feeds (AWIN_WHEEL_FEED_IDS): then this CSV does not decide about them
const extraWheelFeeds = /\d/.test(process.env.AWIN_WHEEL_FEED_IDS || "");
const wheelsGone = extraWheelFeeds ? 0 : wheels.filter((w) => purgeWheel(w, inFeed) === "delete").length;
console.log(`   Tyres on the site: ${tyres.length}, will be deleted: ${cmp.gone} (${cmp.lossPct.toFixed(1)} %)`);
console.log(`   Wheels on the site: ${wheels.length}, will be deleted because their shop is missing: ${wheelsGone}${extraWheelFeeds ? " (wheels have their own feeds)" : ""}`);
if (fresh.length) console.log(`   New shops: ${fresh.map((s) => s.name).join(", ")}`);
if (cmp.lost.length) {
    console.log("   Shops that are not in the new feed and will be removed from the site:");
    console.table(cmp.lost.map((l) => ({ Shop: l.shop, "Tyre offers": l.offers })));
} else console.log("   Every shop on the site is in the new feed.");
if (cmp.blocked) stopWith(cmp.blocked);
for (const s of cmp.stop) console.log(`⚠ ${s}`);
if (args.includes("--check-only")) {
    console.log(cmp.stop.length ? "\n⚠ Check only, nothing was changed. Look at the ⚠ above first." : "\n✅ Check finished, nothing was changed. Start with: npm run awin:new-feed");
    process.exit(cmp.stop.length ? 1 : 0);
}
if (cmp.stop.length && !args.includes("--force")) stopWith("Stopped to protect the site, see ⚠ above. If this is right: npm run awin:new-feed -- --force");

// ---- 4. import, cron, images
const run = (cmd, a, env = {}) => new Promise((res) => spawn(cmd, a, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } }).on("error", () => res(-1)).on("close", res));
console.log("\n4) Import: tyres, prices and wheels");
const startedAt = Date.now();
const code = await run(process.execPath, ["scripts/awin-sync-now.mjs", "--import-anyway"], { AWIN_MAX_DELETE_RATIO: "1" }); // checked above
await mongoose.connect(process.env.MONGODB_URI);
// exit code 1 can also mean "some prices differ": the lock and the time tell if the import itself worked
const meta = await ImportMeta.findOne({ source: "AWIN" }).lean();
if (!(meta?.lastSuccess && new Date(meta.lastSuccess).getTime() >= startedAt)) {
    await mongoose.disconnect();
    console.error("\n❌ The import did not finish, so nothing was removed. Read the message above, then run this again.");
    process.exit(1);
}
const gone = await purgeMissing({ Product, Wheel, feed: { shops: feedShops, keys: listable }, wheels: !extraWheelFeeds });
await mongoose.disconnect();
console.log(`\n   Removed what is not in the feed. Tyres: ${gone.tyres.deleted} more deleted, ${gone.tyres.updated} without the old shops. Wheels: ${gone.wheels ? `${gone.wheels.deleted} deleted, ${gone.wheels.updated} without the old shops` : "not touched"}.`);
const hasPm2 = spawnSync("pm2", ["-v"], { stdio: "ignore" }).status === 0;
if (hasPm2) {
    console.log("\n5) Restart, so the automatic import uses the new link too");
    await run("bash", ["scripts/vps-update.sh", "restart-cron"]);
    await run("pm2", ["restart", "reifexa-api", "--update-env"]);
} else console.log("\n5) pm2 not found: restart the API and the cron yourself, they still use the old link");
console.log("\n6) Images for every tyre");
const img = await run(process.execPath, ["scripts/images-fill.mjs", ...(args.includes("--no-shops") ? ["--no-shops"] : [])]);
console.log(code === 0 && img === 0 ? "\n✅ Done: new feed imported, images filled." : `\n⚠ Finished with notes: import exit ${code}, images exit ${img}. See above.`);
process.exit(code === 0 && img === 0 ? 0 : 1);
