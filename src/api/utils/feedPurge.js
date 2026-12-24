/**
 * The AWIN CSV decides what is listed. After a new feed: shops that are not in it lose all
 * their offers (tyres and wheels), and a tyre or wheel without any offer left is deleted.
 */
import { computeOfferStats } from "./offerPricing.js";

const low = (v) => String(v ?? "").trim().toLowerCase();
export const feedKey = (v) => String(v || "").replace(/\D/g, "").replace(/^0+/, "");

/** A shop is in the feed when its AWIN id or its name is there (names can be written differently). */
export function shopFilter(shops = []) {
    const ids = new Set(shops.map((s) => low(s.id)).filter(Boolean));
    const names = new Set(shops.map((s) => low(s.name)).filter(Boolean));
    return (offer) => ids.has(low(offer?.vendor_id)) || names.has(low(offer?.vendor));
}

/** @returns null = nothing to change, "delete", or the fields to save */
export function purgeTyre(product, inFeed, keys) {
    if (keys && !keys.has(feedKey(product.ean))) return "delete";
    const offers = product.offers || [];
    const kept = offers.filter(inFeed);
    if (!kept.some((o) => Number(o.price) > 0)) return "delete";
    return kept.length === offers.length ? null : computeOfferStats(kept);
}

export function purgeWheel(wheel, inFeed) {
    const offers = wheel.offers || [];
    const kept = offers.filter(inFeed);
    const priced = kept.filter((o) => Number(o.price) > 0);
    if (!priced.length) return "delete";
    if (kept.length === offers.length) return null;
    const live = priced.filter((o) => o.in_stock !== false);
    const prices = (live.length ? live : priced).map((o) => Number(o.price));
    return { offers: kept, minPrice: Math.min(...prices), maxPrice: Math.max(...priced.map((o) => Number(o.price))), offerCount: priced.length, inStock: live.length > 0 };
}

async function purge(Model, decide) {
    const count = { deleted: 0, updated: 0 };
    let ops = [];
    const flush = async () => { if (ops.length) await Model.bulkWrite(ops, { ordered: false }); ops = []; };
    for await (const doc of Model.find({}, { ean: 1, offers: 1 }).lean().cursor({ batchSize: 500 })) {
        const r = decide(doc);
        if (!r) continue;
        if (r === "delete") { count.deleted++; ops.push({ deleteOne: { filter: { _id: doc._id } } }); }
        else { count.updated++; ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set: r } } }); }
        if (ops.length >= 500) await flush();
    }
    await flush();
    return count;
}

/** @param feed { shops: [{id, name}], keys: Set } wheels: false when wheels also come from other feeds */
export async function purgeMissing({ Product, Wheel, feed, wheels = true }) {
    const inFeed = shopFilter(feed.shops);
    return {
        tyres: await purge(Product, (p) => purgeTyre(p, inFeed, feed.keys)),
        wheels: wheels ? await purge(Wheel, (w) => purgeWheel(w, inFeed)) : null,
    };
}
