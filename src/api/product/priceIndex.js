/**
 * Reifen-Preisindex: how the cheapest tyre prices in Germany move, per season.
 *
 * Method (also explained on the page /reifen-preisindex):
 *  - Input: our own price history, the lowest price of every tyre per day.
 *  - From one week end (Sunday) to the next only the SAME tyres are compared: every tyre
 *    with a price on both days. So new or removed models cannot move the index.
 *  - The weekly change is the geometric mean of the price ratios; the weeks are chained,
 *    first week = 100. Ratios outside 0.6 to 1.67 are treated as data errors.
 *  - A finished week is stored and never recalculated: published numbers stay the same.
 *  - No number with fewer than MIN_TYRES tyres.
 */
import PriceIndex from "../../models/PriceIndex.js";
import { POPULAR_SIZES, SEASONS } from "../utils/priceDrops.js";

export const MIN_TYRES = 100;
export const MIN_TYRES_SIZE = 10;
export const FIRST_WEEK = "2026-11-01"; // price recording started on 27.10.2026
const LOW = 0.6, HIGH = 1 / 0.6;
const MONTH_DAYS = 28;

const shift = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** All Sundays from the first week to today, plus today when the week is not finished. */
export function weekEnds(today, first = FIRST_WEEK) {
    const list = [];
    for (let d = first; d < today; d = shift(d, 7)) list.push(d);
    return today >= first ? [...list, today] : list;
}

/** Price on a day: the last recorded one (a point is only written when the price changes). */
export function priceAt(points, day) {
    let price = null;
    for (const [d, p] of points) { if (d > day) break; price = p; }
    return price > 0 ? price : null;
}

const median = (list) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const round = (n, k = 2) => Math.round(n * 10 ** k) / 10 ** k;
const sizeKey = (p) => `${p.width}/${p.height} R${String(p.diameter).replace(/\D/g, "")}`;
const POPULAR = new Set(POPULAR_SIZES.map(sizeKey));

/** Collects tyre by tyre, so the whole history never has to be in memory. */
export function createIndex({ today, frozen = [] }) {
    const ends = weekEnds(today);
    const stored = new Map(frozen.filter((w) => w.final).map((w) => [w.day, w]));
    const links = ends.map(() => Object.fromEntries(SEASONS.map((s) => [s, { sum: 0, n: 0 }])));
    const sizes = new Map();
    const from = shift(today, -MONTH_DAYS);
    let tyres = 0;
    const ratio = (a, b) => { const r = a && b ? b / a : 0; return r >= LOW && r <= HIGH ? r : 0; };

    /** @param product { merchant_product_third_category, width, height, diameter, product_name } @param points [[day, price]] in order */
    function add(product, points) {
        const season = product.merchant_product_third_category;
        if (!SEASONS.includes(season) || /\bDOT\b/i.test(product.product_name || "") || !points.length) return;
        const at = ends.map((d) => priceAt(points, d));
        const now = at.at(-1);
        if (!now) return;
        tyres++;
        for (let i = 1; i < ends.length; i++) {
            const r = ratio(at[i - 1], at[i]);
            if (r) { links[i][season].sum += Math.log(r); links[i][season].n++; }
        }
        const size = sizeKey(product);
        if (!POPULAR.has(size)) return;
        const key = `${size}|${season}`;
        if (!sizes.has(key)) sizes.set(key, { size, season, prices: [], sum: 0, n: 0 });
        const s = sizes.get(key);
        s.prices.push(now);
        const r = ratio(priceAt(points, from), now);
        if (r) { s.sum += Math.log(r); s.n++; }
    }

    function result() {
        const weeks = [];
        const level = {};
        ends.forEach((day, i) => {
            const old = stored.get(day);
            const change = {}, n = {}, values = {};
            for (const s of SEASONS) {
                const l = links[i][s];
                // stored link first: a published week never changes
                change[s] = old ? old.change?.[s] ?? null : i > 0 && l.n >= MIN_TYRES ? Math.exp(l.sum / l.n) : null;
                n[s] = old ? old.tyres?.[s] ?? 0 : l.n;
                if (i === 0) {
                    // the first week is 100 when the next link has enough tyres
                    const next = stored.get(ends[1])?.change?.[s] ?? (links[1]?.[s].n >= MIN_TYRES ? 1 : null);
                    level[s] = next ? 100 : null;
                } else if (level[s] != null) level[s] = change[s] ? level[s] * change[s] : null;
                values[s] = level[s] == null ? null : round(level[s], 1);
            }
            weeks.push({ day, final: day < today && i < ends.length - 1, values, change, tyres: n });
        });
        const list = [...sizes.values()].filter((s) => s.prices.length >= MIN_TYRES_SIZE).map((s) => ({
            size: s.size, season: s.season, tyres: s.prices.length, from: round(Math.min(...s.prices)), median: round(median(s.prices)),
            change28: s.n >= MIN_TYRES_SIZE ? round((Math.exp(s.sum / s.n) - 1) * 100, 1) : null,
        }));
        return { day: today, tyres, weeks, sizes: list.sort((a, b) => a.size.localeCompare(b.size) || a.season.localeCompare(b.season)) };
    }
    return { add, result };
}

let cache = null;
/** GET /api/products/price-index */
export async function getPriceIndex(_req, res) {
    try {
        if (!cache || Date.now() - cache.at > 10 * 60 * 1000) {
            const doc = await PriceIndex.findById("de").lean();
            cache = { at: Date.now(), data: doc?.data ? { ...doc.data, updated_at: doc.updated_at } : null };
        }
        if (!cache.data) return res.status(404).json({ message: "Price index not built yet" });
        res.set("Cache-Control", "public, max-age=600");
        return res.json(cache.data);
    } catch (err) {
        console.error("getPriceIndex failed:", err);
        return res.status(500).json({ message: "Failed to load price index" });
    }
}
