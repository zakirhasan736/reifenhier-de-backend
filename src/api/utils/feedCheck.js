/** Checks of a new AWIN feed before anything is imported (pure, tested). Never returns the URL or the API key. */
import { parseFeedUrl } from "./awinFeedDownload.js";
import { IMAGE_FIELDS } from "./offerUtils.js";

export const REQUIRED = ["aw_deep_link", "aw_product_id", "merchant_name", "merchant_id", "product_name", "brand_name", "search_price", "in_stock",
    "merchant_product_second_category", "merchant_product_third_category", "dimensions", "delivery_cost", "delivery_time", "merchant_deep_link"];
const KEYS = ["ean", "product_GTIN", "gtin", "upc", "isbn"];
const IMAGES = [...IMAGE_FIELDS, "merchant_thumb_url", "aw_thumb_url"];

export function checkColumns(columns = []) {
    const has = new Set(columns.map((c) => c.trim()));
    return {
        missing: [...REQUIRED.filter((c) => !has.has(c)), ...(KEYS.some((k) => has.has(k)) ? [] : ["ean"])],
        missingImages: IMAGES.filter((c) => !has.has(c)),
    };
}

/** Names of all .env settings that hold an AWIN feed link (the value itself is never returned). */
export function feedSettings(envText = "") {
    return envText.split(/\r?\n/)
        .map((l) => /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(l))
        .filter((m) => m && /productdata\.awin\.com|\/datafeed\/download\//i.test(m[2]))
        .map((m) => m[1]);
}

export function checkFeedUrl(url) {
    const text = String(url || "").trim();
    if (!text) return { error: "AWIN_CSV_URL is empty or missing in .env" };
    let parsed;
    try { parsed = parseFeedUrl(text); } catch { return { error: "AWIN_CSV_URL is not a valid link. Copy it again from AWIN (Toolbox > Create-a-Feed)." }; }
    if (!parsed) return { error: "AWIN_CSV_URL is not an AWIN download link (…/datafeed/download/apikey/…)" };
    if (!parsed.params.get("apikey")) return { error: "AWIN_CSV_URL has no API key" };
    const dec = (k) => { const v = parsed.params.get(k) || ""; try { return decodeURIComponent(v); } catch { return v; } };
    const format = dec("format");
    if (format && format !== "csv") return { error: `The feed format is "${format}", it must be csv` };
    return { feeds: dec("fid").split(",").filter(Boolean), columns: dec("columns").split(",").filter(Boolean) };
}

/**
 * What would change: tyres that would vanish, new products and shops that are on the site but not in the feed.
 * `stop` = reasons not to import without --force.
 */
export function compareCatalogue(tyres = [], feedKeys = new Set(), feedShops = new Set(), { maxLossPct = 10 } = {}) {
    const norm = (v) => String(v || "").replace(/\D/g, "").replace(/^0+/, "");
    const low = (v) => String(v || "").trim().toLowerCase();
    const shops = new Set([...feedShops].map(low));
    const gone = tyres.filter((t) => !feedKeys.has(norm(t.ean))).length;
    const lost = new Map();
    for (const t of tyres) for (const v of new Set((t.vendors || []).filter(Boolean))) if (!shops.has(low(v))) lost.set(v, (lost.get(v) || 0) + 1);
    const lossPct = tyres.length ? (gone / tyres.length) * 100 : 0;
    const stop = [];
    if (lossPct > maxLossPct) stop.push(`${gone} of ${tyres.length} tyres (${lossPct.toFixed(1)} %) are not in the new feed and would be removed`);
    for (const [shop, n] of lost) stop.push(`${shop} is on the site with ${n} offers but not in the new feed`);
    return { gone, lossPct, lost: [...lost].map(([shop, offers]) => ({ shop, offers })), stop };
}
