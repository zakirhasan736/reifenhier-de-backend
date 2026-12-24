import test from "node:test";
import assert from "node:assert/strict";

process.env.NEWSLETTER_SECRET = "test-newsletter";
const { makeToken, readToken } = await import("../src/api/utils/newsletterToken.js");
const { dueIssues, readersOf } = await import("../src/api/newsletter/issue.js");
const { bestSet, shippingFor } = await import("../src/api/utils/setPrice.js");
const { cleanSize, indexChange, modelName, toCard } = await import("../src/api/newsletter/content.js");
const { buildIssue, buildConfirmation, buildCampaign, lastMonth } = await import("../src/api/newsletter/render.js");
const { readerLinks, unsubscribeHeaders } = await import("../src/api/newsletter/links.js");

const ID = "6ae0d0936153bce27235623e";
const DAY = 86400000;

test("a link only works for its own purpose, unchanged, and confirm links expire", () => {
    const confirm = makeToken(ID, "confirm"), manage = makeToken(ID, "manage");
    assert.equal(readToken(confirm, "confirm"), ID);
    assert.equal(readToken(manage, "manage"), ID);
    assert.equal(readToken(manage, "confirm"), null);
    assert.equal(readToken(confirm, "manage"), null);
    assert.equal(readToken(confirm.replace(ID, "6ae0d0936153bce27235623f"), "confirm"), null);
    for (const bad of [undefined, "", "a.b.c.d", { $ne: 1 }, `${manage}x`]) assert.equal(readToken(bad, "manage"), null);
    assert.equal(readToken(makeToken(ID, "confirm", Date.now() - 31 * DAY), "confirm"), null);
    assert.equal(readToken(makeToken(ID, "manage", Date.now() - 900 * DAY), "manage"), ID); // unsubscribe works in old emails
});

test("weekly is due Thursday to Saturday, monthly from the first Tuesday", () => {
    const keys = (d) => dueIssues(d).map((x) => x.key);
    assert.deepEqual(keys("2026-12-30"), []);
    assert.deepEqual(keys("2026-12-31"), ["weekly-2026-12-31"]);
    assert.deepEqual(keys("2027-01-02"), ["weekly-2026-12-31"]);
    assert.deepEqual(keys("2027-01-03"), []);
    assert.deepEqual(keys("2027-01-05"), ["monthly-2027-01-05"]);
    assert.deepEqual(keys("2027-01-07"), ["weekly-2027-01-07", "monthly-2027-01-05"]);
    assert.deepEqual(keys("2027-01-12"), []);
});

test("only confirmed readers who want it and have not got it", () => {
    assert.deepEqual(readersOf("weekly", "weekly-x"), { status: "subscribed", confirmedAt: { $type: "date" }, weekly: { $ne: false }, lastWeekly: { $ne: "weekly-x" } });
});

test("price for four: only when the shipping cost is certain", () => {
    assert.equal(shippingFor({ vendor: "Goodwheel DE", delivery_cost: "5.95" }, 4), 0);
    assert.equal(shippingFor({ vendor: "Other", delivery_cost: "5.95" }, 4), null);
    assert.equal(shippingFor({ vendor: "ReifenDirekt.de", delivery_cost: "Kostenlose Lieferung (ab 2 Reifen)" }, 4), 0);
    assert.deepEqual(bestSet([{ vendor: "Other", price: 40, delivery_cost: "5.95" }, { vendor: "B", price: 42.8, delivery_cost: "0" }, { vendor: "C", price: 41, delivery_cost: "0", in_stock: false }]), { vendor: "B", total: 171.2 });
});

test("sizes, model names, index", () => {
    assert.equal(cleanSize("205/55R16"), "205/55 R16");
    assert.equal(cleanSize("<b>"), null);
    assert.equal(modelName("205/55 R16 94V TW401 XL", "Triangle"), "Triangle TW401");
    const weeks = [100, 101, 102, 103, 104, 98].map((v, i) => ({ day: `2026-11-0${i + 1}`, final: i < 5, values: { Winterreifen: v } }));
    assert.equal(indexChange({ weeks }, "Winterreifen").percent, 4);
    assert.equal(indexChange({ weeks: weeks.slice(1) }, "Winterreifen"), null);
});

const product = { _id: ID, slug: "tw401", product_name: "205/55 R16 94V TW401 XL <b>", brand_name: "Triangle", width: "205", height: "55", diameter: "16", merchant_product_third_category: "Winterreifen", product_image: "/images/x.webp", offers: [{ vendor: "A & B", price: 42.76, delivery_cost: "0" }, { vendor: "C", price: 44.34, delivery_cost: "0" }] };

test("no card for sold-out or old-stock tyres", () => {
    assert.equal(toCard({ ...product, offers: [{ vendor: "A", price: 1, in_stock: false }] }), null);
    assert.equal(toCard({ ...product, product_name: "X DOT 2019" }), null);
    assert.equal(toCard(null), null);
    assert.equal(toCard({ ...product, product_name: "215/65 R16C 109R Winter LT" }).size, "205/55 R16C");
    assert.equal(toCard({ ...product, offers: [{ vendor: "Reifentiefpreis DE", price: 9 }] }).vendor, "Reifentiefpreis");
});

test("the email: escaped, own links with campaign, never a direct shop link, unsubscribe and imprint", () => {
    const c = toCard(product, { before: 51, percent: 16 });
    const content = { kind: "weekly", category: "Winterreifen", drops: [c, c, c], favourite: { basis: "clicks", days: 7, cards: [c, c, c] }, cheapest: [c] };
    const links = readerLinks(ID);
    const mail = buildIssue(content, { issue: "weekly-2026-12-31", day: "2026-12-31", links });
    assert.equal(mail.subject, "3 Winterreifen sind günstiger geworden, ab 42,76 €");
    assert.ok(!mail.html.includes("<b>"));
    assert.ok(mail.html.includes("A &amp; B"));
    assert.ok(mail.html.includes("utm_campaign=weekly-2026-12-31"));
    assert.ok(!/awin1|\/to\?|\/go\//.test(mail.html + mail.text));
    for (const part of [links.unsubscribe, "Provision", "Impressum"]) assert.ok(mail.html.includes(part), part);
    assert.ok(mail.text.includes(links.unsubscribe));
    assert.ok(!mail.html.includes("Bestseller"), "clicks are not sales");
    assert.ok(Buffer.byteLength(mail.html) < 100000, "Gmail cuts longer emails");
    content.favourite.basis = "sales";
    assert.ok(buildIssue(content, { issue: "x", day: "2026-12-31", links }).html.includes("Bestseller"));
    assert.match(unsubscribeHeaders(links)["List-Unsubscribe"], /^<https:\/\/.*\/one-click\?token=.*>$/);
});

test("the confirmation email holds no advertising; January looks back at December", () => {
    assert.ok(!/Angebot|günstig|Preis/i.test(buildConfirmation("https://x/y").html));
    assert.equal(lastMonth("2027-01-05"), "Dezember");
    assert.equal(lastMonth("2027-02-02"), "Januar");
});

test("own campaign text cannot bring in HTML", () => {
    const m = buildCampaign({ subject: "Hi", message: "<script>x</script>", imageUrl: "javascript:1", links: readerLinks(ID) });
    assert.ok(!/<script|javascript:/.test(m.html));
});

test("ops table: confirmed, waiting, left", async () => {
    const { stateOf } = await import("../src/api/ops/subscribers.js");
    assert.equal(stateOf({ status: "subscribed", confirmedAt: new Date() }), "confirmed");
    assert.equal(stateOf({ status: "subscribed" }), "waiting"); // from before the confirmation email existed
    assert.equal(stateOf({ status: "pending" }), "waiting");
    assert.equal(stateOf({ status: "unsubscribed", confirmedAt: new Date() }), "unsubscribed");
});
