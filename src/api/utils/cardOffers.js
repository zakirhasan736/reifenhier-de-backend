/**
 * The 3 offers on a product card, each with a true reason to be there (`spot`):
 *   best_price    cheapest shop in stock, always first
 *   best_total    cheapest incl. shipping, only when every shop states its shipping cost
 *   second_price  used when the cheapest shop also has the best total (or shipping is unknown)
 *   option        rotates between the remaining shops close to the best price (needs 2+)
 *   fastest       otherwise: delivers faster than both shops above it, at most 15% above
 *                 the best price; equally fast shops take turns
 * An offer without `spot` only fills an empty place. Commission is never a factor.
 *
 * The rotation changes every hour per product (not per visitor), so cached pages
 * stay correct and every shop in the pool gets the same share of time.
 */
import { parseDeliveryCost } from "./offerPricing.js";

export const CARD_SLOTS = 3;
export const FASTEST_MAX_PCT = 15;
const HOUR_MS = 3600000;

export function rotationTolerance() {
    const n = Number(process.env.CARD_ROTATION_TOLERANCE_PCT ?? 5);
    return Number.isFinite(n) && n >= 0 && n <= 25 ? n : 5;
}

function hash(text) {
    let h = 0;
    for (const c of String(text)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return h;
}

/** reifentiefpreis.de sends no delivery time; same value as the site (libs/offerDelivery.ts). */
const DEFAULT_DELIVERY = [[/reifentiefpreis/i, 5]];

/** Longest promised delivery in working days ("1 - 3 Werktage" -> 3), undefined when not stated. */
export function maxDeliveryDays(offer = {}) {
    const text = String(offer.delivery_time ?? "").trim();
    const m = /(\d+)(?:\s*[-–]\s*(\d+))?\s*(?:werk)?tag/i.exec(text);
    if (m) return Number(m[2] || m[1]);
    if (text && text !== "0") return undefined;
    return DEFAULT_DELIVERY.find(([re]) => re.test(String(offer.vendor || "")))?.[1];
}

/** @param sorted offers, in stock first, then cheapest (numeric prices) */
export function pickCardOffers(sorted = [], { seed = "", now = Date.now(), tolerancePct = rotationTolerance() } = {}) {
    const buyable = sorted.filter((o) => o?.in_stock !== false && Number(o?.price) > 0);
    if (!buyable.length) return sorted.slice(0, CARD_SLOTS);

    const best = buyable[0];
    const picked = [{ ...best, spot: "best_price" }];
    const used = new Set([best]);
    const take = (offer, spot) => {
        used.add(offer);
        picked.push(spot ? { ...offer, spot } : { ...offer });
    };

    if (buyable.length > 1) {
        const totals = buyable.map((offer) => {
            const delivery = parseDeliveryCost(offer.delivery_cost);
            return { offer, total: delivery === undefined ? null : Number(offer.price) + delivery };
        });
        const known = totals.every((t) => t.total !== null);
        // strict "<": on a tie the cheaper list price keeps the title
        const bestTotal = known ? totals.reduce((a, b) => (b.total < a.total - 0.004 ? b : a)).offer : best;
        if (bestTotal !== best) take(bestTotal, "best_total");
        else take(buyable[1], "second_price");
    }

    const limit = Number(best.price) * (1 + tolerancePct / 100) + 1e-9;
    const pool = buyable.filter((o) => !used.has(o) && Number(o.price) <= limit);
    const turn = (list) => list[(hash(seed) + Math.floor(now / HOUR_MS)) % list.length];
    if (picked.length < CARD_SLOTS && pool.length > 1) {
        take(turn(pool), "option");
    } else if (picked.length < CARD_SLOTS) {
        // "Fastest" is only true when every shop in stock states its delivery time.
        const days = buyable.map(maxDeliveryDays);
        const min = Math.min(...days.map((d) => d ?? Infinity));
        const max = Number(best.price) * (1 + FASTEST_MAX_PCT / 100) + 1e-9;
        const shownIsFast = buyable.some((o, i) => used.has(o) && days[i] === min);
        const fast = days.includes(undefined) || shownIsFast
            ? []
            : buyable.filter((o, i) => days[i] === min && Number(o.price) <= max);
        if (fast.length) take(turn(fast), "fastest");
        else if (pool.length) take(pool[0], "option");
    }

    for (const offer of sorted) {
        if (picked.length >= CARD_SLOTS) break;
        if (!used.has(offer)) take(offer);
    }
    return picked;
}
