/**
 * Homepage slider "Günstigste Winterreifen": the cheapest tyre of every common
 * size for one season, cheapest first, each with its three cheapest shops.
 * One tyre per size, because the plain cheapest list is only 13-inch tyres of
 * one brand. Without a season it follows the season chosen in /ops.
 *
 * GET /api/products/cheapest-tyres?kategorie=Winterreifen&limit=12
 */
import Product from "../../models/product.js";
import FeaturedSettings from "../../models/FeaturedSettings.js";
import { pickCardOffers } from "../utils/cardOffers.js";
import { POPULAR_SIZES, SEASONS } from "../utils/priceDrops.js";

const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();
const FIELDS = "slug brand_logo product_image awin_image_url merchant_thumb_url merchant_image_url merchant_product_third_category brand_name product_name dimensions average_rating fuel_class wet_grip noise_class tyre_label_info width height diameter lastIndex speedIndex ean price_trend offers";

/** Shops that can deliver, cheapest first. */
export function liveOffers(offers = []) {
    return offers.filter((o) => Number(o.price) > 0 && o.in_stock !== false).sort((a, b) => Number(a.price) - Number(b.price));
}

/** The cheapest tyre of each size (old stock with DOT in the name is left out). */
export function cheapestPerSize(rows) {
    const bySize = new Map();
    for (const p of rows) {
        if (!p.slug || /\bDOT\b/i.test(p.product_name || "")) continue;
        const price = Number(liveOffers(p.offers)[0]?.price);
        if (!(price > 0)) continue;
        const key = `${p.width}/${p.height}/${p.diameter}`;
        if (!bySize.has(key) || price < bySize.get(key).price) bySize.set(key, { id: p._id, price });
    }
    return [...bySize.values()].sort((a, b) => a.price - b.price);
}

export async function cheapestRows(category) {
    const rows = await Product.find({ cheapest_offer: { $gt: 0 }, merchant_product_third_category: category, $or: POPULAR_SIZES })
        .select("slug product_name width height diameter offers.price offers.in_stock")
        .lean();
    const best = cheapestPerSize(rows);
    const full = await Product.find({ _id: { $in: best.map((b) => b.id) } }).select(FIELDS).lean();
    const byId = new Map(full.map((p) => [String(p._id), p]));
    return best.map((b) => byId.get(String(b.id))).filter(Boolean).map((p) => {
        const offers = liveOffers(p.offers);
        return {
            ...p,
            cheapest_offer: Number(offers[0]?.price) || 0,
            expensive_offer: Number(offers[offers.length - 1]?.price) || 0,
            search_price: Number(offers[0]?.price) || 0,
            in_stock: "true",
            total_offers: (p.offers || []).filter((o) => Number(o.price) > 0).length,
            offers: pickCardOffers(offers, { seed: p._id }),
        };
    }).filter((p) => p.offers.length);
}

export async function getCheapestTyres(req, res) {
    try {
        let category = String(req.query.kategorie || "");
        if (!SEASONS.includes(category)) {
            const settings = await FeaturedSettings.findOne().lean();
            category = SEASONS.includes(settings?.category) ? settings.category : "Winterreifen";
        }
        let hit = cache.get(category);
        if (!hit || Date.now() - hit.at > CACHE_MS) {
            hit = { at: Date.now(), rows: cheapestRows(category) };
            cache.set(category, hit);
            hit.rows.catch(() => cache.delete(category));
        }
        const limit = Math.min(15, Math.max(1, Math.trunc(Number(req.query.limit)) || 12));
        const products = (await hit.rows).slice(0, limit);
        res.set("Cache-Control", "public, max-age=300");
        return res.json({ category, products });
    } catch (err) {
        console.error("getCheapestTyres failed:", err);
        return res.status(500).json({ message: "Failed to load cheapest tyres" });
    }
}
