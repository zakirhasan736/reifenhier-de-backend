/**
 * What goes into the newsletter. Only facts from our own data:
 *  - fallen prices: the same honest 30-day drops as on the website (priceDrops.js)
 *  - "Bestseller": only with enough real sales in AWIN, otherwise the most clicked tyres,
 *    named exactly that (different visitors, bots left out)
 *  - cheapest tyre per common size, and the reader's own size
 *  - monthly: the tyre price index
 * The commission is never used for the choice or the order.
 */
import Product from "../../models/product.js";
import Wheel from "../../models/wheel.js";
import Click from "../../models/click.js";
import Blog from "../../models/Blog.js";
import AwinTransaction from "../../models/awinTransaction.js";
import PriceIndex from "../../models/PriceIndex.js";
import { priceDrops, currentSeason, POPULAR_SIZES } from "../utils/priceDrops.js";
import { cheapestRows, liveOffers } from "../product/cheapestTyres.js";
import { pickCardOffers } from "../utils/cardOffers.js";
import { bestSet } from "../utils/setPrice.js";

export const MIN_VISITORS = 3; // a tyre two people clicked is not "popular"
export const MIN_SALES = 3; // per tyre, and MIN_ITEMS tyres, before we say "Bestseller"
export const MIN_ITEMS = 3;
const FIELDS = "slug product_name brand_name width height diameter merchant_product_third_category product_image offers";
const since = (days) => new Date(Date.now() - days * 86400000);

export const SIZES = POPULAR_SIZES.map((s) => `${s.width}/${s.height} R${s.diameter}`);
export const cleanSize = (value) => {
    const m = /^\s*(\d{3})\s*\/\s*(\d{2})\s*Z?R\s*(\d{2})\s*$/i.exec(String(value || ""));
    return m ? `${m[1]}/${m[2]} R${m[3]}` : null;
};

/** "205/55 R16 94V TW401 XL" + Triangle → "Triangle TW401" (same as on the website) */
export function modelName(name, brand) {
    const text = String(name || "")
        .replace(/\d{3}\s*\/\s*\d{2}\s*Z?R\s*\d{2}C?/gi, " ")
        .replace(/\(?\b\d{2,3}(?:[A-Z])?(?:\/\d{2,3})?[A-Z]\b\)?/g, " ")
        .replace(/\b(?:XL|FSL|FR|MFS|3PMSF|M\+S|RFT|BSW|EVR|EUDR)\b/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const b = String(brand || "").trim();
    return b && !text.toLowerCase().startsWith(b.toLowerCase()) ? `${b} ${text}` : text;
}

/** Shop names as on the website: "Reifentiefpreis DE" → "Reifentiefpreis" */
export const shopName = (v) => /^reifen DE$/i.test(v || "") ? "reifen.de" : String(v || "").replace(/ DE$/, "");
/** Van tyres (215/65 R16C) do not belong on every car: the C must be visible. */
const isVan = (p) => /R\s*\d{2}\s*C\b/i.test(p.product_name || "");
const setOf = (offers) => { const s = bestSet(offers, 4); return s && { ...s, vendor: shopName(s.vendor) }; };
const short = (list) => list.map((o) => ({ vendor: shopName(o.vendor), price: Number(o.price) }));

/** Product → what an email card needs; null when no shop can deliver it. */
export function toCard(p, extra = {}) {
    const offers = liveOffers(p?.offers);
    if (!p?.slug || !offers.length || /\bDOT\b/i.test(p.product_name || "")) return null;
    const others = pickCardOffers(offers, { seed: p._id }).slice(1, 4);
    return {
        path: `/produkte/${p.slug}`,
        name: modelName(p.product_name, p.brand_name),
        brand: p.brand_name,
        size: `${p.width}/${p.height} R${p.diameter}${isVan(p) ? "C" : ""}`,
        category: p.merchant_product_third_category,
        image: p.product_image,
        price: Number(offers[0].price),
        vendor: shopName(offers[0].vendor),
        set: setOf(offers),
        others: short(others),
        ...extra,
    };
}

async function dropCards(category, limit) {
    const { drops } = await priceDrops({ category, limit });
    const rows = await Product.find({ slug: { $in: drops.map((d) => d.slug) } }).select(FIELDS).lean();
    const bySlug = new Map(rows.map((p) => [p.slug, p]));
    return drops.map((d) => {
        const card = toCard(bySlug.get(d.slug), { before: d.before, percent: d.percent });
        // the price moved since the drop was calculated: rather no card than a wrong one
        return card && Math.abs(card.price - d.now) < 0.01 ? card : null;
    }).filter(Boolean);
}

/** Different visitors per product, most first. */
async function clicked({ days, type }) {
    const rows = await Click.aggregate([
        { $match: { clicked_at: { $gte: since(days) }, suspect: { $ne: true }, product_type: type, product_id: { $ne: null }, uuid: { $nin: [null, ""] } } },
        { $group: { _id: { p: "$product_id", u: "$uuid" } } },
        { $group: { _id: "$_id.p", n: { $sum: 1 } } },
        { $sort: { n: -1, _id: 1 } },
        { $limit: 150 },
    ]);
    return rows.filter((r) => r.n >= MIN_VISITORS);
}

async function sold(days) {
    const rows = await AwinTransaction.aggregate([
        { $match: { transactionDate: { $gte: since(days) }, status: { $nin: ["declined", "deleted"] }, productId: { $nin: [null, ""] } } },
        { $group: { _id: "$productId", n: { $sum: 1 } } },
        { $sort: { n: -1, _id: 1 } },
        { $limit: 150 },
    ]);
    return rows.filter((r) => r.n >= MIN_SALES && /^[0-9a-f]{24}$/i.test(r._id));
}

async function rankedCards(ranking, seasons, limit) {
    if (ranking.length < MIN_ITEMS) return [];
    const rows = await Product.find({ _id: { $in: ranking.map((r) => r._id) }, merchant_product_third_category: { $in: seasons } }).select(FIELDS).lean();
    const byId = new Map(rows.map((p) => [String(p._id), p]));
    const cards = [];
    for (const r of ranking) {
        const card = toCard(byId.get(String(r._id)));
        if (card && cards.length < limit) cards.push(card);
    }
    return cards.length >= MIN_ITEMS ? cards : [];
}

/** → { basis: "sales" | "clicks", days, cards } */
async function favourites({ days, seasons, limit }) {
    const best = await rankedCards(await sold(30), seasons, limit);
    if (best.length) return { basis: "sales", days: 30, cards: best };
    return { basis: "clicks", days, cards: await rankedCards(await clicked({ days, type: "tyre" }), seasons, limit) };
}

async function favouriteWheels(days, limit) {
    const ranking = await clicked({ days, type: "wheel" });
    const rows = await Wheel.find({ _id: { $in: ranking.map((r) => r._id) } }).select("slug name brand diameter width pcdLabel image offers").lean();
    const byId = new Map(rows.map((w) => [String(w._id), w]));
    return ranking.map((r) => {
        const w = byId.get(String(r._id));
        const offers = liveOffers(w?.offers);
        if (!w?.slug || !offers.length) return null;
        return {
            path: `/felgen/${w.slug}`, name: w.name, brand: w.brand, size: [w.diameter && `${w.diameter} Zoll`, w.pcdLabel].filter(Boolean).join(", "),
            image: w.image, price: Number(offers[0].price), vendor: shopName(offers[0].vendor), set: setOf(offers),
            others: short(offers.slice(1, 3)),
        };
    }).filter(Boolean).slice(0, limit);
}

/** The three cheapest tyres of one size, different brands. */
export async function sizeCards(size, category = currentSeason(), limit = 3) {
    const clean = cleanSize(size);
    if (!clean) return [];
    const [, width, height, diameter] = /(\d+)\/(\d+) R(\d+)/.exec(clean);
    const rows = await Product.find({ cheapest_offer: { $gt: 0 }, merchant_product_third_category: category, width, height, diameter }).select(FIELDS).lean();
    const cards = rows.filter((p) => !isVan(p)).map((p) => toCard(p)).filter(Boolean).sort((a, b) => a.price - b.price);
    const brands = new Set();
    return cards.filter((c) => !brands.has(c.brand) && brands.add(c.brand)).slice(0, limit);
}

/** Change of the index over the last four finished weeks, in percent; null = not enough data */
export function indexChange(data, season) {
    const weeks = (data?.weeks || []).filter((w) => w.final && w.values?.[season] != null);
    if (weeks.length < 5) return null;
    const now = weeks.at(-1), old = weeks.at(-5);
    return { percent: Math.round((now.values[season] / old.values[season] - 1) * 1000) / 10, from: old.day, to: now.day };
}

export async function weeklyContent({ category = currentSeason() } = {}) {
    const [drops, favourite, cheapest] = await Promise.all([
        dropCards(category, 4),
        favourites({ days: 7, seasons: [category, "Ganzjahresreifen"], limit: 4 }),
        cheapestRows(category),
    ]);
    const shown = new Set(drops.map((d) => d.path));
    favourite.cards = favourite.cards.filter((c) => !shown.has(c.path));
    return {
        kind: "weekly", category, drops, favourite,
        cheapest: cheapest.map((p) => toCard(p)).filter(Boolean).slice(0, 6),
        enough: drops.length >= MIN_ITEMS || favourite.cards.length >= MIN_ITEMS,
    };
}

export async function monthlyContent({ category = currentSeason() } = {}) {
    const [drops, favourite, wheels, index, blogs] = await Promise.all([
        dropCards(category, 3),
        favourites({ days: 30, seasons: [category, "Ganzjahresreifen"], limit: 5 }),
        favouriteWheels(30, 3),
        PriceIndex.findById("de").lean(),
        Blog.find({ slug: { $nin: [null, ""] } }).sort({ createdAt: -1 }).limit(3).select("title slug metaDescription").lean(),
    ]);
    const change = [category, "Ganzjahresreifen"].map((season) => ({ season, ...indexChange(index?.data, season) })).filter((c) => c.percent !== undefined);
    return {
        kind: "monthly", category, drops, favourite, wheels, index: change,
        blogs: blogs.map((b) => ({ path: `/artikel/${b.slug}`, title: b.title, text: b.metaDescription })),
        enough: favourite.cards.length >= MIN_ITEMS || (change.length > 0 && drops.length >= MIN_ITEMS),
    };
}
