#!/usr/bin/env node
/**
 * A photo for every tyre. Steps, each only for tyres that still have none:
 *   1. find "No image available" pictures that were saved as tyre photos and drop them
 *   2. AWIN image data of all shops: feature, poster, gallery images, thumbnails
 *   3. the shops' product pages (skipped with --no-shops; slow, one request per 1.5 s and shop)
 *   4. photo of exactly the same tyre model in another size (marked image_borrowed; replaced
 *      by the tyre's own photo as soon as a shop sends one)
 *
 *   npm run images:fill -- --check-only   # report, changes nothing
 *   npm run images:fill                   # all steps
 *   npm run images:fill -- --no-shops     # what the cron runs after every import
 *
 * Safe to stop and repeat. Tyres without any photo are listed in tmp/tyres-without-image.csv.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import Product from "../src/models/product.js";
import { imageRoots } from "../src/api/utils/imageRoots.js";
import { donorFinder, findPlaceholders, sourceUrls } from "../src/api/utils/imageFill.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
dotenv.config();
const args = process.argv.slice(2);
const unknown = args.filter((a) => !["--check-only", "--no-shops"].includes(a));
if (unknown.length) { console.error(`Unknown option ${unknown.join(", ")}. Use --check-only or --no-shops.`); process.exit(2); }
const CHECK = args.includes("--check-only");
const NO_SHOPS = args.includes("--no-shops");
const TMP = path.join(root, "tmp");
const HASHES = path.join(TMP, "placeholder-images.json");
fs.mkdirSync(TMP, { recursive: true });

const roots = imageRoots({ create: true }); // the same folders the image job writes to
if (!roots.length) {
    console.error("No image folder found (../frontend/public/images). Set LOCAL_IMAGE_DIR in .env.");
    process.exit(1);
}
const filesOf = (rel) => roots.map((r) => path.join(r, String(rel).replace(/^\/images\//, "")));
const isLocal = (v) => String(v || "").startsWith("/images/product-image/");
function hashOf(rel) {
    for (const f of filesOf(rel)) {
        try {
            const buf = fs.readFileSync(f);
            if (buf.length) return crypto.createHash("sha1").update(buf).digest("hex");
        } catch { /* next folder */ }
    }
    return "";
}
const known = () => { try { return new Set(JSON.parse(fs.readFileSync(HASHES, "utf8"))); } catch { return new Set(); } };

async function load() {
    const rows = await Product.find({}, {
        ean: 1, product_name: 1, brand_name: 1, merchant_product_third_category: 1, diameter: 1, product_image: 1, image_borrowed: 1,
        awin_image_url: 1, large_image: 1, merchant_image_url: 1, merchant_thumb_url: 1, aw_thumb_url: 1, gallery_images: 1,
        alternate_image: 1, alternate_image_two: 1, alternate_image_three: 1, alternate_image_four: 1, "offers.vendor": 1,
    }).lean();
    for (const p of rows) p.hash = isLocal(p.product_image) ? hashOf(p.product_image) : "";
    const bad = known();
    for (const h of findPlaceholders(rows.filter((p) => !p.image_borrowed).map((p) => ({ hash: p.hash, brand: p.brand_name })))) bad.add(h);
    for (const p of rows) {
        p.state = p.hash && bad.has(p.hash) ? "placeholder" : p.hash ? (p.image_borrowed ? "same model" : "own photo") : sourceUrls(p).length ? "link only" : "nothing";
    }
    return { rows, bad };
}
const LABEL = {
    "own photo": "Own photo saved on our server", "same model": "Photo of the same model, other size",
    placeholder: "\"No image\" picture saved as photo", "link only": "Only an AWIN/shop link, not saved yet", nothing: "No image data at all",
};
function report(title, rows) {
    console.log(`\n${title}`);
    console.table(Object.entries(LABEL).map(([k, label]) => {
        const n = rows.filter((p) => p.state === k).length;
        return { State: label, Tyres: n, Share: `${rows.length ? ((n / rows.length) * 100).toFixed(1) : 0} %` };
    }));
}
const run = (script, extra = []) => new Promise((res) => {
    spawn(process.execPath, [script, ...extra], { cwd: root, stdio: "inherit" }).on("error", () => res(1)).on("close", res);
});

/** Drop saved "no image" pictures so the next step looks for a real photo. */
async function dropPlaceholders({ rows, bad }) {
    const hit = rows.filter((p) => p.state === "placeholder");
    fs.writeFileSync(HASHES, JSON.stringify([...bad]));
    for (const p of hit) {
        await Product.updateOne({ _id: p._id }, { $set: { product_image: "" }, $unset: { image_borrowed: "" } });
        for (const f of filesOf(p.product_image)) fs.rmSync(f, { force: true }); // else the job would reuse the file
    }
    return hit.length;
}

await mongoose.connect(process.env.MONGODB_URI);
let data = await load();
if (!data.rows.length) { console.error("The database has no tyres. Check MONGODB_URI."); process.exit(1); }
report(`${data.rows.length} tyres, images now:`, data.rows);

if (CHECK) {
    const find = donorFinder(data.rows.filter((p) => p.state === "own photo"));
    const open = data.rows.filter((p) => !["own photo", "same model"].includes(p.state));
    console.log(`${open.length} tyres need a photo: ${open.filter((p) => sourceUrls(p).length).length} have image links to try, ${open.filter((p) => !sourceUrls(p).length && find(p)).length} can use the photo of the same model.`);
    console.log("Nothing was changed. Start with: npm run images:fill");
    await mongoose.disconnect();
    process.exit(0);
}

console.log(`\n1) "No image" pictures removed: ${await dropPlaceholders(data)}`);
console.log("\n2) AWIN image data of all shops");
await run("src/api/utils/uploadProductImages.js");
data = await load();
if (data.rows.some((p) => p.state === "placeholder")) { // this run saved new ones: skip them and try the next link
    console.log(`   ${await dropPlaceholders(data)} more "no image" pictures found, trying the next links`);
    await run("src/api/utils/uploadProductImages.js");
}
if (!NO_SHOPS) {
    console.log("\n3) Shops' product pages");
    await run("scripts/scrape-product-images.mjs");
}
data = await load();
if (data.rows.some((p) => p.state === "placeholder")) await dropPlaceholders(data);
data = await load();

const find = donorFinder(data.rows.filter((p) => p.state === "own photo"));
let borrowed = 0;
for (const p of data.rows.filter((x) => ["link only", "nothing"].includes(x.state))) {
    const donor = find(p);
    if (!donor) continue;
    await Product.updateOne({ _id: p._id }, { $set: { product_image: donor.product_image, image_borrowed: true } });
    borrowed++;
}
console.log(`\n4) Photo of the same model in another size: ${borrowed}`);

data = await load();
report("Result:", data.rows);
const left = data.rows.filter((p) => !["own photo", "same model"].includes(p.state));
const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const csv = path.join(TMP, "tyres-without-image.csv");
fs.writeFileSync(csv, "\uFEFF" + ["ean;brand;name;shops;links tried", ...left.map((p) => [p.ean, p.brand_name, p.product_name, (p.offers || []).map((o) => o.vendor).join(", "), sourceUrls(p).length].map(esc).join(";"))].join("\n"));
console.log(left.length ? `${left.length} tyres still have no photo. List: ${csv}` : "Every tyre has a photo.");
await mongoose.disconnect();
