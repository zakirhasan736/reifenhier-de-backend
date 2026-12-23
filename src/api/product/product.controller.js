import FeaturedSettings from '../../models/FeaturedSettings.js';
import Product from '../../models/product.js';
import Click from '../../models/click.js';
import AwinTransaction from '../../models/awinTransaction.js';
import { startCsvImportAsync } from "./importAWINCsv.js";
import { modelKey, sizeComparison } from "./productFacts.js";
import { pickCardOffers, pickHighlights } from "../utils/cardOffers.js";

// Same-size peers for the comparison box, cached per size (1 h).
const sizePeerCache = new Map();
async function sizePeers(width, height, diameter) {
    const key = `${width}/${height}/${diameter}`;
    const hit = sizePeerCache.get(key);
    if (hit && Date.now() - hit.at < 3600 * 1000) return hit.rows;
    const rows = await Product.find(
        { width, height, diameter, cheapest_offer: { $gt: 0 } },
        { cheapest_offer: 1, search_price: 1, wet_grip: 1, fuel_class: 1, noise_class: 1, 'tyre_label_info.noise_level_db': 1, merchant_product_third_category: 1 }
    ).limit(2000).lean();
    if (sizePeerCache.size > 3000) sizePeerCache.clear();
    sizePeerCache.set(key, { at: Date.now(), rows });
    return rows;
}



export const productLists = async (req, res) => {
    try {
        const {
            page = 1,
            limit = 12,
            sort,
            order,
            sortField,
            sortOrder,
            minPrice,
            maxPrice,
        } = req.query;

        const toArray = (val) =>
            Array.isArray(val)
                ? val
                : val
                    ? typeof val === 'string'
                        ? val.split(',').filter(Boolean)
                        : [val]
                    : [];

        // -------- Price range (numbers, optional) --------
        const lo =
            minPrice !== undefined && minPrice !== ''
                ? Number(minPrice)
                : undefined;
        const hi =
            maxPrice !== undefined && maxPrice !== ''
                ? Number(maxPrice)
                : undefined;

        // Build base filters
        const filters = {
            ...(req.query.kategorie && {
                merchant_product_third_category: { $in: toArray(req.query.kategorie) },
            }),

            ...(req.query.brand && {
                brand_name: { $in: toArray(req.query.brand) },
            }),
            ...(req.query.width && { width: { $in: toArray(req.query.width) } }),
            ...(req.query.height && { height: { $in: toArray(req.query.height) } }),
            ...(req.query.diameter && { diameter: { $in: toArray(req.query.diameter) } }),
            ...(req.query.speedIndex && { speedIndex: { $in: toArray(req.query.speedIndex) } }),
            ...(req.query.lastIndex && { lastIndex: { $in: toArray(req.query.lastIndex) } }),
            ...(req.query.noise && { noise_class: { $in: toArray(req.query.noise) } }),
            ...(req.query.fuelClass && { fuel_class: { $in: toArray(req.query.fuelClass) } }),
            ...(req.query.wetGrip && { wet_grip: { $in: toArray(req.query.wetGrip) } }),
            // landing pages: only products that currently have a price
            ...(req.query.priced && { cheapest_offer: { $gt: 0 } }),
        };

        // Filters without the price range: used for the slider bounds and
        // histogram, so the slider never shrinks to the current selection.
        const baseFilters = { ...filters };

        // ---- Price range on the "ab" price the cards show ----
        // cheapest_offer (best live offer) when known, else search_price.
        const lo_ = Number.isFinite(lo) ? lo : undefined;
        const hi_ = Number.isFinite(hi) ? hi : undefined;
        if (lo_ !== undefined || hi_ !== undefined) {
            const range = {};
            if (lo_ !== undefined) range.$gte = lo_;
            if (hi_ !== undefined) range.$lte = hi_;
            filters.$or = [
                { cheapest_offer: { $gt: 0, ...range } },
                { cheapest_offer: { $in: [null, 0] }, search_price: { $gt: 0, ...range } },
            ];
        }
        const effectivePrice = {
            $cond: [
                { $gt: [{ $ifNull: ['$cheapest_offer', 0] }, 0] },
                '$cheapest_offer',
                { $ifNull: ['$search_price', { $ifNull: ['$main_price', 0] }] },
            ],
        };

        // -------- Sort mapping --------
        const sortFieldFinal = (sortField || sort || 'createdAt').toString();
        const sortOrderFinal = (sortOrder || order || 'desc').toString();
        // if frontend asks for "price", map to search_price (or main_price fallback)
        // (For perfect fallback sorting, switch to an aggregate with $ifNull)
        const fieldMap = {
            price: 'search_price',
        };
        const mongoSortField = fieldMap[sortFieldFinal] || sortFieldFinal;
        const sortOption = { [mongoSortField]: sortOrderFinal === 'asc' ? 1 : -1 };

        const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);

        // -------- Facets (ignore the current facet filter itself) --------
        const fieldMapFacets = {
            categories: 'merchant_product_third_category',
            brands: 'brand_name',
            widths: 'width',
            heights: 'height',
            diameters: 'diameter',
            speedIndexes: 'speedIndex',
            lastIndexes: 'lastIndex',
            noises: 'noise_class',
            fuelClasses: 'fuel_class',
            wetGrips: 'wet_grip',
        };

        const facetStage = {};
        for (const [facetName, field] of Object.entries(fieldMapFacets)) {
            const filterCopy = { ...filters };
            // Remove only the exact field (not price filters)
            if (filterCopy[field]) delete filterCopy[field];
            facetStage[facetName] = [
                { $match: filterCopy },
                { $project: { [field]: 1 } },
                { $group: { _id: `$${field}`, count: { $sum: 1 } } },
                { $project: { name: '$_id', count: 1, _id: 0 } },
            ];
        }

        // Price bounds for the slider: all other filters, NOT the price range
        facetStage.prices = [
            { $match: baseFilters },
            { $project: { p: effectivePrice } },
            { $match: { p: { $gt: 0 } } },
            { $group: { _id: null, min: { $min: '$p' }, max: { $max: '$p' } } },
        ];

        // -------- Main query ----------
        // NOTE: Keep price fields numeric in response; format on the frontend
        const [productsRaw, total, agg] = await Promise.all([
            Product.find(filters)
                .sort(sortOption)
                .skip(skip)
                .limit(parseInt(limit, 10))
                .select({
                    brand_logo: 1,
                    fuel_class: 1,
                    related_cheaper: 1,
                    slug: 1,
                    in_stock: 1,
                    product_image: 1,
                    awin_image_url: 1,
                    merchant_thumb_url: 1,
                    wet_grip: 1,
                    noise_class: 1,
                    dimensions: 1,
                    merchant_product_third_category: 1,
                    product_url: 1,
                    product_name: 1,
                    brand_name: 1,
                    search_price: 1,
                    main_price: 1,
                    merchant_product_category_path: 1,
                    merchant_product_second_category: 1,
                    cheapest_offer: 1,
                    expensive_offer: 1,
                    speedIndex: 1,
                    lastIndex: 1,
                    width: 1,
                    height: 1,
                    diameter: 1,
                    ean: 1,
                    savings_percent: 1,
                    total_offers: 1,
                    average_rating: 1,
                    review_count: 1,
                    merchant_image_url: 1,
                    tyre_label_info: 1,
                    cheapest_vendor: 1,
                    offers: 1,
                    price_trend: 1,
                })
                .lean(),
            Product.countDocuments(filters),
            Product.aggregate([{ $facet: facetStage }], { allowDiskUse: true }),
        ]);
                // Keep money fields numeric for clients/SEO (format in the UI).
                const products = await Promise.all(productsRaw.map(async (product) => {
                    const stats = liveOfferStats(product.offers);
                    return {
                    ...product,
                    cheapest_offer: stats.cheapest || toNumericPrice(product.cheapest_offer),
                    expensive_offer: stats.expensive || toNumericPrice(product.expensive_offer),
                    search_price: stats.cheapest || toNumericPrice(product.search_price),
                    main_price: toNumericPrice(product.main_price),
                    offers: pickCardOffers(stats.sorted, { seed: product._id }),
                    savings_percent: stats.savings_percent || product.savings_percent || "0%",
                    total_offers: stats.sorted.length || Number(product.total_offers) || 0,
                    cheapest_vendor: stats.cheapestOffer
                        ? { ...(product.cheapest_vendor || {}), ...stats.cheapestOffer, price: stats.cheapest }
                        : product.cheapest_vendor,
                    zum_angebot_url: stats.cheapestOffer?.aw_deep_link || "",
                    vendor_name: stats.cheapestOffer?.vendor || "",
                    vendor_logo: stats.cheapestOffer?.vendor_logo || "",
                    };
                }));

        const result = agg[0] || {};
        const priceData = result.prices?.[0] || { min: 0, max: 0 };

        // Price histogram (equal-width bins) for the slider, first page only
        let priceHistogram;
        const pMin = Math.floor(Number(priceData.min) || 0);
        const pMax = Math.ceil(Number(priceData.max) || 0);
        if (req.query.includeFilters && pMax > pMin) {
            const BINS = 24;
            const step = (pMax - pMin) / BINS;
            const boundaries = Array.from({ length: BINS }, (_, i) => Math.round((pMin + i * step) * 100) / 100);
            boundaries.push(pMax + 0.01);
            try {
                const buckets = await Product.aggregate([
                    { $match: baseFilters },
                    { $project: { p: effectivePrice } },
                    { $match: { p: { $gt: 0 } } },
                    { $bucket: { groupBy: '$p', boundaries, default: 'other', output: { count: { $sum: 1 } } } },
                ]);
                const counts = new Array(BINS).fill(0);
                for (const b of buckets) {
                    const i = boundaries.indexOf(b._id);
                    if (i >= 0 && i < BINS) counts[i] = b.count;
                }
                priceHistogram = { min: pMin, max: pMax, bins: counts };
            } catch {
                priceHistogram = undefined;
            }
        }

        // IMPORTANT: return numbers, do NOT stringify them here
        // If you must format, do it in React UI.
        return res.status(200).json({
            total,
            products,
            minPrices: Number(priceData.min) || 0,
            maxPrices: Number(priceData.max) || 0,
            ...(priceHistogram && { priceHistogram }),
            filterGroups: {
                kategories: result.categories || [],
                brands: result.brands || [],
                widths: result.widths || [],
                heights: result.heights || [],
                diameters: result.diameters || [],
                speedIndexes: result.speedIndexes || [],
                lastIndexes: result.lastIndexes || [],
                noises: result.noises || [],
                fuelClasses: result.fuelClasses || [],
                wetGrips: result.wetGrips || [],
            },
        });
    } catch (err) {
        console.error('Error in productLists:', err);
        return res.status(500).json({ message: 'Server error' });
    }
};

/**
 * Lightweight sitemap feed — slug + updatedAt only (no facets/offers).
 * Supports 50k+ catalogs via page/limit chunks.
 */
export const productSitemapSlugs = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
        const limit = Math.min(
            50000,
            Math.max(1, parseInt(String(req.query.limit || '10000'), 10) || 10000)
        );
        const skip = (page - 1) * limit;

        // Only products the frontend lets Google index (see isThinProduct in
        // the frontend's productMeta.ts): brand + name + a positive price.
        // Listing noindex pages in the sitemap triggers "Submitted URL marked
        // noindex" in Search Console and wastes crawl budget.
        const filter = {
            slug: { $exists: true, $nin: [null, ''] },
            brand_name: { $exists: true, $nin: [null, ''] },
            product_name: { $exists: true, $nin: [null, ''] },
            $or: [
                { cheapest_offer: { $gt: 0 } },
                { search_price: { $gt: 0 } },
                { 'offers.price': { $gt: 0 } },
            ],
        };

        // Indexing focus: ~33k product pages sit in "Crawled - currently not
        // indexed" because thousands of size variants look alike to Google.
        // Pages that compare 2+ shops are the ones with unique value, so the
        // sitemap lists those only. Single-shop pages stay live, linked and
        // indexable — they're just not pushed. SITEMAP_MIN_OFFERS=1 restores
        // the previous behaviour.
        const minOffers = Math.max(
            1,
            parseInt(String(process.env.SITEMAP_MIN_OFFERS || '2'), 10) || 2
        );
        if (minOffers > 1) {
            filter.$expr = {
                $gte: [
                    {
                        $size: {
                            $filter: {
                                input: { $ifNull: ['$offers', []] },
                                as: 'o',
                                cond: { $gt: ['$$o.price', 0] },
                            },
                        },
                    },
                    minOffers,
                ],
            };
        }

        const [total, products] = await Promise.all([
            Product.countDocuments(filter),
            Product.find(filter)
                .sort({ _id: 1 })
                .skip(skip)
                .limit(limit)
                .select('slug updatedAt product_image awin_image_url')
                .lean(),
        ]);

        return res.status(200).json({
            total,
            page,
            limit,
            pages: Math.max(1, Math.ceil(total / limit)),
            products: products.map((p) => ({
                slug: p.slug,
                updatedAt: p.updatedAt || null,
                // for the image sitemap (Google Images)
                image: (Array.isArray(p.product_image) ? p.product_image[0] : p.product_image) || p.awin_image_url || null,
            })),
        });
    } catch (err) {
        console.error('Error in productSitemapSlugs:', err);
        return res.status(500).json({ message: 'Server error' });
    }
};

// ========================================
const relatedProductsCache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 300;

function pruneRelatedCache() {
    const now = Date.now();
    for (const [key, entry] of relatedProductsCache) {
        if (now - entry.timestamp > CACHE_TTL_MS) relatedProductsCache.delete(key);
    }
    while (relatedProductsCache.size > CACHE_MAX) {
        const oldest = relatedProductsCache.keys().next().value;
        relatedProductsCache.delete(oldest);
    }
}

const getCachedRelatedProducts = (key) => {
    const entry = relatedProductsCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
        relatedProductsCache.delete(key);
        return null;
    }
    return entry.data;
};

const setCachedRelatedProducts = (key, data) => {
    relatedProductsCache.delete(key);
    relatedProductsCache.set(key, { data, timestamp: Date.now() });
    pruneRelatedCache();
};
// --- UTIL: Price formatting ---
function formatPrice(value) {
    if (typeof value === "number") return value.toFixed(2).replace(".", ",");
    if (!value || value === "-") return "0,00";
    const n = parseFloat(value);
    if (!isNaN(n)) return n.toFixed(2).replace(".", ",");
    return "0,00";
}

function toNumericPrice(value) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
    if (value == null || value === "" || value === "-") return 0;
    const normalized = String(value)
        .trim()
        .replace(/\s/g, "")
        .replace(/\.(?=\d{3}(\D|$))/g, "")
        .replace(",", ".")
        .replace(/[^\d.]/g, "");
    const n = Number(normalized);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

function sortOffersByPrice(offers = []) {
    // In-stock vendors first, then cheapest — same order as the import.
    return [...offers].sort(
        (a, b) =>
            Number(a?.in_stock === false) - Number(b?.in_stock === false) ||
            toNumericPrice(a?.price) - toNumericPrice(b?.price)
    );
}

function liveOfferStats(offers = []) {
    const sorted = sortOffersByPrice(offers)
        .map((o) => ({
        ...o,
        price: toNumericPrice(o.price),
    })).filter((o) => o.price > 0);
    const prices = sorted.map((o) => o.price);
    // "Best price" = first offer after sorting (cheapest vendor that delivers)
    const cheapestOffer = sorted[0] || null;
    const cheapest = cheapestOffer ? cheapestOffer.price : 0;
    const expensive = prices.length ? Math.max(...prices) : 0;
    const savings_percent =
        expensive > cheapest && cheapest > 0
            ? `-${Math.round(((expensive - cheapest) / expensive) * 100)}%`
            : "0%";
    return { sorted, cheapest, expensive, cheapestOffer, savings_percent };
}

export const getProductDetails = async (req, res) => {
    const { slug } = req.params;

    // Helpers
    const parseTyreDimensions = (dim) => {
        if (!dim) return { width: '', height: '', diameter: '' };
        const match =
            dim.match(/^(\d+)[ /-](\d+)[ /-]R\s?(\d+)$/i) ||
            dim.match(/^(\d+)[ /-](\d+)[ /-](\d+)$/i) ||
            dim.match(/^(\d+)\/(\d+)R(\d+)$/i) ||
            dim.match(/^(\d+)\/(\d+)\/?R?(\d+)$/i);
        if (match) return { width: match[1], height: match[2], diameter: match[3] };

        const rMatch = dim.match(/R\s?(\d+)/i);
        const parts = dim.match(/\d+/g) || [];
        return {
            width: parts[0] || '',
            height: parts[1] || '',
            diameter: rMatch ? rMatch[1] : parts[2] || '',
        };
    };

    const extractIndexesFromProductName = (productName) => {
        const matches = productName.match(/\b(\d{2,3})([A-Z]{1,2})\b/g) || [];
        const rIdx = productName.search(/\bR\d+\b/i);
        if (rIdx === -1) return { lastIndex: '', speedIndex: '' };
        const tail = productName.substring(rIdx + 2);
        const idxMatch = tail.match(/\b(\d{2,3})([A-Z]{1,2})\b/);
        if (idxMatch) return { lastIndex: idxMatch[1], speedIndex: idxMatch[2] };

        if (matches.length > 0) {
            const m = matches[0].match(/(\d{2,3})([A-Z]{1,2})/);
            if (m) return { lastIndex: m[1], speedIndex: m[2] };
        }
        return { lastIndex: '', speedIndex: '' };
    };

    try {
        const product = await Product.findOne({ slug }).lean();
        if (!product) {
            return res.status(404).json({ message: "Product not found" });
        }

        const offerStats = liveOfferStats(product.offers);
        const formattedProduct = {
            ...product,
            search_price: offerStats.cheapest || toNumericPrice(product.search_price),
            main_price: toNumericPrice(product.main_price),
            cheapest_offer: offerStats.cheapest || toNumericPrice(product.cheapest_offer),
            expensive_offer: offerStats.expensive || toNumericPrice(product.expensive_offer),
            savings_percent: offerStats.savings_percent || product.savings_percent || "0%",
            offers: offerStats.sorted,
            total_offers: offerStats.sorted.length,
            highlight_offers: pickHighlights(offerStats.sorted, { seed: product._id }),
            cheapest_vendor: offerStats.cheapestOffer
                ? { ...(product.cheapest_vendor || {}), ...offerStats.cheapestOffer, price: offerStats.cheapest }
                : product.cheapest_vendor,
        };

        const { width, height, diameter } = parseTyreDimensions(product.dimensions || '');
        const { lastIndex, speedIndex } = extractIndexesFromProductName(product.product_name || '');

        // Same size + brand, other load/speed indexes (e.g. 99V vs 91H)
        const productWidth = String(product.width || width || '');
        const productHeight = String(product.height || height || '');
        const productDiameter = String(product.diameter || diameter || '');
        const currentIndexKey = `${product.lastIndex || lastIndex || ''}${product.speedIndex || speedIndex || ''}`;
        let indexVariants = [];
        let sizeFacts = null;
        const myModel = modelKey(product.product_name, product.brand_name);

        if (productWidth && productHeight && productDiameter) {
            try {
                sizeFacts = sizeComparison(product, await sizePeers(productWidth, productHeight, productDiameter));
            } catch {
                sizeFacts = null;
            }
        }

        if (product.brand_name && productWidth && productHeight && productDiameter) {
            const variants = await Product.find(
                {
                    _id: { $ne: product._id },
                    brand_name: product.brand_name,
                    width: productWidth,
                    height: productHeight,
                    diameter: productDiameter,
                },
                {
                    slug: 1,
                    lastIndex: 1,
                    speedIndex: 1,
                    cheapest_offer: 1,
                    search_price: 1,
                    product_name: 1,
                }
            )
                .sort({ cheapest_offer: 1 })
                .limit(80)
                .lean();

            const seen = new Map();
            for (const v of variants) {
                // Only the SAME model in another load/speed index — other models of
                // the brand in this size are not "index variants".
                if (!myModel || modelKey(v.product_name, product.brand_name) !== myModel) continue;
                const key = `${v.lastIndex || ''}${v.speedIndex || ''}`;
                if (!key.trim() || key === currentIndexKey) continue;
                const price = Number(v.cheapest_offer || v.search_price || 0);
                const prev = seen.get(key);
                if (!prev || (price > 0 && price < prev.price)) {
                    seen.set(key, {
                        slug: v.slug,
                        lastIndex: v.lastIndex || '',
                        speedIndex: v.speedIndex || '',
                        price,
                        label: key,
                        product_name: v.product_name,
                        cheapest_offer: formatPrice(price),
                    });
                }
            }
            indexVariants = Array.from(seen.values())
                .sort((a, b) => a.price - b.price)
                .slice(0, 10);
        }

        // Try cache first
        const cacheKey = `related:${product._id}`;
        const cached = getCachedRelatedProducts?.(cacheKey);
        if (cached) {
            const formattedRelated = cached.map(p => {
                const stats = liveOfferStats(p.offers);
                return {
                ...p,
                search_price: stats.cheapest || toNumericPrice(p.search_price),
                cheapest_offer: stats.cheapest || toNumericPrice(p.cheapest_offer),
                expensive_offer: stats.expensive || toNumericPrice(p.expensive_offer),
                savings_percent: stats.savings_percent || p.savings_percent || "0%",
                offers: pickCardOffers(stats.sorted, { seed: p._id }),
                total_offers: stats.sorted.length,
                };
            });
            return res.status(200).json({
                product: formattedProduct,
                relatedProducts: formattedRelated,
                indexVariants,
                sizeFacts,
            });
        }

        const baseMatch = {
            merchant_product_third_category: product.merchant_product_third_category,
            product_category: product.product_category,
            _id: { $ne: product._id }
        };

        const hasSize = [productWidth, productHeight, productDiameter].every(value => /^\d+$/.test(value));
        const finalMatch = {
            ...baseMatch,
            ...(hasSize ? {
                $or: [
                    { width: productWidth, height: productHeight, diameter: productDiameter },
                    {
                        dimensions: new RegExp(
                            `^\\s*${productWidth}\\s*[/-]\\s*${productHeight}(?:\\s*[/-]\\s*Z?R?\\s*|\\s*Z?R\\s*|\\s+)${productDiameter}C?\\s*$`,
                            'i',
                        ),
                    }
                ],
            } : {}),
        };

        const related = hasSize ? await Product.aggregate([
            { $match: finalMatch },
            {
                $project: {
                    brand_name: 1,
                    slug: 1,
                    product_image: 1,
                    awin_image_url: 1,
                    merchant_thumb_url: 1,
                    merchant_image_url: 1,
                    brand_logo: 1,
                    product_name: 1,
                    search_price: 1,
                    cheapest_offer: 1,
                    expensive_offer: 1,
                    savings_percent: 1,
                    merchant_product_third_category: 1,
                    in_stock: 1,
                    dimensions: 1,
                    width: 1,
                    height: 1,
                    diameter: 1,
                    lastIndex: 1,
                    speedIndex: 1,
                    fuel_class: 1,
                    wet_grip: 1,
                    noise_class: 1,
                    createdAt: 1,
                    tyre_label_info: 1,
                    offers: 1,
                    price_trend: 1,
                },
            },
            { $sort: { search_price: 1, _id: 1 } },
            { $limit: 80 },
            {
                $group: {
                    _id: "$brand_name",
                    doc: { $first: "$$ROOT" }
                }
            },
            { $replaceRoot: { newRoot: "$doc" } },
            { $sort: { search_price: 1, _id: 1 } },
            { $limit: 10 }
        ], { allowDiskUse: true }) : [];

        const relatedProducts = related.map(p => {
            const stats = liveOfferStats(p.offers);
            return {
            ...p,
            search_price: stats.cheapest || toNumericPrice(p.search_price),
            cheapest_offer: stats.cheapest || toNumericPrice(p.cheapest_offer),
            expensive_offer: stats.expensive || toNumericPrice(p.expensive_offer),
            savings_percent: stats.savings_percent || p.savings_percent || "0%",
            offers: pickCardOffers(stats.sorted, { seed: p._id }),
            total_offers: stats.sorted.length,
            };
        });

        // Cache for future
        // all offers, not the picked ones: pick and shop count are made fresh on every read
        setCachedRelatedProducts?.(cacheKey, related);

        return res.status(200).json({
            product: formattedProduct,
            relatedProducts,
            indexVariants,
            sizeFacts,
        });
    } catch (err) {
        console.error('Error fetching product details:', err);
        return res.status(500).json({ message: 'Server error' });
    }
};


export const getBrandSummary = async (req, res) => {
    try {
        const brandSummary = await Product.aggregate([
            {
                $group: {
                    _id: "$brand_name",
                    brandLogo: { $first: "$brand_logo" },
                    count: { $sum: 1 }
                }
            },
            {
                $project: {
                    _id: 0,
                    brand_name: { $ifNull: ["$_id", "Unknown"] },
                    brandLogo: { $ifNull: ["$brandLogo", ""] },
                    count: 1
                }
            },
            {
                $sort: { count: -1 } // Optional: sort by product count descending
            }
        ]);

        res.status(200).json({
            message: "Brand summary with product counts",
            brands: brandSummary,
        });
    } catch (error) {
        console.error("Error fetching brand summary:", error);
        res.status(500).json({
            message: "Server error",
            error: error.message || String(error),
        });
    }
};

 
export const getLatestProducts = async (req, res) => {
    try {
        const result = await Product.aggregate([
            // Sort recent products by createdAt
            { $sort: { createdAt: -1 } },

            // Limit to 500 to keep memory usage reasonable
            { $limit: 500 },

            // Group by unique brand
            {
                $group: {
                    _id: "$brand_name",
                    product: { $first: "$$ROOT" }
                }
            },

            // Limit to 10 unique brand entries
            { $limit: 10 },

            // Project required fields
            {
                $replaceRoot: { newRoot: "$product" }
            },

            {
                $project: {
                    brand_name: 1,
                    slug: 1,
                    brand_logo: 1,
                    product_image: 1,
                    awin_image_url: 1,
                    merchant_thumb_url: 1,
                    merchant_image_url: 1,
                    product_name: 1,
                    in_stock: 1,
                    search_price: 1,
                    merchant_product_third_category: 1,
                    product_url: 1,
                    fuel_class: 1,
                    wet_grip: 1,
                    noise_class: 1,
                    dimensions: 1,
                    average_rating: 1,
                    review_count: 1,
                    cheapest_offer: 1,
                    expensive_offer: 1,
                    savings_percent: 1,
                    total_offers: 1,
                    offers: 1,
                    price_trend: 1,
                    tyre_label_info: 1,
                    width: 1,
                    height: 1,
                    diameter: 1,
                    speedIndex: 1,
                    lastIndex: 1,
                    product_category: 1,
                    related_cheaper: 1,
                }
            }
        ]);

        if (!result.length) {
            return res.status(404).json({ message: "No products found." });
        }
        // Keep money fields numeric — format in the UI.
        const formatted = result.map((p) => {
            const stats = liveOfferStats(p.offers);
            return {
            ...p,
            cheapest_offer: stats.cheapest || toNumericPrice(p.cheapest_offer),
            expensive_offer: stats.expensive || toNumericPrice(p.expensive_offer),
            search_price: stats.cheapest || toNumericPrice(p.search_price),
            savings_percent: stats.savings_percent || p.savings_percent || "0%",
            offers: pickCardOffers(stats.sorted, { seed: p._id }),
            total_offers: stats.sorted.length,
            };
        });

        return res.status(200).json({
            message: "Latest 10 products (fast with facet & related_cheaper)",
            products: formatted
        });
    } catch (error) {
        console.error("Error fetching latest products:", error);
        return res.status(500).json({
            message: "Server error",
            error: error.message || String(error),
        });
    }
};


// export const updateFeaturedSettings = async (req, res) => {
//     try {
//         const { category, section_title, mode, selected_products } = req.body;

//         if (!category || !section_title) {
//             return res
//                 .status(400)
//                 .json({ message: "Category and title are required" });
//         }

//         if (!["default", "custom"].includes(mode)) {
//             return res.status(400).json({ message: "Invalid mode" });
//         }

//         if (mode === "custom" && selected_products?.length > 10) {
//             return res.status(400).json({
//                 message: "You can select maximum 10 products",
//             });
//         }

//         const updateData = {
//             category,
//             section_title,
//             mode,
//             selected_products: mode === "custom" ? selected_products : [],
//         };

//         const updated = await FeaturedSettings.findOneAndUpdate(
//             {},
//             updateData,
//             { upsert: true, new: true }
//         );

//         return res
//             .status(200)
//             .json({ message: "Settings updated", settings: updated });
//     } catch (err) {
//         return res.status(500).json({
//             message: "Failed to update settings",
//             error: err.message,
//         });
//     }
// };


// export const getFeaturedProducts = async (req, res) => {
//     try {
//         const settings = await FeaturedSettings.findOne();

//         const {
//             category = "Winterreifen",
//             max_brands = 10,
//             competitors_per_product = 3,
//             mode = "default",
//             selected_products = [],
//         } = settings || {};

//         // ⭐ CUSTOM MODE → Return ONLY selected products
//         if (mode === "custom" && selected_products.length > 0) {
//             const products = await Product.find({
//                 _id: { $in: selected_products }
//             })
//                 .select(
//                     "brand_logo slug product_image fuel_class wet_grip noise_class dimensions product_name brand_name search_price cheapest_offer expensive_offer offers"
//                 )
//                 .lean();

//             return res.status(200).json({
//                 title: settings?.section_title || "Our recommendation",
//                 category,
//                 products,
//                 mode,
//             });
//         }

//         // ⭐ DEFAULT MODE (AUTO TOP FILTER)
//         const result = await Product.aggregate([
//             {
//                 $match: {
//                     merchant_product_third_category: {
//                         $regex: new RegExp(`^${category}$`, "i"),
//                     },
//                 },
//             },
//             { $sort: { average_rating: -1, createdAt: -1 } },
//             { $limit: 1000 },
//             {
//                 $group: {
//                     _id: "$brand_name",
//                     product: { $first: "$$ROOT" },
//                 },
//             },
//             { $limit: max_brands },
//             { $replaceRoot: { newRoot: "$product" } },
//             {
//                 $project: {
//                     brand_logo: 1,
//                     slug: 1,
//                     fuel_class: 1,
//                     product_image: 1,
//                     awin_image_url: 1,
//                     merchant_thumb_url: 1,
//                     wet_grip: 1,
//                     noise_class: 1,
//                     dimensions: 1,
//                     product_name: 1,
//                     brand_name: 1,
//                     search_price: 1,
//                     cheapest_offer: 1,
//                     expensive_offer: 1,
//                     offers: 1,
//                 },
//             },
//         ]);

//         return res.status(200).json({
//             title: settings?.section_title || "Our recommendation",
//             category,
//             products: result,
//             mode,
//         });
//     } catch (err) {
//         console.error("⚠️ Featured product fetch error:", err);
//         return res.status(500).json({
//             message: "Server error",
//             error: err.message,
//         });
//     }
// };


// // GET ALL PRODUCTS FOR SELECTED SESSION + SEARCH
// export const getProductsBySession = async (req, res) => {
//     try {
//         const { category, search = "" } = req.query;

//         if (!category) {
//             return res.status(400).json({ message: "Category is required" });
//         }

//         const filter = {
//             merchant_product_third_category: {
//                 $regex: new RegExp(`^${category}$`, "i"),
//             },
//         };

//         if (search) {
//             filter.product_name = { $regex: search, $options: "i" };
//         }

//         const products = await Product.find(filter)
//             .select(
//                 "product_name product_image search_price offers in_stock createdAt merchant_product_third_category"
//             )
//             .sort({ createdAt: -1 })
//             .limit(500)
//             .lean();

//         return res.status(200).json(products);
//     } catch (err) {
//         return res.status(500).json({
//             message: "Failed to load products",
//             error: err.message,
//         });
//     }
// };

export const updateFeaturedSettings = async (req, res) => {
    try {
        const { category, section_title } = req.body;
        if (!category || !section_title) {
            return res.status(400).json({ message: 'Category and title are required' });
        }

        const updated = await FeaturedSettings.findOneAndUpdate(
            {},
            { category, section_title },
            { upsert: true, new: true }
        );

        res.status(200).json({ message: 'Settings updated', settings: updated });
    } catch (err) {
        res.status(500).json({ message: 'Failed to update settings', error: err.message });
    }
};

export const getFeaturedProducts = async (req, res) => {
    try {
        const settings = await FeaturedSettings.findOne();
        const category = settings?.category || "Winterreifen";
        const maxBrands = settings?.max_brands || 10;
        const competitorsPerProduct = settings?.competitors_per_product || 3;

        const result = await Product.aggregate([
            // Match category (case-insensitive exact match)
            {
                $match: {
                    merchant_product_third_category: {
                        $regex: new RegExp(`^${category}$`, "i")
                    }
                }
            },

            // Sort by rating, then createdAt
            { $sort: { average_rating: -1, createdAt: -1 } },

            // Limit to reduce memory usage
            { $limit: 1000 },

            // Group by brand to pick the top-rated per brand
            {
                $group: {
                    _id: "$brand_name",
                    product: { $first: "$$ROOT" }
                }
            },

            // Limit to N brands
            { $limit: maxBrands },

            // Flatten product object
            { $replaceRoot: { newRoot: "$product" } },

            // Pick only necessary fields for speed
            {
                $project: {
                    brand_logo: 1,
                    slug: 1,
                    fuel_class: 1,
                    product_image: 1,
                    awin_image_url: 1,
                    merchant_thumb_url: 1,
                    wet_grip: 1,
                    noise_class: 1,
                    dimensions: 1,
                    merchant_product_third_category: 1,
                    product_url: 1,
                    product_name: 1,
                    brand_name: 1,
                    search_price: 1,
                    merchant_product_category_path: 1,
                    merchant_product_second_category: 1,
                    average_rating: 1,
                    review_count: 1,
                    cheapest_offer: 1,
                    expensive_offer: 1,
                    savings_percent: 1,
                    total_offers: 1,
                    offers: 1,
                    price_trend: 1,
                    tyre_label_info: 1,
                    in_stock: 1,
                    width: 1,
                    height: 1,
                    diameter: 1,
                    speedIndex: 1,
                    lastIndex: 1,
                    product_category: 1,
                    related_cheaper: { $slice: ["$related_cheaper", competitorsPerProduct] }
                }
            }
        ]);

        if (!result.length) {
            return res.status(404).json({ message: "No featured products found." });
        }

        // Keep money fields numeric — format in the UI.
        const formatted = result.map((p) => {
            const stats = liveOfferStats(p.offers);
            return {
            ...p,
            cheapest_offer: stats.cheapest || toNumericPrice(p.cheapest_offer),
            expensive_offer: stats.expensive || toNumericPrice(p.expensive_offer),
            search_price: stats.cheapest || toNumericPrice(p.search_price),
            savings_percent: stats.savings_percent || p.savings_percent || "0%",
            offers: pickCardOffers(stats.sorted, { seed: p._id }),
            total_offers: stats.sorted.length,
            };
        });

        return res.status(200).json({
            title: settings?.section_title || "Our recommendation",
            category,
            products: formatted
        });

    } catch (err) {
        console.error("⚠️ Featured product fetch error:", err);
        res.status(500).json({
            message: "Server error",
            error: err.message || String(err),
        });
    }
};
// export const GetFilterTyres = async (req, res) => {
//     try {
//         const {
//             kategorie, // frontend sends ?kategorie=Winter
//             width,
//             height,
//             diameter,
//             lastIndex,
//             wetGrip,
//             fuelClass,
//             noise,
//             brand,
//         } = req.query;

//         const baseQuery = {};

//         if (kategorie) {
//             baseQuery.merchant_product_third_category = Array.isArray(kategorie)
//                 ? { $in: kategorie }
//                 : kategorie;
//         }

//         if (brand) baseQuery.brand = brand;
//         if (width) baseQuery.width = width;
//         if (height) baseQuery.height = height;
//         if (diameter) baseQuery.diameter = diameter;
//         if (lastIndex) baseQuery.lastIndex = lastIndex;
//         if (wetGrip) baseQuery.wet_grip = wetGrip;
//         if (fuelClass) baseQuery.fuel_class = fuelClass;
//         if (noise) baseQuery.noise_class = noise;

//         const buildFacetPipeline = (fieldToGroup) => [
//             { $match: baseQuery },
//             { $match: { [fieldToGroup]: { $exists: true, $ne: null, $ne: '' } } },
//             {
//                 $group: { _id: `$${fieldToGroup}`, count: { $sum: 1 } },
//             },
//             { $project: { name: '$_id', count: 1, _id: 0 } },
//             { $sort: { count: -1, name: 1 } },
//         ];

//         const result = await Product.aggregate([
//             {
//                 $facet: {
//                     kategories: buildFacetPipeline('merchant_product_third_category'),
//                     brands: buildFacetPipeline('brand'),
//                     widths: buildFacetPipeline('width'),
//                     heights: buildFacetPipeline('height'),
//                     diameters: buildFacetPipeline('diameter'),
//                     lastIndexes: buildFacetPipeline('lastIndex'),
//                     wetGrips: buildFacetPipeline('wet_grip'),
//                     fuelClasses: buildFacetPipeline('fuel_class'),
//                     noises: buildFacetPipeline('noise_class'),
//                 },
//             },
//         ]);

//         const data = result[0] || {};
//         const response = {
//             kategories: data.kategories || [],
//             brands: data.brands || [],
//             widths: data.widths || [],
//             heights: data.heights || [],
//             diameters: data.diameters || [],
//             lastIndexes: data.lastIndexes || [],
//             wetGrips: data.wetGrips || [],
//             fuelClasses: data.fuelClasses || [],
//             noises: data.noises || [],
//         };

//         return res.status(200).json(response);
//     } catch (err) {
//         console.error('Error in GetFilterTyres:', err);
//         res.status(500).json({ message: 'Server error', error: err.message });
//     }
// };

export const GetFilterTyres = async (req, res) => {
    try {
        const {
            kategorie,
            width,
            height,
            diameter,
            lastIndex,
            wetGrip,
            fuelClass,
            noise,
            brand,
        } = req.query;

        // 1️⃣ CATEGORY-ONLY filter for dropdown lists
        const categoryOnlyQuery = {};
        if (kategorie) {
            categoryOnlyQuery.merchant_product_third_category = Array.isArray(kategorie)
                ? { $in: kategorie }
                : kategorie;
        }

        // 2️⃣ FULL filter for product results only
        const baseQuery = { ...categoryOnlyQuery };
        if (brand) baseQuery.brand = brand;
        if (width) baseQuery.width = width;
        if (height) baseQuery.height = height;
        if (diameter) baseQuery.diameter = diameter;
        if (lastIndex) baseQuery.lastIndex = lastIndex;
        if (wetGrip) baseQuery.wet_grip = wetGrip;
        if (fuelClass) baseQuery.fuel_class = fuelClass;
        if (noise) baseQuery.noise_class = noise;

        // 🔥 DROPDOWN LISTS: must ONLY filter by category
        const facetPipeline = (field) => [
            { $match: categoryOnlyQuery }, // 👈 ONLY category affects dropdowns
            { $match: { [field]: { $exists: true, $ne: "" } } },
            { $group: { _id: `$${field}`, count: { $sum: 1 } } },
            { $project: { name: "$_id", count: 1, _id: 0 } },
            { $sort: { name: 1 } }
        ];

        const result = await Product.aggregate([
            {
                $facet: {
                    kategories: [
                        { $match: { merchant_product_third_category: { $exists: true, $ne: "" } } },
                        { $group: { _id: "$merchant_product_third_category", count: { $sum: 1 } } },
                        { $project: { name: "$_id", count: 1, _id: 0 } },
                        { $sort: { name: 1 } }
                    ],
                    brands: facetPipeline("brand"),
                    widths: facetPipeline("width"),
                    heights: facetPipeline("height"),
                    diameters: facetPipeline("diameter"),
                    lastIndexes: facetPipeline("lastIndex"),
                    wetGrips: facetPipeline("wet_grip"),
                    fuelClasses: facetPipeline("fuel_class"),
                    noises: facetPipeline("noise_class"),
                }
            }
        ]);

        const data = result[0] || {};

        return res.json({
            kategories: data.kategories || [],
            brands: data.brands || [],
            widths: data.widths || [],
            heights: data.heights || [],
            diameters: data.diameters || [],
            lastIndexes: data.lastIndexes || [],
            wetGrips: data.wetGrips || [],
            fuelClasses: data.fuelClasses || [],
            noises: data.noises || [],
        });

    } catch (err) {
        console.error("Error in GetFilterTyres:", err);
        res.status(500).json({ message: "Server error", error: err.message });
    }
};



// controller
// search suggestion for brand, categrory, product
// export const getSearchSuggestions = async (req, res) => {
//     const { query } = req.query;

//     if (!query || typeof query !== 'string') {
//         return res.status(400).json({ message: 'Invalid query parameter' });
//     }

//     try {
//         const searchRegex = { $regex: query, $options: 'i' };

//         const products = await Product.find({
//             $or: [
//                 { product_name: searchRegex },
//                 { merchant_product_third_category: searchRegex },
//                 { brand_name: searchRegex },
//             ],
//         })
//             .limit(20)
//             // ✅ include slug so the UI can route by slug
//             .select('slug product_name merchant_product_third_category brand_name product_image')
//             .lean();

//         const suggestions = [];
//         const added = new Set();

//         products.forEach((p) => {
//             // Product suggestions (dedupe by slug)
//             if (p.slug && p.product_name && !added.has(`produkt:${p.slug}`)) {
//                 suggestions.push({
//                     slug: p.slug,
//                     name: p.product_name,
//                     type: 'Produkt',
//                     image: p.product_image || null,
//                 });
//                 added.add(`produkt:${p.slug}`);
//             }

//             // Category suggestions (dedupe by category name)
//             if (
//                 p.merchant_product_third_category &&
//                 !added.has(`kategorie:${p.merchant_product_third_category}`)
//             ) {
//                 suggestions.push({
//                     id: p.merchant_product_third_category,
//                     name: p.merchant_product_third_category,
//                     type: 'Kategorie',
//                 });
//                 added.add(`kategorie:${p.merchant_product_third_category}`);
//             }

//             // Brand suggestions (dedupe by brand name)
//             if (p.brand_name && !added.has(`marke:${p.brand_name}`)) {
//                 suggestions.push({
//                     id: p.brand_name,
//                     name: p.brand_name,
//                     type: 'Marke',
//                 });
//                 added.add(`marke:${p.brand_name}`);
//             }
//         });

//         res.status(200).json(suggestions);
//     } catch (error) {
//         console.error('Error fetching search suggestions:', error);
//         res
//             .status(500)
//             .json({ message: 'Server error', error: error.message });
//     }
// };

export const getSearchSuggestions = async (req, res) => {
    const { query } = req.query;

    if (!query || typeof query !== "string") {
        return res.status(400).json({ message: "Invalid query parameter" });
    }

    try {
        const searchRegex = { $regex: query, $options: "i" };

        const products = await Product.find(
            {
                $or: [
                    { product_name: searchRegex },    // search by title
                    { brand_name: searchRegex },      // search by brand

                    // ⭐ NEW: search brand + product combined (UI title)
                    {
                        $expr: {
                            $regexMatch: {
                                input: { $concat: ["$brand_name", " ", "$product_name"] },
                                regex: query,
                                options: "i"
                            }
                        }
                    }
                ]
            },
            {
                slug: 1,
                product_name: 1,
                brand_name: 1,
                product_image: 1,
                awin_image_url: 1,
            }
        )
            .limit(20)
            .lean();

        const suggestions = products.map(p => ({
            slug: p.slug,
            name: p.product_name,
            brand: p.brand_name,
            image: p.product_image || p.awin_image_url,
            type: "Produkt",
        }));

        res.status(200).json(suggestions);

    } catch (error) {
        console.error("Error fetching search suggestions:", error);
        res.status(500).json({ message: "Server error", error: error.message });
    }
};


// POST /api/products/upload-csv
// export const getSearchSuggestions = async (req, res) => {
//     const { query } = req.query;

//     if (!query || typeof query !== 'string') {
//         return res.status(400).json({ message: 'Invalid query parameter' });
//     }

//     try {
//         const searchRegex = { $regex: query, $options: 'i' };

//         // ✅ Only search product_name and optionally brand_name
//         const products = await Product.find(
//             {
//                 $or: [
//                     { product_name: searchRegex },
//                     { brand_name: searchRegex }, // optional: allows "Michelin" to match products too
//                 ],
//             },
//             {
//                 slug: 1,
//                 product_name: 1,
//                 brand_name: 1,
//                 product_image: 1,
//                 _id: 0,
//             }
//         )
//             .limit(20)
//             .lean();

//         // ✅ Return only product suggestions
//         const suggestions = products.map((p) => ({
//             slug: p.slug,
//             name: p.product_name,
//             brand: p.brand_name || null,
//             image: p.product_image || null,
//             type: 'Produkt',
//         }));

//         res.status(200).json(suggestions);
//     } catch (error) {
//         console.error('Error fetching search suggestions:', error);
//         res.status(500).json({ message: 'Server error', error: error.message });
//     }
// };

export const uploadCsv = async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    try {
        console.log("[UPLOAD] File received at:", req.file.path);
        startCsvImportAsync(req.file.path);
        res.json({ success: true, message: "CSV accepted and importing in background" });
    } catch (err) {
        res.status(500).json({ error: err.message || "Import failed" });
    }
};
/**
 * SEO landing-page index: every tyre size, brand and season that has
 * products, with counts and lowest price. Feeds /reifen/[size],
 * /marken/[brand], season pages, internal links and sitemaps.
 * GET /api/products/seo-landings
 */
let seoLandingCache = { at: 0, data: null };
export const getSeoLandings = async (req, res) => {
    try {
        const maxAge = 30 * 60 * 1000;
        if (seoLandingCache.data && Date.now() - seoLandingCache.at < maxAge) {
            res.set("Cache-Control", "public, max-age=900");
            return res.json(seoLandingCache.data);
        }
        const priced = { cheapest_offer: { $gt: 0 } };
        const [sizes, brands, seasons, brandSizes] = await Promise.all([
            Product.aggregate([
                { $match: { ...priced, width: { $nin: [null, ""] }, height: { $nin: [null, ""] }, diameter: { $nin: [null, ""] } } },
                { $group: { _id: { w: "$width", h: "$height", d: "$diameter" }, count: { $sum: 1 }, minPrice: { $min: "$cheapest_offer" }, updatedAt: { $max: "$updatedAt" } } },
                { $sort: { count: -1 } },
            ]),
            Product.aggregate([
                { $match: { ...priced, brand_name: { $nin: [null, ""] } } },
                { $group: { _id: "$brand_name", count: { $sum: 1 }, minPrice: { $min: "$cheapest_offer" }, updatedAt: { $max: "$updatedAt" } } },
                { $sort: { count: -1 } },
            ]),
            Product.aggregate([
                { $match: { ...priced, merchant_product_third_category: { $nin: [null, ""] } } },
                { $group: { _id: "$merchant_product_third_category", count: { $sum: 1 }, minPrice: { $min: "$cheapest_offer" } } },
                { $sort: { count: -1 } },
            ]),
            // top sizes per brand, for "Continental 205/55 R16"-style internal links
            Product.aggregate([
                { $match: { ...priced, brand_name: { $nin: [null, ""] }, width: { $nin: [null, ""] } } },
                { $group: { _id: { b: "$brand_name", w: "$width", h: "$height", d: "$diameter" }, count: { $sum: 1 } } },
                { $sort: { count: -1 } },
                { $limit: 3000 },
            ]),
        ]);

        const data = {
            generatedAt: new Date(),
            sizes: sizes.map((s) => ({
                width: String(s._id.w), height: String(s._id.h), diameter: String(s._id.d),
                count: s.count, minPrice: s.minPrice, updatedAt: s.updatedAt,
            })),
            brands: brands.map((b) => ({ name: b._id, count: b.count, minPrice: b.minPrice, updatedAt: b.updatedAt })),
            seasons: seasons.map((s) => ({ name: s._id, count: s.count, minPrice: s.minPrice })),
            brandSizes: brandSizes.map((x) => ({
                brand: x._id.b, width: String(x._id.w), height: String(x._id.h), diameter: String(x._id.d), count: x.count,
            })),
        };
        seoLandingCache = { at: Date.now(), data };
        res.set("Cache-Control", "public, max-age=900");
        return res.json(data);
    } catch (err) {
        console.error("getSeoLandings failed:", err);
        return res.status(500).json({ message: "Failed to build SEO landings" });
    }
};

const showcaseCache = new Map();

function topVendor(map) {
    if (!map || map.size === 0) return { name: '', count: 0 };
    let name = '';
    let count = 0;
    for (const [vendor, n] of map) {
        if (n > count) {
            name = vendor;
            count = n;
        }
    }
    return { name, count };
}

function trendPoints(trend) {
    const points = Array.isArray(trend?.points) ? trend.points : [];
    return points
        .filter((p) => Array.isArray(p) && Number(p[1]) > 0)
        .slice(-30);
}

/**
 * Highlight rail for the product listing page.
 * Bestsellers come from recorded AWIN sales. Popular products come from shop clicks.
 * GET /api/products/listing-showcase?kategorie=Winterreifen&limit=12
 */
export const listingShowcase = async (req, res) => {
    try {
        const category = String(req.query.kategorie || req.query.category || '').trim();
        const limit = Math.min(12, Math.max(4, parseInt(req.query.limit, 10) || 12));
        const cacheKey = `${category}|${limit}`;
        const cached = showcaseCache.get(cacheKey);
        if (cached && Date.now() - cached.at < 3 * 60 * 1000) {
            res.set('Cache-Control', 'public, max-age=180');
            return res.json(cached.data);
        }

        const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
        const [saleRows, clickRows] = await Promise.all([
            AwinTransaction.aggregate([
                {
                    $match: {
                        productId: { $type: 'string', $ne: '' },
                        status: { $nin: ['declined', 'deleted'] },
                    },
                },
                {
                    $group: {
                        _id: { hint: '$productId', vendor: { $ifNull: ['$merchantName', ''] } },
                        sales: { $sum: 1 },
                    },
                },
            ]),
            Click.aggregate([
                { $match: { product_id: { $exists: true, $ne: null }, clicked_at: { $gte: since } } },
                {
                    $group: {
                        _id: { product: '$product_id', vendor: { $ifNull: ['$vendor', ''] } },
                        clicks: { $sum: 1 },
                    },
                },
                {
                    $group: {
                        _id: '$_id.product',
                        clicks: { $sum: '$clicks' },
                        vendors: { $push: { name: '$_id.vendor', clicks: '$clicks' } },
                    },
                },
                { $sort: { clicks: -1 } },
                { $limit: 80 },
            ]),
        ]);

        const salesByHint = new Map();
        for (const row of saleRows) {
            const hint = String(row._id?.hint || '');
            if (!hint) continue;
            const entry = salesByHint.get(hint) || { sales: 0, vendors: new Map() };
            const n = Number(row.sales) || 0;
            entry.sales += n;
            const vendor = String(row._id?.vendor || '').trim();
            if (vendor) entry.vendors.set(vendor, (entry.vendors.get(vendor) || 0) + n);
            salesByHint.set(hint, entry);
        }

        const clicksById = new Map();
        for (const row of clickRows) {
            const id = String(row._id || '');
            if (!id) continue;
            const vendors = new Map();
            for (const v of row.vendors || []) {
                const name = String(v?.name || '').trim();
                if (name) vendors.set(name, (vendors.get(name) || 0) + (Number(v.clicks) || 0));
            }
            clicksById.set(id, { clicks: Number(row.clicks) || 0, vendors });
        }

        const hints = [...salesByHint.keys()];
        const categoryMatch = category ? { merchant_product_third_category: category } : null;
        let soldIds = [];
        if (hints.length && categoryMatch) {
            const sold = await Product.aggregate([
                { $match: { ...categoryMatch, slug: { $exists: true, $nin: [null, ''] } } },
                { $project: { hint: { $substrCP: [{ $toString: '$_id' }, 12, 12] } } },
                { $match: { hint: { $in: hints } } },
                { $limit: 40 },
            ]);
            soldIds = sold.map((row) => row._id);
        }

        const clickIds = [...clicksById.keys()];
        const wanted = [];
        const seen = new Set();
        for (const id of [...soldIds, ...clickIds]) {
            const key = String(id);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            wanted.push(id);
        }

        const select = {
            slug: 1,
            brand_name: 1,
            product_name: 1,
            dimensions: 1,
            product_image: 1,
            awin_image_url: 1,
            merchant_thumb_url: 1,
            merchant_image_url: 1,
            fuel_class: 1,
            wet_grip: 1,
            noise_class: 1,
            tyre_label_info: 1,
            ean: 1,
            width: 1,
            height: 1,
            diameter: 1,
            lastIndex: 1,
            speedIndex: 1,
            merchant_product_third_category: 1,
            cheapest_offer: 1,
            expensive_offer: 1,
            search_price: 1,
            total_offers: 1,
            cheapest_vendor: 1,
            offers: 1,
            price_trend: 1,
        };

        let picked = wanted.length
            ? await Product.find({
                _id: { $in: wanted },
                ...(categoryMatch || {}),
                slug: { $exists: true, $nin: [null, ''] },
            }).select(select).lean()
            : [];

        if (picked.length < limit) {
            const filler = await Product.find({
                ...(categoryMatch || {}),
                slug: { $exists: true, $nin: [null, ''] },
                cheapest_offer: { $gt: 0 },
                _id: { $nin: picked.map((p) => p._id) },
            }).sort({ createdAt: -1 }).limit(limit - picked.length).select(select).lean();
            picked = picked.concat(filler);
        }

        const decorated = picked.map((product) => {
            const id = String(product._id);
            const sales = salesByHint.get(id.slice(12));
            const clicks = clicksById.get(id);
            const stats = liveOfferStats(product.offers);
            const saleVendor = topVendor(sales?.vendors);
            const clickVendor = topVendor(clicks?.vendors);
            const cheapestName = stats.cheapestOffer?.vendor || product.cheapest_vendor?.vendor || '';
            return {
                _id: id,
                slug: product.slug,
                brand_name: product.brand_name || '',
                product_name: product.product_name || '',
                dimensions: product.dimensions || '',
                product_image: product.product_image,
                awin_image_url: product.awin_image_url,
                merchant_thumb_url: product.merchant_thumb_url,
                merchant_image_url: product.merchant_image_url,
                fuel_class: product.fuel_class || '',
                wet_grip: product.wet_grip || '',
                noise_class: product.noise_class || '',
                tyre_label_info: product.tyre_label_info || null,
                ean: product.ean || '',
                width: product.width,
                height: product.height,
                diameter: product.diameter,
                lastIndex: product.lastIndex,
                speedIndex: product.speedIndex,
                merchant_product_third_category: product.merchant_product_third_category || '',
                cheapest_offer: stats.cheapest || toNumericPrice(product.cheapest_offer) || toNumericPrice(product.search_price),
                expensive_offer: stats.expensive || toNumericPrice(product.expensive_offer),
                total_offers: stats.sorted.length || Number(product.total_offers) || 0,
                price_trend: { points: trendPoints(product.price_trend) },
                highlight: {
                    sales: sales?.sales || 0,
                    clicks: clicks?.clicks || 0,
                    best_vendor: saleVendor.name || clickVendor.name || cheapestName,
                    best_vendor_sales: saleVendor.count,
                    best_vendor_clicks: clickVendor.count,
                },
            };
        });

        decorated.sort((a, b) =>
            b.highlight.sales - a.highlight.sales
            || b.highlight.clicks - a.highlight.clicks
            || (a.cheapest_offer || 0) - (b.cheapest_offer || 0)
        );

        const list = decorated.slice(0, limit);
        const topClicks = list.reduce((max, p) => Math.max(max, p.highlight.clicks), 0);
        const brandScore = new Map();
        for (const product of list) {
            const brand = product.brand_name;
            if (!brand) continue;
            const prev = brandScore.get(brand) || { sales: 0, clicks: 0 };
            prev.sales += product.highlight.sales;
            prev.clicks += product.highlight.clicks;
            brandScore.set(brand, prev);
        }
        let topBrand = '';
        let bestRank = 0;
        for (const [brand, score] of brandScore) {
            const rank = score.sales * 100000 + score.clicks;
            if (rank > bestRank) {
                bestRank = rank;
                topBrand = brand;
            }
        }

        const rankedBySales = list.filter((p) => p.highlight.sales > 0);
        const bestseller = rankedBySales[0] || null;
        const popular = topClicks > 0
            ? list.find((p) => p.highlight.clicks === topClicks && p._id !== bestseller?._id)
            : rankedBySales[1] || null;
        for (const product of list) {
            product.highlight.is_bestseller = product._id === bestseller?._id;
            product.highlight.has_sales = product.highlight.sales > 0 && product._id !== bestseller?._id && product._id !== popular?._id;
            product.highlight.is_popular = product._id === popular?._id;
            product.highlight.is_top_brand = Boolean(topBrand) && product.brand_name === topBrand;
        }

        const payload = { products: list };
        showcaseCache.set(cacheKey, { at: Date.now(), data: payload });
        res.set('Cache-Control', 'public, max-age=180');
        return res.json(payload);
    } catch (err) {
        console.error('listingShowcase', err);
        return res.status(500).json({ products: [] });
    }
};

/**
 * Price history for the product page chart.
 * GET /api/products/price-history/:slug?days=30|90|365
 */
export const getPriceHistory = async (req, res) => {
    try {
        const days = Math.min(400, Math.max(7, Number(req.query.days) || 90));
        const product = await Product.findOne({ slug: req.params.slug }, { ean: 1, offers: 1, cheapest_offer: 1 }).lean();
        if (!product) return res.status(404).json({ message: "Product not found" });
        const { loadPriceHistory } = await import("../utils/priceHistory.js");
        const history = await loadPriceHistory(product.ean, days);
        res.set("Cache-Control", "public, max-age=600");
        return res.json({
            ...history,
            days,
            current: {
                best: toNumericPrice(product.cheapest_offer),
                offers: (product.offers || [])
                    .map((o) => ({ vendor: o.vendor, vendor_id: o.vendor_id, price: toNumericPrice(o.price), in_stock: o.in_stock !== false }))
                    .filter((o) => o.price > 0),
            },
        });
    } catch (err) {
        console.error("getPriceHistory failed:", err);
        return res.status(500).json({ message: "Failed to load price history" });
    }
};
