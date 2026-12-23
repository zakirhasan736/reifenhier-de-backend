/**
 * Offers on a product card: always the 3 cheapest shops in price order, each with
 * a true label (`spot`), plus at most two more shops (`extra: true`) with their own reason:
 *   best_price / second_price / third_price   place by price
 *   best_total   cheapest incl. shipping, only when every shop states its shipping cost
 *   fastest      only when every shop in stock states its delivery time and it is faster
 *                than the best price; at most 15% above the best price
 *   option       (extra only) within 5% of the best price
 * best_total and fastest replace the place label of a shop that is already shown.
 * The extra shops: best_total first, then fastest and option shops take turns. The turn
 * changes every hour per product (not per visitor), so cached pages stay correct and
 * every shop gets the same share of time. Commission is never a factor.
 */
import { parseDeliveryCost } from "./offerPricing.js";

export const CARD_SLOTS = 3;
export const EXTRA_SLOTS = 2;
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

const limit = (best, pct) => Number(best.price) * (1 + pct / 100) + 1e-9;

/** Cheapest incl. shipping (the best price itself when that is unknown) and the shops that are truly faster. */
function facts(buyable) {
    const best = buyable[0];
    // strict "<": on a tie the cheaper list price keeps the title
    const totals = buyable.map((offer) => {
        const delivery = parseDeliveryCost(offer.delivery_cost);
        return { offer, total: delivery === undefined ? null : Number(offer.price) + delivery };
    });
    const bestTotal = totals.every((t) => t.total !== null)
        ? totals.reduce((a, b) => (b.total < a.total - 0.004 ? b : a)).offer
        : best;
    const days = buyable.map(maxDeliveryDays);
    const min = Math.min(...days.map((d) => d ?? Infinity));
    const fastest = days.includes(undefined) || days[0] === min
        ? []
        : buyable.filter((o, i) => days[i] === min && Number(o.price) <= limit(best, FASTEST_MAX_PCT));
    return { bestTotal, fastest };
}

const PLACES = ["best_price", "second_price", "third_price"];

/** @param sorted offers, in stock first, then cheapest (numeric prices) */
export function pickCardOffers(sorted = [], { seed = "", now = Date.now(), tolerancePct = rotationTolerance() } = {}) {
    const buyable = sorted.filter((o) => o?.in_stock !== false && Number(o?.price) > 0);
    if (!buyable.length) return sorted.slice(0, CARD_SLOTS);

    const best = buyable[0];
    const shown = buyable.slice(0, CARD_SLOTS);
    const labels = new Map(shown.map((o, i) => [o, PLACES[i]]));
    const { bestTotal, fastest } = facts(buyable);

    for (const o of fastest) if (labels.has(o)) labels.set(o, "fastest");
    if (bestTotal !== best && labels.has(bestTotal)) labels.set(bestTotal, "best_total");

    const picked = shown.map((o) => ({ ...o, spot: labels.get(o) }));
    // empty places: sold-out shops, without a label
    for (const o of sorted) if (picked.length < CARD_SLOTS && !buyable.includes(o)) picked.push({ ...o });

    const rest = buyable.slice(CARD_SLOTS);
    const fastShown = shown.some((o) => fastest.includes(o));
    const extras = rest.includes(bestTotal) ? [{ ...bestTotal, spot: "best_total" }] : [];
    const turn = rest
        .filter((o) => !extras.length || o !== bestTotal)
        .map((o) => {
            if (!fastShown && fastest.includes(o)) return { ...o, spot: "fastest" };
            return Number(o.price) <= limit(best, tolerancePct) ? { ...o, spot: "option" } : null;
        })
        .filter(Boolean);
    const start = hash(seed) + Math.floor(now / HOUR_MS);
    for (let i = 0; i < turn.length && extras.length < EXTRA_SLOTS; i++) extras.push(turn[(start + i) % turn.length]);
    for (const o of extras) picked.push({ ...o, extra: true });
    return picked;
}

/**
 * Product page: up to 2 other shops worth a look next to the best price, in this order:
 * best total price, fastest delivery, then one shop within 5% of the best price.
 * Equal candidates take turns every hour. Returns references only; the page has all offers.
 */
export function pickHighlights(sorted = [], { seed = "", now = Date.now(), tolerancePct = rotationTolerance() } = {}) {
    const buyable = sorted.filter((o) => o?.in_stock !== false && Number(o?.price) > 0);
    if (buyable.length < 2) return [];
    const turn = (list) => list[(hash(seed) + Math.floor(now / HOUR_MS)) % list.length];
    const { bestTotal, fastest } = facts(buyable);
    const picked = [];
    if (bestTotal !== buyable[0]) picked.push({ offer: bestTotal, spot: "best_total" });
    if (fastest.length && !fastest.includes(bestTotal)) picked.push({ offer: turn(fastest), spot: "fastest" });
    const near = buyable.slice(1).filter((o) => !picked.some((p) => p.offer === o) && Number(o.price) <= limit(buyable[0], tolerancePct));
    if (picked.length < 2 && near.length) picked.push({ offer: turn(near), spot: "option" });
    return picked.map(({ offer, spot }) => ({ vendor: offer.vendor, vendor_id: offer.vendor_id, price: Number(offer.price), spot }));
}
