/**
 * "Jetzt günstiger als vor 30 Tagen": tyres whose best price really fell.
 *
 * Only honest drops count (these prices are shown as a comparison, so § 11 PAngV
 * thinking applies): the price 30 days ago must be on record, and today's price
 * must be the lowest of the whole 30 days. Very large "drops" are treated as
 * data errors and old-stock tyres (DOT in the name) are left out.
 */
import Product from "../../models/product.js";
import { berlinDay } from "./priceHistory.js";

export const DROP_DAYS = 30;
const MIN_DROP = 0.05;
const MAX_DROP = 0.4;
const MIN_SHOPS = 2;
const CACHE_MS = 30 * 60 * 1000;

export const SEASONS = ["Winterreifen", "Sommerreifen", "Ganzjahresreifen"];
/** The sizes most cars in Germany use, so the three cards fit many visitors. */
export const POPULAR_SIZES = [
    "205/55 R16", "195/65 R15", "225/45 R17", "185/65 R15", "195/55 R16", "205/60 R16", "225/50 R17",
    "215/55 R17", "225/40 R18", "175/65 R14", "185/60 R15", "215/60 R16", "215/65 R16", "225/45 R18", "235/55 R18",
].map((s) => { const [, w, h, d] = /(\d+)\/(\d+) R(\d+)/.exec(s); return { width: w, height: h, diameter: d }; });

/** Winter tyres October to February, summer tyres March to September. */
export function currentSeason(day = berlinDay()) {
    const m = Number(day.slice(5, 7));
    return m >= 10 || m <= 2 ? "Winterreifen" : "Sommerreifen";
}

function daysBefore(day, n) {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
}

/** → { product, before, now, percent, vendor, shipping } or null when it is no honest drop */
export function dropOf(p, day = berlinDay()) {
    if (!p?.slug || /\bDOT\b/i.test(p.product_name || "")) return null;
    const offers = (p.offers || []).filter((o) => Number(o.price) > 0 && o.in_stock !== false);
    if (offers.length < MIN_SHOPS) return null;
    const best = offers.reduce((a, b) => (Number(b.price) < Number(a.price) ? b : a));
    const now = Number(best.price);
    const points = (p.price_trend?.points || []).filter((x) => Array.isArray(x) && Number(x[1]) > 0);
    const from = daysBefore(day, DROP_DAYS);
    // a point is written only when the price changes: the last one up to that day was valid then
    const before = Number(points.filter((x) => x[0] <= from).pop()?.[1]);
    if (!(before > 0)) return null;
    const lowest = Math.min(before, ...points.filter((x) => x[0] > from).map((x) => Number(x[1])));
    if (now > lowest + 0.005) return null;
    const share = (before - now) / before;
    if (share < MIN_DROP || share > MAX_DROP) return null;
    return { product: p, before: +before.toFixed(2), now: +now.toFixed(2), share, percent: Math.floor(share * 100), vendor: best.vendor, shipping: best.delivery_cost };
}

/** Biggest drops first, but different shops, brands and sizes before repeating one. */
export function pickDrops(drops, limit = 3) {
    const rest = [...drops].sort((a, b) => b.share - a.share);
    const picked = [];
    const size = (d) => `${d.product.width}/${d.product.height}/${d.product.diameter}`;
    const rules = [
        (d) => !picked.some((x) => x.vendor === d.vendor || x.product.brand_name === d.product.brand_name || size(x) === size(d)),
        (d) => !picked.some((x) => x.product.brand_name === d.product.brand_name || size(x) === size(d)),
        (d) => !picked.some((x) => size(x) === size(d)),
        () => true,
    ];
    for (const ok of rules) {
        for (let i = 0; i < rest.length && picked.length < limit; i++) if (ok(rest[i])) picked.push(...rest.splice(i--, 1));
    }
    return picked.sort((a, b) => b.share - a.share);
}

const FIELDS = "slug product_name brand_name width height diameter lastIndex speedIndex merchant_product_third_category product_image awin_image_url merchant_thumb_url merchant_image_url price_trend offers.vendor offers.price offers.in_stock offers.delivery_cost";
const cache = new Map();

async function load(category) {
    const rows = await Product.find({ cheapest_offer: { $gt: 0 }, merchant_product_third_category: category, "offers.1": { $exists: true }, $or: POPULAR_SIZES })
        .select(FIELDS)
        .lean();
    const day = berlinDay();
    return pickDrops(rows.map((p) => dropOf(p, day)).filter(Boolean), 12).map(({ product: p, share: _share, ...d }) => ({
        ...d,
        slug: p.slug,
        product_name: p.product_name,
        brand_name: p.brand_name,
        size: `${p.width}/${p.height} R${p.diameter}`,
        category,
        product_image: p.product_image,
        awin_image_url: p.awin_image_url,
        merchant_thumb_url: p.merchant_thumb_url,
        merchant_image_url: p.merchant_image_url,
    }));
}

/** One database read per season and half hour, also when many visitors ask at once. */
export async function priceDrops({ category, limit = 3 } = {}) {
    const cat = SEASONS.includes(category) ? category : currentSeason();
    let hit = cache.get(cat);
    if (!hit || Date.now() - hit.at > CACHE_MS) {
        hit = { at: Date.now(), rows: load(cat) };
        cache.set(cat, hit);
        hit.rows.catch(() => cache.delete(cat));
    }
    const n = Math.min(12, Math.max(1, Math.trunc(Number(limit)) || 3));
    const rows = await hit.rows;
    return { category: cat, days: DROP_DAYS, checked_at: new Date(hit.at).toISOString(), drops: pickSubset(rows, n) };
}
/** The cached list is sorted by drop; choose the varied set again for smaller limits. */
function pickSubset(rows, n) {
    const wrapped = rows.map((r) => { const [width, rest] = r.size.split("/"); const [height, diameter] = rest.split(" R"); return { row: r, vendor: r.vendor, share: (r.before - r.now) / r.before, product: { width, height, diameter, brand_name: r.brand_name } }; });
    return pickDrops(wrapped, n).map((w) => w.row);
}

/** GET /api/products/price-drops?kategorie=Winterreifen&limit=3 */
export async function getPriceDrops(req, res) {
    try {
        const data = await priceDrops({ category: String(req.query.kategorie || ""), limit: req.query.limit });
        res.set("Cache-Control", "public, max-age=600");
        return res.json(data);
    } catch (err) {
        console.error("getPriceDrops failed:", err);
        return res.status(500).json({ message: "Failed to load price drops" });
    }
}
