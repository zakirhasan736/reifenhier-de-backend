import assert from "node:assert/strict";
import { test } from "node:test";
const { dropOf, pickDrops, currentSeason, priceDrops } = await import("../src/api/utils/priceDrops.js");
const { default: Product } = await import("../src/models/product.js");
const { berlinDay } = await import("../src/api/utils/priceHistory.js");
const DAY = "2026-12-23";
const tyre = (points, price, more = {}) => ({ slug: "a", product_name: "Triangle TW401", brand_name: "Triangle", width: "205", height: "55", diameter: "16", price_trend: { points }, offers: [{ vendor: "A", price }, { vendor: "B", price: price + 5 }], ...more });

test("a real drop: price on record 30 days ago, lowest today", () => {
    const d = dropOf(tyre([["2026-11-01", 46.48], ["2026-12-20", 42.76]], 42.76), DAY);
    assert.equal(d.before, 46.48); assert.equal(d.now, 42.76); assert.equal(d.percent, 8); assert.equal(d.vendor, "A");
});
test("no drop is shown without a price from 30 days ago", () => assert.equal(dropOf(tyre([["2026-12-10", 60], ["2026-12-20", 42]], 42), DAY), null));
test("no drop when it was cheaper within the 30 days", () => assert.equal(dropOf(tyre([["2026-11-01", 50], ["2026-12-05", 40], ["2026-12-20", 45]], 45), DAY), null));
test("small drops, suspicious drops, old stock, single shop and sold out are left out", () => {
    const P = [["2026-11-01", 50]];
    assert.equal(dropOf(tyre(P, 49), DAY), null);
    assert.equal(dropOf(tyre(P, 20), DAY), null);
    assert.equal(dropOf(tyre(P, 42, { product_name: "Imperial HP DOT 2022" }), DAY), null);
    assert.equal(dropOf(tyre(P, 42, { offers: [{ vendor: "A", price: 42 }] }), DAY), null);
    assert.equal(dropOf(tyre(P, 42, { offers: [{ vendor: "A", price: 42, in_stock: false }, { vendor: "B", price: 49.9 }, { vendor: "C", price: 50 }] }), DAY), null);
});
test("different shops, brands and sizes come before a repeat", () => {
    const d = (vendor, brand_name, width, share) => ({ vendor, share, product: { brand_name, width, height: "55", diameter: "16" } });
    const r = pickDrops([d("A", "X", "205", 0.3), d("A", "X", "195", 0.29), d("A", "Y", "185", 0.28), d("B", "Y", "195", 0.1), d("C", "Z", "215", 0.08)], 3);
    assert.deepEqual(r.map((x) => x.vendor), ["A", "B", "C"]);
    assert.equal(pickDrops([d("A", "X", "205", 0.3), d("A", "X", "205", 0.2)], 3).length, 2);
});
test("season by month", () => { assert.equal(currentSeason("2026-12-23"), "Winterreifen"); assert.equal(currentSeason("2026-03-01"), "Sommerreifen"); });
test("many requests read the database once; unknown season falls back", async () => {
    let reads = 0; const old = new Date(Date.now() - 40 * 864e5); 
    Product.find = () => { reads++; return { select: () => ({ lean: async () => [tyre([[berlinDay(old), 50]], 44)] }) }; };
    const all = await Promise.all([1, 2, 3].map(() => priceDrops({ category: "Winterreifen", limit: 3 })));
    assert.equal(reads, 1); assert.equal(all[0].drops[0].size, "205/55 R16"); assert.equal(all[0].drops[0].percent, 12);
    assert.ok(["Winterreifen", "Sommerreifen"].includes((await priceDrops({ category: "x' || 1" })).category));
});
