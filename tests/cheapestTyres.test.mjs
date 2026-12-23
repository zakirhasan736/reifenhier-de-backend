import assert from "node:assert/strict";
import { test } from "node:test";
const { cheapestPerSize, getCheapestTyres } = await import("../src/api/product/cheapestTyres.js");
const { default: Product } = await import("../src/models/product.js");
const { default: Settings } = await import("../src/models/FeaturedSettings.js");
const t = (_id, width, offers, more = {}) => ({ _id, slug: "s" + _id, product_name: "P" + _id, width, height: "55", diameter: "16", offers, ...more });
const o = (vendor, price, in_stock) => ({ vendor, price, ...(in_stock === undefined ? {} : { in_stock }) });
const rows = [t("1", "205", [o("A", 50), o("B", 45)]), t("2", "205", [o("A", 44, false), o("B", 60)]), t("3", "195", [o("C", 40), o("D", 41), o("A", 42), o("B", 43)]), t("4", "195", [o("A", 20)], { product_name: "X DOT 2021" })];

test("cheapest deliverable tyre per size, cheapest size first, no old stock", () => {
    assert.deepEqual(cheapestPerSize(rows).map((x) => [x.id, x.price]), [["3", 40], ["1", 45]]);
});
test("follows the season from /ops, three cheapest shops in order, one read for many visitors", async () => {
    let reads = 0; let season;
    Settings.findOne = () => ({ lean: async () => ({ category: "Sommerreifen" }) });
    Product.find = (f) => { reads++; if (f.merchant_product_third_category) season = f.merchant_product_third_category; const list = f._id ? rows.filter((r) => f._id.$in.includes(r._id)) : rows; return { select: () => ({ lean: async () => list }) }; };
    const call = async (query) => { let body; await getCheapestTyres({ query }, { set() {}, status() { return this; }, json: (b) => (body = b) }); return body; };
    const [a] = await Promise.all([call({}), call({}), call({ kategorie: "nonsense" })]);
    assert.equal(season, "Sommerreifen"); assert.equal(a.category, "Sommerreifen"); assert.equal(reads, 2);
    assert.deepEqual(a.products[0].offers.map((x) => x.vendor), ["C", "D", "A"]); assert.equal(a.products[0].total_offers, 4); assert.equal(a.products[0].cheapest_offer, 40);
    assert.equal((await call({ kategorie: "Winterreifen", limit: "1" })).products.length, 1); assert.equal(season, "Winterreifen");
});
