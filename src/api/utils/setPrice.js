/**
 * Price of a set of tyres incl. shipping. Same rules as the website (frontend
 * src/libs/setPrice.ts): the feeds state the shipping cost of ONE tyre, so a total
 * for more is only given when the shop's rule is known. Otherwise null, never a guess.
 */
import { parseDeliveryCost } from "./offerPricing.js";

const FREE_FROM = [
    [/^goodwheel\b/i, 2],
    [/^reifen ?24\b/i, 2],
];

export function shippingFor(offer, qty) {
    const one = parseDeliveryCost(offer.delivery_cost);
    if (qty === 1 || one === 0) return one ?? null;
    const text = /\bab\s*(\d+)\s*(?:Reifen|Stück|Stk)/i.exec(String(offer.delivery_cost ?? ""));
    const from = text ? Number(text[1]) : FREE_FROM.find(([re]) => re.test(String(offer.vendor || "").trim()))?.[1];
    return from && qty >= from ? 0 : null;
}

/** Shop with the lowest known total → { vendor, total } or null */
export function bestSet(offers = [], qty = 4) {
    let best = null;
    for (const o of offers) {
        const ship = o.in_stock === false || !(Number(o.price) > 0) ? null : shippingFor(o, qty);
        if (ship === null) continue;
        const total = Math.round((Number(o.price) * qty + ship) * 100) / 100;
        if (!best || total < best.total - 0.004) best = { vendor: o.vendor, total };
    }
    return best;
}
