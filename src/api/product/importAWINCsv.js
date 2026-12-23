// version script 3.0.0  importAWIN.js  (AWIN operation with inline slug creation)

import fs from "fs";
import csv from "csv-parser";
import dotenv from "dotenv";
import mongoose from "mongoose";
import slugify from "slugify";
import Product from "../../models/product.js";
import ImportMeta from "../../models/ImportMeta.js";
import { findLogo } from "../utils/logoFinder.js";
import affiliateCloak from "../utils/affiliateCloak.js";
import { getVendorPaymentIcons } from "../utils/vendorPaymentIcons.js";
import crypto from "crypto";
import { nextPriceTrend, recordPriceSnapshots } from "../utils/priceHistory.js";
import { keepMerchantPrices } from "../utils/merchantLivePrice.js";
import { heartbeat } from "../utils/importLock.js";
// import { spawn } from "child_process";
import { isCarTyreGroup, isValidVendor, isValidSecondCategory, isValidThirdCategory } from "../utils/validators.js";
import { isReifenComRow, isReifenComOffer } from "../utils/reifenCom.js";
import { createOtherShopCollector, otherShopMasterRow, otherShopTyresEnabled, otherShopTyresMax } from "../utils/otherShopTyres.js";
import { detectCsvSeparator, parseAwinFeedMeta } from "../utils/awinCsv.js";
import { isWheelRow } from "../wheels/parse.js";
import { importWheelsFromRows, wheelsFromMainImportEnabled } from "../wheels/import.js";
import { extractAwinAffiliateId, logAwinTrackingMismatch } from "../utils/awinTracking.js";
import {
    collectFeedImages,
    pickAwinImageUrl,
    isLocalProductImagePath,
    dedupeOffers,
    hasAwinAffiliateLink,
    pickDescription,
    pickOfferPrice,
    pickReviewFields,
    pickTyreLabelFields,
} from "../utils/offerUtils.js";
import {
    parsePrice,
    parseInStock,
    computeOfferStats,
    dropOutOfStockWhenAlternatives,
    getFeedProductKey,
} from "../utils/offerPricing.js";

dotenv.config();

const LiveProduct = mongoose.model("Product", Product.schema, "products");

/* ---------------- Inline slug helpers ---------------- */
function stripTyreDims(name = "") {
    // remove patterns like "205/55 R16"
    return name.replace(/\b\d{3}\/\d{2}\s?R\d{2}\b/g, "").trim();
}
function buildProductSlug(brand = "", productName = "", ean = "") {
    const base = `${brand} ${stripTyreDims(productName)}`.trim();
    let s = slugify(base, { lower: true, strict: true });
    if (!s && ean) s = slugify(`${brand} ${ean}`, { lower: true, strict: true });
    // Append EAN to guarantee uniqueness/stability
    return ean ? `${s}-${ean}` : (s || `p-${Date.now()}`);
}

/* ---------------- Import state (optional API) ---------------- */
let importStatus = {
    running: false,
    done: false,
    progress: 0,
    imported: 0,
    updated: 0,
    skipped: 0,
    deleted: 0,
    error: null,
    startedAt: null,
    finishedAt: null,
    filename: "",
    debugLog: [],
    skipReasons: {
        invalidSecondCategory: 0,
        missingThirdCategory: 0,
        missingEAN: 0,
    },
    vendors: [],
    reifenCom: { rows: 0, carTyreRows: 0, products: 0, noAwinLink: 0, rejectedCategories: {} },
};

/* ---------------- Utilities ---------------- */
function normalizeEAN(ean) {
    if (!ean || typeof ean !== "string") return "";
    return ean.trim().replace(/^0+/, "");
}
function parseSafeNumber(val) {
    // "1.234,56" used to become 1.234 — use the shared EU-aware parser.
    return parsePrice(val);
}
function parseTyreDimensions(dim) {
    if (!dim) return { width: "", height: "", diameter: "" };
    const parts = dim.match(/\d+/g) || [];
    return { width: parts[0] || "", height: parts[1] || "", diameter: parts[2] || "" };
}
function extractIndexesFromProductName(name) {
    const rIdx = name ? name.search(/\bR\d+/i) : -1;
    if (rIdx === -1) return { lastIndex: "", speedIndex: "" };
    const tail = name.substring(rIdx + 2);
    const idxMatch = tail.match(/\b(\d{2,3})([A-Z]{1,2})\b/);
    return idxMatch ? { lastIndex: idxMatch[1], speedIndex: idxMatch[2] } : { lastIndex: "", speedIndex: "" };
}
function stripIgnoredFields(obj) {
    const { _id, __v, createdAt, updatedAt, last_imported_at, ...rest } = obj || {};
    return rest;
}
function normalizeField(val) {
    if (typeof val === "string") return val.trim().toLowerCase();
    if (typeof val === "number") return Number(val);
    return val;
}
function hasNewVendorId(existingOffers = [], newOffers = []) {
    const existingIds = existingOffers.map((o) => o.vendor_id);
    return newOffers.some((o) => !existingIds.includes(o.vendor_id));
}
const COMPARE_FIELDS = [
    "ean",
    "gtin",
    "upc",
    "aw_product_id",
    "merchant_product_id",
    "product_name",
    "brand_name",
    "product_image",
    "description",
    "product_url",
    "merchant_deep_link",
    "delivery_time",
    "main_price",
    "product_short_description",
    "specifications",
    "condition",
    "product_model",
    "dimensions",
    "keywords",
    "promotional_text",
    "product_type",
    "commission_group",
    "category_name",
    "category_id",
    "merchant_product_category_path",
    "currency",
    "merchant_product_second_category",
    "merchant_product_third_category",
    "in_stock",
    "stock_quantity",
    "delivery_cost",
    "mpn",
];
function findChangedFields(existing, incoming) {
    const changed = [];
    const a = stripIgnoredFields(existing);
    const b = stripIgnoredFields(incoming);
    for (const key of COMPARE_FIELDS) {
        if (typeof b[key] === "object") continue;
        if (normalizeField(a[key]) !== normalizeField(b[key])) {
            changed.push(key);
        }
    }
    return changed;
}
function getProductKey(row) {
    // Same key as the quick price update — EAN, falling back to GTIN/UPC
    // columns some merchants fill instead of "ean".
    return getFeedProductKey(row);
}
function groupRowsByProductKey(rows) {
    const grouped = {};
    for (const row of rows) {
        const key = getProductKey(row);
        if (!key) continue;
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(row);
    }
    return grouped;
}
function getVendorSavings(offers) {
    if (!Array.isArray(offers)) offers = [];
    const prices = offers.map((o) => o.price).filter((p) => typeof p === "number" && !isNaN(p) && p > 0);
    if (!prices.length) return { savings_amount: 0, savings_percent: "0%" };
    const min = Math.min(...prices),
        max = Math.max(...prices);
    const savings_amount = max > min ? +(max - min).toFixed(2) : 0;
    const savings_percent = max > min ? `-${Math.round(((max - min) / max) * 100)}%` : "0%";
    return { savings_amount, savings_percent };
}

/**
 * Per-merchant coverage of the last import: how many of each shop's rows
 * ended up as an offer on a product, and why the rest didn't.
 */
function buildCoverageStats(grouped, importedKeys) {
    const merchants = {};
    const m = (name) =>
        (merchants[name] ||= { rows: 0, onProducts: 0, noReifenComMatch: 0, noAwinLink: 0, noPrice: 0 });
    let groupsTotal = 0, groupsImported = 0, groupsSingleVendor = 0, groupsMultiVendor = 0;
    for (const [key, rows] of Object.entries(grouped)) {
        groupsTotal++;
        const imported = importedKeys.has(key);
        const vendors = new Set();
        for (const r of rows) {
            const name = String(r.merchant_name || "unknown").trim();
            const stat = m(name);
            stat.rows++;
            if (!hasAwinAffiliateLink(r)) { stat.noAwinLink++; continue; }
            if (!(pickOfferPrice(r) > 0)) { stat.noPrice++; continue; }
            if (imported) { stat.onProducts++; vendors.add(name); }
            else stat.noReifenComMatch++;
        }
        if (imported) {
            groupsImported++;
            if (vendors.size > 1) groupsMultiVendor++; else groupsSingleVendor++;
        }
    }
    const stats = { at: new Date(), groupsTotal, groupsImported, groupsSingleVendor, groupsMultiVendor, merchants };
    console.log(
        `[AWIN] Coverage: ${groupsImported}/${groupsTotal} products imported, ${groupsMultiVendor} with 2+ shops. ` +
            Object.entries(merchants)
                .map(([n, m]) => `${n}: ${m.onProducts}/${m.rows}`)
                .join(" · ")
    );
    return stats;
}

/* ---------------- Public API ---------------- */
export function startCsvImportAsync(filePath) {
    importStatus = {
        ...importStatus,
        running: true,
        done: false,
        progress: 0,
        imported: 0,
        updated: 0,
        skipped: 0,
        deleted: 0,
        error: null,
        startedAt: new Date(),
        finishedAt: null,
        filename: filePath,
        debugLog: [],
        vendors: [],
    };

    importAWINCsv(filePath)
        .catch((err) => {
            importStatus.error = err.message || String(err);
        })
        .finally(() => {
            importStatus.running = false;
            importStatus.done = true;
            importStatus.finishedAt = new Date();
        });
}

// Products per DB round trip (find + bulkWrite). 50 meant hundreds of round trips.
const BATCH_SIZE = Number(process.env.AWIN_IMPORT_BATCH || 500);
const DEBUG_LOG_MAX = 300;

/**
 * Fingerprint of everything the feed decides for a product. If it matches the
 * stored import_hash, the product is unchanged and is not rewritten. (The old
 * deep isEqual never matched: cloak tokens use a random IV and the schema casts
 * types, so every product was rewritten on every 3 h run.)
 */
function feedFingerprint(prod) {
    const offers = [...(prod.offers || [])]
        .map((o) => [o.vendor_id, o.price, o.in_stock !== false, o.original_affiliate_url, o.delivery_cost, o.delivery_time, o.merchant_deep_link, o.aw_product_id])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const fields = COMPARE_FIELDS.filter((k) => k !== "offers").map((k) => prod[k] ?? null);
    const extra = [prod.awin_image_url, prod.width, prod.height, prod.diameter, prod.noise_class, prod.wet_grip, prod.fuel_class, prod.average_rating, prod.review_count, prod.gallery_images];
    return crypto.createHash("sha1").update(JSON.stringify([offers, fields, extra])).digest("hex");
}

const LIVE_PRICE_TTL_MS = Number(process.env.REIFEN_LIVE_PRICE_TTL_HOURS || 26) * 3600 * 1000;

/** Copy a recent reifen.com live price onto the new reifen.com offer (same product). */
function keepLiveReifenPrice(existingOffers = [], newOffers = []) {
    const old = existingOffers.find(isReifenComOffer);
    const neu = newOffers.find(isReifenComOffer);
    if (!old || !neu || old.price_source !== "reifen.com-live") return false;
    const checked = old.live_price_checked_at ? new Date(old.live_price_checked_at).getTime() : 0;
    if (!checked || Date.now() - checked > LIVE_PRICE_TTL_MS) return false;
    if (String(old.aw_product_id || "") !== String(neu.aw_product_id || "")) return false;
    neu.awin_price = neu.price;
    neu.price = old.price;
    neu.price_source = "reifen.com-live";
    neu.live_price_checked_at = old.live_price_checked_at;
    neu.live_price_status = old.live_price_status;
    if (typeof old.in_stock === "boolean") neu.in_stock = old.in_stock;
    return true;
}

/** Count lines by scanning bytes in chunks (was: whole file read into one string). */
async function countLines(filePath) {
    let n = 0;
    for await (const chunk of fs.createReadStream(filePath)) {
        for (let i = 0; i < chunk.length; i++) if (chunk[i] === 10) n++;
    }
    return Math.max(0, n - 1);
}

export async function getImportProgress(req, res) {
    try {
        const meta = await ImportMeta.findOne({ source: "AWIN" });

        if (!meta) {
            return res.json({
                running: false,
                done: false,
                progress: 0,
                imported: 0,
                updated: 0,
                lastStarted: null,
                lastSuccess: null,
            });
        }

        const progress =
            meta.total > 0 ? Math.round(((meta.imported || 0) + (meta.updated || 0)) / meta.total * 100) : 0;

        res.json({
            running: meta.isRunning,
            done: meta.done,
            progress,
            imported: meta.imported || 0,
            updated: meta.updated || 0,
            lastStarted: meta.lastStarted,
            lastSuccess: meta.lastSuccess,
            wheels: importStatus.wheels || null, // last wheel import from this feed
        });
    } catch (err) {
        res.status(500).json({ error: "Failed to fetch import status" });
    }
}

/**
 * Pass 1 (streaming, keeps only a Set of keys): which products have a
 * reifen.com car-tyre row. Only those groups ever become products
 * (isCarTyreGroup), so pass 2 keeps just their rows in memory instead of the
 * whole feed. The mixed tyre + wheel feed is far bigger than the old tyre
 * feed and the full in-memory copy pushed awin-cron over its PM2 memory
 * limit ("Stale import lock released (process gone)").
 */
export function collectCarTyreKeys(filePath, separator, otherShops = null) {
    return new Promise((resolve, reject) => {
        const keys = new Set();
        fs.createReadStream(filePath)
            .pipe(csv({ separator }))
            .on("data", (row) => {
                if (isReifenComRow(row) && isValidSecondCategory(row) && isValidThirdCategory(row)) {
                    const k = getProductKey(row);
                    if (k) keys.add(k);
                }
                if (otherShops && !isWheelRow(row, { dedicatedFeed: false })) {
                    const k = getProductKey(row);
                    if (k) otherShops.add(k, row);
                }
            })
            .on("end", () => resolve(keys))
            .on("error", reject);
    });
}

/** Drop empty columns — AWIN rows carry ~100 columns, most of them empty. */
export function compactRow(row) {
    const out = {};
    for (const k in row) if (row[k] !== "" && row[k] != null) out[k] = row[k];
    return out;
}

/* ---------------- Core Import ---------------- */
const cloudinaryUploadQueue = new Set();

export async function importAWINCsv(filePath) {
    // Fresh counters for every run — the cron calls this repeatedly in one
    // long-lived process, so totals used to add up across runs.
    Object.assign(importStatus, {
        running: true,
        done: false,
        progress: 0,
        imported: 0,
        updated: 0,
        skipped: 0,
        deleted: 0,
        error: null,
        startedAt: new Date(),
        finishedAt: null,
        filename: filePath,
        debugLog: [],
        vendors: [],
        skipReasons: { invalidSecondCategory: 0, missingThirdCategory: 0, missingEAN: 0 },
        reifenCom: { rows: 0, carTyreRows: 0, products: 0, noAwinLink: 0, rejectedCategories: {} },
        wheels: null,
    });
    return new Promise((resolve, reject) => {
        const rows = [];
        // Wheels (Felgen / Kompletträder) from the same mixed feed — collected
        // here, imported into the Wheel collection after the tyres are done.
        const wheelRows = [];
        // every product key in the feed — products missing here get deleted (unchanged rule)
        const feedKeys = new Set();
        // car tyres reifen.com does not sell (IMPORT_OTHER_SHOP_TYRES=1)
        const otherShops = otherShopTyresEnabled() ? createOtherShopCollector() : null;
        let otherKeys = new Set();
        let otherInDb = [];
        const collectWheels = wheelsFromMainImportEnabled();
        const vendorsFound = new Set();
        let rowCount = 0;
        let totalLines = 0;


        // Initialize meta
        countLines(filePath)
            .catch(() => 0)
            .then((lines) => {
                totalLines = lines;
                importStatus.total = lines;
            })
            .then(() => ImportMeta.findOneAndUpdate(
            { source: "AWIN" },
            {
                $set: {
                    isRunning: true,
                    done: false,
                    imported: 0,
                    updated: 0,
                    total: totalLines,
                    lastStarted: new Date(),
                    heartbeatAt: new Date(),
                    progress: 0,
                },
            },
            { upsert: true }
        ))
            .then(async () => {
                otherInDb = await LiveProduct.find({ other_shop_only: true }, { ean: 1 }).lean();
                const carTyreKeys = await collectCarTyreKeys(filePath, detectCsvSeparator(filePath), otherShops);
                if (otherShops) {
                    otherKeys = otherShops.pick(otherShopTyresMax(), new Set(otherInDb.map((p) => normalizeEAN(p.ean))));
                    const st = otherShops.stats();
                    console.log(`[AWIN] tyres not sold by reifen.com: ${st.found} (${st.comparable} at 2+ shops), importing ${otherKeys.size}`);
                }
                return carTyreKeys;
            })
            .then((carTyreKeys) => {
                const csvSeparator = detectCsvSeparator(filePath);
                console.log(`[AWIN] car-tyre products in feed: ${carTyreKeys.size}`);
                const feedMeta = parseAwinFeedMeta(process.env.AWIN_CSV_URL || "");
                console.log(
                    `[AWIN] Import CSV separator="${csvSeparator}" campaign cid=${feedMeta.cid || "n/a"}`
                );

                let sampleAffiliateChecked = false;

                fs.createReadStream(filePath)
                    .pipe(csv({ separator: csvSeparator }))
                    .on("data", (row) => {
                        if (!sampleAffiliateChecked && row["aw_deep_link"]) {
                            sampleAffiliateChecked = true;
                            const affId = extractAwinAffiliateId(row["aw_deep_link"]);
                            if (affId) {
                                console.log(`[AWIN] Sample feed affiliate id (a=): ${affId}`);
                                logAwinTrackingMismatch(affId);
                            }
                        }
                rowCount++;
                if (rowCount % 20000 === 0) heartbeat();
                importStatus.progress = Math.round((rowCount / (importStatus.total || 1)) * 100);

                if (row["merchant_name"]) vendorsFound.add(row["merchant_name"].trim());
                if (collectWheels && isWheelRow(row, { dedicatedFeed: false })) {
                    wheelRows.push(compactRow(row)); // copy: tyre parsing below mutates prices
                    return; // a wheel is never a tyre product
                }
                if (isReifenComRow(row)) {
                    const rc = importStatus.reifenCom;
                    rc.rows++;
                    if (isValidSecondCategory(row) && isValidThirdCategory(row)) rc.carTyreRows++;
                    else {
                        const cat = `${(row["merchant_product_second_category"] || "").trim() || "(empty)"} > ${(row["merchant_product_third_category"] || "").trim() || "(empty)"}`;
                        rc.rejectedCategories[cat] = (rc.rejectedCategories[cat] || 0) + 1;
                    }
                }

                if (!isValidVendor(row)) return;

                const groupKey = getProductKey(row);
                if (!groupKey) {
                    importStatus.skipReasons.missingEAN++;
                    importStatus.skipped++;
                    return;
                }
                feedKeys.add(groupKey);
                // not a car tyre product (no reifen.com car-tyre row) → never imported, don't hold it
                if (!carTyreKeys.has(groupKey) && !otherKeys.has(groupKey)) {
                    importStatus.skipReasons.notCarTyre = (importStatus.skipReasons.notCarTyre || 0) + 1;
                    return;
                }

                row["search_price"] = parseSafeNumber(row["search_price"]);
                row["store_price"] = parseSafeNumber(row["store_price"]);
                row["display_price"] = parseSafeNumber(row["display_price"]);
                row["rrp_price"] = parseSafeNumber(row["rrp_price"]);
                row["base_price_amount"] = parseSafeNumber(row["base_price_amount"]);

                rows.push(row);
            })
            .on("end", async () => {
              try {
                importStatus.vendors = Array.from(vendorsFound).sort();
                const grouped = groupRowsByProductKey(rows);

                const groupKeys = Object.keys(grouped);
                const products_seen = new Set();
                for (let i = 0; i < groupKeys.length; i += BATCH_SIZE) {
                    const batchKeys = groupKeys.slice(i, i + BATCH_SIZE);
                    const products = {};

                    for (const groupKey of batchKeys) {
                        const vendorRows = grouped[groupKey];

                        const otherShopOnly = otherKeys.has(groupKey);
                        if (!otherShopOnly && !isCarTyreGroup(vendorRows)) {
                            importStatus.skipped++;
                            importStatus.debugLog.push(`[SKIP] ${groupKey} - No valid Reifen.com car tyre`);
                            continue;
                        }

                        const vendorRowsFiltered = vendorRows.filter(hasAwinAffiliateLink);
                        if (!vendorRowsFiltered.length) {
                            importStatus.skipped++;
                            continue;
                        }

                        // reifen.com is the default vendor: product info always comes from
                        // its car-tyre row (in stock first, then the lowest price — the same
                        // row that becomes the reifen.com offer).
                        const reifenRows = vendorRowsFiltered
                            .filter((r) => isReifenComRow(r) && isValidSecondCategory(r) && isValidThirdCategory(r))
                            .sort((a, b) =>
                                (parseInStock(a["in_stock"]) ? 0 : 1) - (parseInStock(b["in_stock"]) ? 0 : 1) ||
                                (pickOfferPrice(a) || Infinity) - (pickOfferPrice(b) || Infinity)
                            );
                        if (!otherShopOnly && !reifenRows.length) {
                            // reifen.com row exists but has no AWIN tracking link
                            importStatus.skipped++;
                            importStatus.reifenCom.noAwinLink++;
                            continue;
                        }
                        const masterRow = otherShopOnly ? otherShopMasterRow(vendorRowsFiltered) : reifenRows[0];
                        if (!masterRow) {
                            importStatus.skipped++;
                            continue;
                        }
                        if (!otherShopOnly) importStatus.reifenCom.products++;

                        const vendorPrices = vendorRowsFiltered
                            .map((r) => pickOfferPrice(r))
                            .filter((p) => typeof p === "number" && !isNaN(p) && p > 0);

                        const maxPrice = vendorPrices.length > 0 ? Math.max(...vendorPrices) : 0;

                        const offersRaw = vendorRowsFiltered.map((row) => {
                            const vendorPrice = pickOfferPrice(row);
                            const isValidPrice = typeof vendorPrice === "number" && !isNaN(vendorPrice) && vendorPrice > 0;

                            const savingsAmount = isValidPrice && maxPrice > vendorPrice ? +(maxPrice - vendorPrice).toFixed(2) : 0;
                            const savingsPercent =
                                isValidPrice && maxPrice > vendorPrice && maxPrice > 0
                                    ? `-${Math.round(((maxPrice - vendorPrice) / maxPrice) * 100)}%`
                                    : "0%";

                            const originalAffiliateUrl = row["aw_deep_link"];
                            const cloakUrl = originalAffiliateUrl ? affiliateCloak.encodeAffiliateUrl(originalAffiliateUrl) : null;

                            return {
                                aw_product_id: row["aw_product_id"],
                                vendor: row["merchant_name"],
                                vendor_id: row["merchant_id"],
                                brand_name: row["brand_name"],
                                product_name: row["product_name"],
                                vendor_logo: findLogo("vendors", row["merchant_name"]),
                                price: isValidPrice ? vendorPrice : 0,
                                savings_amount: savingsAmount,
                                savings_percent: savingsPercent,
                                currency: row["currency"],
                                payment_icons: getVendorPaymentIcons(row["merchant_name"]),
                                aw_deep_link: `/go/${row["aw_product_id"]}?from=reifendb`,
                                original_affiliate_url: originalAffiliateUrl,
                                affiliate_product_cloak_url: cloakUrl,
                                delivery_cost: row["delivery_cost"],
                                delivery_time: row["delivery_time"],
                                product_category: row["merchant_product_third_category"],
                                merchant_deep_link: row["merchant_deep_link"],
                                in_stock: parseInStock(row["in_stock"]),
                            };
                        });

                        // One offer per vendor (in-stock first, then lowest price), and
                        // hide vendors without stock when someone else can deliver.
                        const offers = dropOutOfStockWhenAlternatives(dedupeOffers(offersRaw));
                        const tyreLabels = pickTyreLabelFields(vendorRowsFiltered);
                        const reviewFields = pickReviewFields(vendorRowsFiltered);
                        const productDescription = pickDescription(
                            vendorRowsFiltered,
                            masterRow["description"] || ""
                        );
                        const feedImages = collectFeedImages(vendorRowsFiltered, masterRow);
                        const awinImage = pickAwinImageUrl(masterRow, feedImages);
                        const primaryImage = awinImage;

                        const { width, height, diameter } = parseTyreDimensions(masterRow["dimensions"]);
                        const { speedIndex, lastIndex } = extractIndexesFromProductName(masterRow["product_name"]);
                        const prices = offers.map((o) => o.price).filter((p) => p > 0);
                        const cheapest = prices.length ? Math.min(...prices) : 0;
                        const mostExpensive = prices.length ? Math.max(...prices) : 0;
                        const cheapestVendorOffer = offers.find((o) => o.price === cheapest);
                        const savings = getVendorSavings(offers);

                        const ean = groupKey; // EAN, or GTIN/UPC fallback

                        products[groupKey] = {
                            ean,
                            gtin: masterRow["gtin"],
                            upc: masterRow["upc"],
                            aw_product_id: masterRow["aw_product_id"],
                            merchant_product_id: masterRow["merchant_product_id"],
                            product_name: masterRow["product_name"],
                            brand_name: masterRow["brand_name"],
                            brand_logo: findLogo("brands", masterRow["brand_name"]),
                            category_name: masterRow["category_name"],
                            category_id: masterRow["category_id"],
                            product_image: primaryImage,
                            awin_image_url: awinImage,
                            merchant_thumb_url: masterRow["merchant_thumb_url"],
                            aw_thumb_url: masterRow["aw_thumb_url"],
                            large_image: masterRow["large_image"],
                            alternate_image: masterRow["alternate_image"],
                            alternate_image_two: masterRow["alternate_image_two"],
                            alternate_image_three: masterRow["alternate_image_three"],
                            alternate_image_four: masterRow["alternate_image_four"],
                            gallery_images: feedImages,
                            description: productDescription,
                            product_affiliate_url: masterRow["aw_deep_link"],
                            product_url: cheapestVendorOffer
                                ? cheapestVendorOffer.aw_deep_link
                                : `/go/${masterRow["aw_product_id"]}?from=reifendb`,
                            currency: masterRow["currency"],
                            vendor: masterRow["merchant_name"],
                            merchant_deep_link: masterRow["merchant_deep_link"],
                            delivery_time: masterRow["delivery_time"],
                            delivery_cost: cheapestVendorOffer ? cheapestVendorOffer.delivery_cost : masterRow["delivery_cost"],
                            offers,
                            savings_percent: savings.savings_percent,
                            savings_amount: savings.savings_amount,
                            total_offers: offers.length,
                            store_price: parseSafeNumber(masterRow["store_price"]),
                            main_price: pickOfferPrice(masterRow),
                            rrp_price: parseSafeNumber(masterRow["rrp_price"]),
                            search_price: cheapest,
                            cheapest_offer: cheapest,
                            expensive_offer: mostExpensive,
                            payment_methods: cheapestVendorOffer ? cheapestVendorOffer.payment_icons : [],
                            cheapest_vendor: cheapestVendorOffer
                                ? {
                                    aw_product_id: cheapestVendorOffer.aw_product_id,
                                    vendor_id: cheapestVendorOffer.vendor_id,
                                    vendor: cheapestVendorOffer.vendor,
                                    vendor_logo: cheapestVendorOffer.vendor_logo,
                                    price: cheapestVendorOffer.price,
                                    aw_deep_link: cheapestVendorOffer.aw_deep_link,
                                    payment_icons: cheapestVendorOffer.payment_icons,
                                    delivery_cost: cheapestVendorOffer.delivery_cost,
                                    original_affiliate_url: cheapestVendorOffer.original_affiliate_url,
                                    affiliate_product_cloak_url: cheapestVendorOffer.original_affiliate_url
                                        ? affiliateCloak.encodeAffiliateUrl(cheapestVendorOffer.original_affiliate_url)
                                        : null,
                                }
                                : null,
                            colour: masterRow["colour"],
                            product_short_description: masterRow["product_short_description"],
                            specifications: masterRow["specifications"],
                            condition: masterRow["condition"],
                            product_model: masterRow["product_model"],
                            dimensions: masterRow["dimensions"],
                            keywords: masterRow["keywords"],
                            promotional_text: masterRow["promotional_text"],
                            product_type: masterRow["product_type"],
                            commission_group: masterRow["commission_group"],
                            merchant_product_category_path: masterRow["merchant_product_category_path"],
                            merchant_product_second_category: masterRow["merchant_product_second_category"],
                            merchant_product_third_category: masterRow["merchant_product_third_category"],
                            last_updated: masterRow["last_updated"],
                            in_stock: masterRow["in_stock"] === "1" || masterRow["in_stock"] === 1 || masterRow["in_stock"] === 1.0,
                            stock_quantity: masterRow["stock_quantity"],
                            noise_class: tyreLabels.noise_class,
                            wet_grip: tyreLabels.wet_grip,
                            fuel_class: tyreLabels.fuel_class,
                            average_rating: reviewFields.average_rating,
                            review_count: reviewFields.review_count,
                            reviews: reviewFields.reviews,
                            rating: reviewFields.rating,
                            model_number: masterRow["model_number"],
                            isbn: masterRow["isbn"],
                            parent_product_id: masterRow["parent_product_id"],
                            product_GTIN: masterRow["product_GTIN"] || masterRow["gtin"],
                            basket_link: masterRow["basket_link"],
                            custom_1: masterRow["custom_1"],
                            custom_2: masterRow["custom_2"],
                            custom_3: masterRow["custom_3"],
                            custom_4: masterRow["custom_4"],
                            custom_5: masterRow["custom_5"],
                            custom_6: masterRow["custom_6"],
                            custom_7: masterRow["custom_7"],
                            custom_8: masterRow["custom_8"],
                            custom_9: masterRow["custom_9"],
                            saving: masterRow["saving"],
                            base_price: masterRow["base_price"],
                            base_price_amount: masterRow["base_price_amount"],
                            base_price_text: masterRow["base_price_text"],
                            product_price_old: masterRow["product_price_old"],
                            delivery_restrictions: masterRow["delivery_restrictions"],
                            delivery_weight: masterRow["delivery_weight"],
                            warranty: masterRow["warranty"],
                            terms_of_contract: masterRow["terms_of_contract"],
                            valid_from: masterRow["valid_from"],
                            valid_to: masterRow["valid_to"],
                            is_for_sale: masterRow["is_for_sale"],
                            web_offer: masterRow["web_offer"],
                            pre_order: masterRow["pre_order"],
                            stock_status: masterRow["stock_status"],
                            size_stock_status: masterRow["size_stock_status"],
                            size_stock_amount: masterRow["size_stock_amount"],
                            number_available: masterRow["number_available"],
                            mpn: masterRow["mpn"],
                            width,
                            height,
                            diameter,
                            speedIndex,
                            lastIndex,
                            last_imported_at: new Date(),
                            group_key: groupKey,
                            other_shop_only: otherShopOnly,

                            // ✅ NEW: inline slug creation (EAN appended for uniqueness)
                            slug: buildProductSlug(masterRow["brand_name"], masterRow["product_name"], ean),
                        };
                        products_seen.add(groupKey);
                    }

                    const csvEanList = Object.keys(products);
                    const allDbProducts = await LiveProduct.find({ ean: { $in: csvEanList } }).lean();
                    const dbEanToProduct = {};
                    allDbProducts.forEach((prod) => {
                        if (prod.ean) dbEanToProduct[normalizeEAN(prod.ean)] = prod;
                    });

                    const bulkOps = [];
                    const touched = []; // inserted/updated → price history snapshot

                    for (const ean of csvEanList) {
                        const newProd = products[ean];
                        const existing = dbEanToProduct[ean];

                        // Keep existing cloak tokens when the AWIN link is unchanged, so
                        // product links stay stable between runs.
                        if (existing?.offers?.length) {
                            const tokenByUrl = new Map(
                                existing.offers
                                    .filter((o) => o.original_affiliate_url && o.affiliate_product_cloak_url)
                                    .map((o) => [o.original_affiliate_url, o.affiliate_product_cloak_url])
                            );
                            for (const o of newProd.offers) {
                                const t = tokenByUrl.get(o.original_affiliate_url);
                                if (t) o.affiliate_product_cloak_url = t;
                            }
                        }

                        // Same price/best-vendor logic as every other price job.
                        Object.assign(newProd, computeOfferStats(newProd.offers));
                        newProd.import_hash = feedFingerprint(newProd);

                        // Keep a fresh reifen.com live price (syncReifenComPrices) instead of
                        // reverting it to the older AWIN feed price. The hash above stays
                        // feed-only, so feed changes are still detected.
                        // Same for other shops: a fresh price read from the shop's own page
                        // (refreshPricesFromMerchants, every 5 h) stays until it goes stale.
                        // A newer feed row must not put the old feed price back.
                        if (existing?.offers?.length) {
                            const keptReifen = keepLiveReifenPrice(existing.offers, newProd.offers);
                            const keptShops = keepMerchantPrices(existing.offers, newProd.offers);
                            if (keptReifen || keptShops) Object.assign(newProd, computeOfferStats(newProd.offers));
                        }

                        // ✅ Ensure slug exists for both insert and update paths
                        if (existing?.slug) {
                            newProd.slug = existing.slug; // keep existing slug for SEO stability
                        } else if (!newProd.slug) {
                            newProd.slug = buildProductSlug(newProd.brand_name, newProd.product_name, newProd.ean);
                        }

                        if (existing) {
                            // awinImage only exists in the grouping loop above; use the value
                            // stored on newProd (was a ReferenceError that aborted every import
                            // as soon as it reached an existing product).
                            const feedAwin = newProd.awin_image_url || existing.awin_image_url || "";
                            newProd.awin_image_url = feedAwin;
                            if (isLocalProductImagePath(existing.product_image)) {
                                newProd.product_image = existing.product_image;
                            } else {
                                newProd.product_image = feedAwin || existing.product_image;
                            }

                            // Keep scraped reviews / EU label when CSV row is empty
                            if (!(newProd.average_rating > 0) && existing.average_rating > 0) {
                                newProd.average_rating = existing.average_rating;
                                newProd.rating = existing.rating || existing.average_rating;
                                newProd.review_count = existing.review_count || newProd.review_count;
                                newProd.reviews = existing.reviews || newProd.reviews;
                            }
                            if (!newProd.fuel_class && existing.fuel_class) {
                                newProd.fuel_class = existing.fuel_class;
                                newProd.wet_grip = existing.wet_grip || newProd.wet_grip;
                                newProd.noise_class = existing.noise_class || newProd.noise_class;
                            }
                            if (existing.tyre_label_info && !newProd.tyre_label_info) {
                                newProd.tyre_label_info = existing.tyre_label_info;
                            }
                            if (Array.isArray(existing.gallery_images) && existing.gallery_images.length) {
                                // keep the scraped gallery, add what the feed has now (a new feed may have more image columns)
                                newProd.gallery_images = [...new Set([...existing.gallery_images, ...(newProd.gallery_images || [])])].slice(0, 16);
                            }
                            if (!newProd.description && existing.description) {
                                newProd.description = existing.description;
                            }
                        }

                        if (!existing) {
                            importStatus.imported++;
                            newProd.price_trend = nextPriceTrend(null, newProd.cheapest_offer);
                            touched.push(newProd);
                            bulkOps.push({ insertOne: { document: newProd } });
                            if (importStatus.debugLog.length < DEBUG_LOG_MAX) importStatus.debugLog.push(`[INSERT] ${ean}`);
                            if (String(newProd.product_image || "").includes("reifen.com")) {
                                cloudinaryUploadQueue.add(ean);
                            }
                        } else {
                            // also update once when the product has no price trend yet
                            if (existing.import_hash !== newProd.import_hash || !existing.price_trend?.points?.length) {
                                importStatus.updated++;
                                newProd.price_trend = nextPriceTrend(existing.price_trend, newProd.cheapest_offer);
                                touched.push(newProd);
                                bulkOps.push({
                                    updateOne: {
                                        filter: { _id: existing._id },
                                        update: { $set: newProd }, // includes slug
                                    },
                                });
                                if (importStatus.debugLog.length < DEBUG_LOG_MAX) {
                                    const reasons = findChangedFields(existing, newProd);
                                    if (hasNewVendorId(existing.offers || [], newProd.offers)) reasons.push("new_vendor_id");
                                    importStatus.debugLog.push(`[UPDATE] ${ean} - Reasons: ${reasons.join(", ") || "offers"}`);
                                }
                            } else {
                                importStatus.skipped++;
                            }
                        }
                    }

                    if (bulkOps.length) await LiveProduct.bulkWrite(bulkOps, { ordered: false });
                    if (touched.length) await recordPriceSnapshots(touched);
                    // One progress write per batch (was one awaited write per product).
                    await ImportMeta.updateOne(
                        { source: "AWIN" },
                        {
                            $set: {
                                imported: importStatus.imported,
                                updated: importStatus.updated,
                                skipped: importStatus.skipped,
                                progress: Math.round(((i + batchKeys.length) / Math.max(1, groupKeys.length)) * 100),
                                heartbeatAt: new Date(),
                            },
                        }
                    );
                }

                // Delete products that are no longer in the feed — but never on a
                // truncated/failed download, which would wipe the catalogue.
                const csvEanSet = feedKeys;
                const allDbEans = (await LiveProduct.find({}, { ean: 1 }).lean()).map((p) => normalizeEAN(p.ean)).filter(Boolean);
                const toDeleteEans = allDbEans.filter((dbEan) => !csvEanSet.has(dbEan));
                const maxDeleteRatio = Number(process.env.AWIN_MAX_DELETE_RATIO || 0.3);
                const deleteRatio = allDbEans.length ? toDeleteEans.length / allDbEans.length : 0;
                if (toDeleteEans.length > 0 && deleteRatio > maxDeleteRatio) {
                    importStatus.deleted = 0;
                    console.warn(
                        `[AWIN] Refusing to delete ${toDeleteEans.length}/${allDbEans.length} products ` +
                        `(${Math.round(deleteRatio * 100)}% > ${Math.round(maxDeleteRatio * 100)}%). ` +
                        "Feed looks incomplete — check the download. Set AWIN_MAX_DELETE_RATIO to override."
                    );
                } else if (toDeleteEans.length > 0) {
                    const deleted = await LiveProduct.deleteMany({ ean: { $in: toDeleteEans } });
                    importStatus.deleted = deleted.deletedCount || 0;
                } else {
                    importStatus.deleted = 0;
                }

                // Tyres from other shops that this run did not pick (switched off, over the
                // limit, sold out everywhere): remove them, their prices would go stale.
                // Skipped when the feed looked incomplete, like the deletion above.
                if (deleteRatio <= maxDeleteRatio) {
                    const dropped = otherInDb.map((p) => p.ean).filter((ean) => {
                        const key = normalizeEAN(ean);
                        return csvEanSet.has(key) && !products_seen.has(key);
                    });
                    if (dropped.length) {
                        const r = await LiveProduct.deleteMany({ ean: { $in: dropped }, other_shop_only: true });
                        importStatus.deleted += r.deletedCount || 0;
                    }
                }

                importStatus.done = true;
                importStatus.finishedAt = new Date();
                importStatus.progress = 100;

                console.log(
                    `✅ Import Summary: New: ${importStatus.imported}, Updated: ${importStatus.updated}, Skipped: ${importStatus.skipped}, Deleted: ${importStatus.deleted}`
                );
                const rc = importStatus.reifenCom;
                console.log(
                    `[reifen.com] feed rows: ${rc.rows}, car-tyre rows: ${rc.carTyreRows}, products: ${rc.products}, without AWIN link: ${rc.noAwinLink}`
                );
                const rejected = Object.entries(rc.rejectedCategories).sort((a, b) => b[1] - a[1]).slice(0, 10);
                if (rejected.length) {
                    console.log("[reifen.com] rows NOT imported as car tyres (category → rows):");
                    for (const [cat, n] of rejected) console.log(`   ${n}\t${cat}`);
                }


                await ImportMeta.findOneAndUpdate(
                    { source: "AWIN" },
                    {
                        $set: {
                            isRunning: false,
                            done: true,
                            lastSuccess: new Date(),
                            progress: 100,
                            deleted: importStatus.deleted || 0,
                            skipped: importStatus.skipped || 0,
                            stats: buildCoverageStats(grouped, products_seen),
                            reifenCom: {
                                ...importStatus.reifenCom,
                                // array, not an object: category names can contain "."
                                rejectedCategories: Object.entries(importStatus.reifenCom.rejectedCategories)
                                    .sort((a, b) => b[1] - a[1]).slice(0, 20)
                                    .map(([category, rows]) => ({ category, rows })),
                            },
                        },
                    }
                );

                // Wheels last, isolated: a wheel problem can never undo or block the tyre import.
                if (collectWheels) {
                    try {
                        importStatus.wheels = await importWheelsFromRows(wheelRows, { source: "main-feed" });
                    } catch (err) {
                        importStatus.wheels = { error: err?.message || String(err), rows: wheelRows.length };
                        console.error("[WHEELS] import from main feed failed:", err?.message || err);
                    }
                }

                resolve();
              } catch (err) {
                // Never leave isRunning=true behind — that froze the cron.
                importStatus.error = err?.message || String(err);
                await ImportMeta.updateOne(
                    { source: "AWIN" },
                    { $set: { isRunning: false, done: false, lastError: importStatus.error, lastErrorAt: new Date() } }
                ).catch(console.error);
                reject(err);
              }
            })
            .on("error", (err) => {
                importStatus.error = err.message;
                ImportMeta.updateOne(
                    { source: "AWIN" },
                    { $set: { isRunning: false, done: false } }
                ).catch(console.error);
                reject(err);
            });
            })
            .catch((err) => {
                console.error("[AWIN] Failed to initialize import:", err);
                reject(err);
            });
    });
}

export function getVendorsFromLastImport(req, res) {
    res.json({ vendors: importStatus.vendors });
}
 
export async function getVendorsFromDatabase(req, res) {
    const products = await LiveProduct.find({}, { offers: 1 }).lean();
    const vendors = new Set();
    for (const prod of products) {
        (prod.offers || []).forEach((offer) => {
            if (offer.vendor) vendors.add(offer.vendor);
        });
    }
    res.json({ vendors: Array.from(vendors).sort() });
}

export async function waitForImportToFinish() {
    while (importStatus.running) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
    }
}
