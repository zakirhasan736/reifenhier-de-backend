/** Checks of a new AWIN feed before anything is imported (pure, tested). Never returns the URL or the API key. */
import { parseFeedUrl } from "./awinFeedDownload.js";
import { feedKey, shopFilter } from "./feedPurge.js";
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
 * What the new feed changes. Shops and tyres that are not in it are removed on purpose.
 * `stop` holds only what looks like a broken feed; `blocked` cannot be forced.
 * @param tyres [{ ean, offers: [{ vendor, vendor_id }] }] @param listable keys that can be listed
 */
export function compareCatalogue(tyres = [], listable = new Set(), shops = [], { emptyFeeds = [], maxLossPct = 50 } = {}) {
    const inFeed = shopFilter(shops);
    const lost = new Map();
    let gone = 0;
    for (const t of tyres) {
        const kept = (t.offers || []).filter(inFeed);
        if (!listable.has(feedKey(t.ean)) || !kept.length) gone++;
        for (const v of new Set((t.offers || []).filter((o) => o.vendor && !inFeed(o)).map((o) => o.vendor.trim()))) lost.set(v, (lost.get(v) || 0) + 1);
    }
    const lossPct = tyres.length ? (gone / tyres.length) * 100 : 0;
    const stop = [];
    if (lossPct > maxLossPct) stop.push(`${gone} of ${tyres.length} tyres (${lossPct.toFixed(1)} %) would be deleted. That looks like a wrong or incomplete feed`);
    const empty = emptyFeeds.filter((n) => tyres.some((t) => (t.offers || []).some((o) => sameShop(o.vendor, n))));
    if (empty.length) stop.push(`AWIN sent an empty feed for ${empty.join(", ")}. That can be a short problem at AWIN; the shop would be deleted`);
    return {
        gone, lossPct, lost: [...lost].map(([shop, offers]) => ({ shop, offers })).sort((a, b) => b.offers - a.offers), stop,
        blocked: listable.size ? "" : "The new feed has no car tyre that can be listed. Without reifen.com in the feed the site only lists tyres of other shops when IMPORT_OTHER_SHOP_TYRES=1 is in .env. The site would be empty",
    };
}
const plain = (v) => String(v || "").toLowerCase().replace(/\b(de|eu|gmbh)\b/g, "").replace(/[^a-z0-9]/g, "");
const sameShop = (a, b) => plain(a) !== "" && plain(a) === plain(b);
