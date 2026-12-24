/**
 * Calculates the tyre price index (method: src/api/product/priceIndex.js) and stores it.
 * Runs after every import, last step. By hand: npm run price:index
 */
import dotenv from "dotenv";
import mongoose from "mongoose";
import Product from "../../models/product.js";
import PriceHistory from "../../models/PriceHistory.js";
import PriceIndex from "../../models/PriceIndex.js";
import { createIndex } from "../product/priceIndex.js";
import { BEST_KEY, berlinDay } from "./priceHistory.js";
import { SEASONS } from "./priceDrops.js";

dotenv.config();
await mongoose.connect(process.env.MONGODB_URI);
try {
    const products = new Map();
    for await (const p of Product.find({ merchant_product_third_category: { $in: SEASONS } }, { ean: 1, product_name: 1, merchant_product_third_category: 1, width: 1, height: 1, diameter: 1 }).lean().cursor())
        products.set(String(p.ean), p);
    const before = await PriceIndex.findById("de").lean();
    const index = createIndex({ today: berlinDay(), frozen: before?.data?.weeks || [] });

    let ean = null, points = [];
    const flush = () => { const p = products.get(ean); if (p) index.add(p, points); };
    // sorted by the unique index { ean, vendor_key, day }: one tyre after the other
    for await (const r of PriceHistory.find({ vendor_key: BEST_KEY }, { _id: 0, ean: 1, day: 1, price: 1 }).sort({ ean: 1, vendor_key: 1, day: 1 }).allowDiskUse(true).lean().cursor({ batchSize: 5000 })) {
        if (r.ean !== ean) { flush(); ean = r.ean; points = []; }
        points.push([r.day, r.price]);
    }
    flush();

    const data = index.result();
    if (!data.tyres) {
        console.error("[price-index] No price history found, nothing saved.");
        process.exitCode = 1;
    } else {
        await PriceIndex.updateOne({ _id: "de" }, { $set: { data, updated_at: new Date() } }, { upsert: true });
        console.log(`[price-index] ${data.tyres} tyres, ${data.weeks.length} weeks, ${data.sizes.length} size rows`);
        console.table(data.weeks.map((w) => ({ week: w.day, final: w.final, ...w.values })));
    }
} finally {
    await mongoose.disconnect();
}
