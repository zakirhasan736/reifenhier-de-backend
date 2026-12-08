/**
 * After every AWIN import: fill ratings, gallery images and EU label for
 * reifen.com products that are missing them, by reading the reifen.com page.
 *
 * Polite by design (reifen.com answers 429 when hit too fast):
 *  - at most SCRAPE_MAX_PER_RUN products per run (default 250), the rest
 *    continue on the next import cycle,
 *  - one request every SCRAPE_DELAY_MS (default 2500 ms) plus jitter,
 *  - on 429/403/503: wait Retry-After (or 30 s, 60 s …), and stop the run
 *    after 3 refusals in a row, leaving reifen.com alone until next cycle,
 *  - a product that was read successfully is not read again for
 *    SCRAPE_RECHECK_DAYS (default 14), even if it truly has 0 reviews.
 *
 *   node src/api/utils/scrapeMissingReifenData.js            # normal run
 *   SCRAPE_MAX_PER_RUN=50 node src/api/utils/scrapeMissingReifenData.js
 */
import mongoose from "mongoose";
import dotenv from "dotenv";
import Product from "../../models/product.js";
import { getReifenRating, ScrapeBlockedError } from "./reviewScraper.js";
import { REIFEN_COM_VENDOR_REGEX } from "./reifenCom.js";

dotenv.config();
await mongoose.connect(process.env.MONGODB_URI);

const LiveProduct = mongoose.model("Product", Product.schema, "products");

const MAX_PER_RUN = Math.max(1, Number(process.env.SCRAPE_MAX_PER_RUN) || 250);
const DELAY_MS = Math.max(500, Number(process.env.SCRAPE_DELAY_MS) || 2500);
const RECHECK_DAYS = Math.max(1, Number(process.env.SCRAPE_RECHECK_DAYS) || 14);
const MAX_BLOCKS_IN_A_ROW = 3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = () => Math.round(Math.random() * DELAY_MS * 0.4);

function productUrl(product) {
    return product.merchant_deep_link.startsWith("http")
        ? product.merchant_deep_link
        : "https://www.reifen.com" + product.merchant_deep_link;
}

/** true = data saved, false = page read but nothing usable. Throws ScrapeBlockedError. */
async function scrapeOne(product) {
    const { rating, reviewCount, gallery_images, tyre_label_info } =
        await getReifenRating(productUrl(product), product.ean, { throwOnBlock: true });

    const updateFields = { last_scraped_at: new Date() };
    if (rating > 0) updateFields.average_rating = rating;
    if (reviewCount > 0) updateFields.review_count = reviewCount;
    if (gallery_images?.length > 0) updateFields.gallery_images = gallery_images;
    if (tyre_label_info) updateFields.tyre_label_info = tyre_label_info;

    // Always stamp last_scraped_at: a tyre with 0 reviews must not be re-read every 3 hours.
    await LiveProduct.updateOne({ _id: product._id }, { $set: updateFields });
    return Object.keys(updateFields).length > 1;
}

(async function scrapeMissingReifenData() {
    console.log("🆕 Checking for new/incomplete Reifen.com products after AWIN sync...");

    const recheckBefore = new Date(Date.now() - RECHECK_DAYS * 864e5);
    const filter = {
        vendor: REIFEN_COM_VENDOR_REGEX,
        merchant_deep_link: { $exists: true, $ne: null },
        $and: [
            {
                $or: [
                    { average_rating: { $exists: false } },
                    { review_count: { $exists: false } },
                    { gallery_images: { $exists: false } },
                    { tyre_label_info: { $exists: false } },
                    { average_rating: 0 },
                    { review_count: 0 },
                    { gallery_images: { $size: 0 } },
                ],
            },
            {
                $or: [
                    { last_scraped_at: { $exists: false } },
                    { last_scraped_at: null },
                    { last_scraped_at: { $lt: recheckBefore } },
                ],
            },
        ],
    };

    const waiting = await LiveProduct.countDocuments(filter);
    if (waiting === 0) {
        console.log("✅ No new products found missing data.");
        process.exit(0);
    }

    // Never-scraped first, then the oldest attempts.
    const products = await LiveProduct.find(filter, { _id: 1, ean: 1, merchant_deep_link: 1 })
        .sort({ last_scraped_at: 1, _id: -1 })
        .limit(MAX_PER_RUN)
        .lean();
    const total = products.length;

    console.log(
        `📦 ${waiting} incomplete Reifen.com product(s). This run: ${total} ` +
        `(1 request every ~${(DELAY_MS / 1000).toFixed(1)} s, rest continues next cycle).`
    );

    let updated = 0;
    let empty = 0;
    let blocksInRow = 0;
    let stoppedEarly = false;

    for (let i = 0; i < total; i++) {
        const p = products[i];
        const progress = Math.round(((i + 1) / total) * 100);
        process.stdout.write(`🔄 (${i + 1}/${total}) [${progress}%] ${p.ean}...\r`);

        try {
            if (await scrapeOne(p)) updated++;
            else empty++;
            blocksInRow = 0;
        } catch (err) {
            if (!(err instanceof ScrapeBlockedError)) {
                console.warn(`\n⚠️  [${p.ean}] ${err.message}`);
                continue;
            }
            blocksInRow++;
            if (blocksInRow >= MAX_BLOCKS_IN_A_ROW) {
                console.warn(
                    `\n⛔ reifen.com refused ${blocksInRow} requests in a row (HTTP ${err.status}). ` +
                    "Stopping now; the rest continues on the next import cycle."
                );
                stoppedEarly = true;
                break;
            }
            const wait = Math.min(Math.max(err.retryAfterMs || 0, 30000 * blocksInRow), 180000);
            console.warn(`\n⏳ reifen.com answered ${err.status}. Waiting ${Math.round(wait / 1000)} s...`);
            await sleep(wait);
            i--; // try the same product again after the pause
            continue;
        }
        await sleep(DELAY_MS + jitter());
    }

    const left = Math.max(0, waiting - updated - empty);
    console.log(
        `\n✅ Done${stoppedEarly ? " (stopped early: rate limit)" : ""}. ` +
        `${updated} updated, ${empty} without data on reifen.com, ~${left} left for next cycles.`
    );
    process.exit(0);
})();
