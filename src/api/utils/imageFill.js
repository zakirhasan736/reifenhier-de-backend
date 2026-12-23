/** Pure rules of the product image jobs (tested in tests/imageFill.test.mjs). */
import { unwrapProductserve } from "./offerUtils.js";

export const BAD_IMAGE = /(placeholder|no[-_ ]?image|noimage|kein[-_]?bild|dummy|sprite|favicon|blank|default[-_]?image|spacer|pixel)/i;

/**
 * Every image URL we know for a product, best first: feature image, poster, gallery,
 * thumbnails. The shops' own URLs come before AWIN's proxy copies, because the proxy
 * answers with a "No image available" picture when it cannot reach the shop.
 */
export function sourceUrls(prod = {}) {
    const current = String(prod.product_image || "").trim();
    const raw = [
        prod.large_image, prod.merchant_image_url, prod.awin_image_url,
        current.includes("/images/product-image/") ? "" : current,
        prod.alternate_image, prod.alternate_image_two, prod.alternate_image_three, prod.alternate_image_four,
        ...(Array.isArray(prod.gallery_images) ? prod.gallery_images : []),
        prod.merchant_thumb_url, prod.aw_thumb_url,
    ];
    const direct = [], proxied = [];
    for (const v of raw) {
        const url = String(v || "").trim();
        if (!/^https?:\/\//i.test(url)) continue;
        const own = unwrapProductserve(url);
        if (own) { direct.push(own); proxied.push(url); }
        else direct.push(url);
    }
    return [...new Set([...direct, ...proxied])].filter((u) => !BAD_IMAGE.test(u));
}

const FLAG = new Set("xl rf fr mfs evc evr mo mo1 mos ao ao1 rof runflat ssr ms m+s 3pmsf fsl bsw tl dot demo * (+)".split(" "));

/**
 * Exact model name without size and load index. Stricter than modelKey(): a photo is only
 * shared when every word matches, so "TS 870" never gets the photo of "TS 860".
 */
export function imageModelKey(name = "", brand = "") {
    let s = String(name).toLowerCase();
    const b = String(brand).toLowerCase().trim();
    if (b && s.startsWith(b)) s = s.slice(b.length);
    const words = s
        .replace(/\b(?:hl|lt|p)?\d{2,3}\s*\/\s*\d{2}\s*z?r?f?\s*-?\s*\d{2}(?:[.,]5)?c?\b/g, " ") // 205/55 R16
        .replace(/(^|\s)\(?\d{2,3}(?:\/\d{2,3})?\(?[h-z]\)*(?=\s|$)/g, " ") // 94V, (92Y), 103/101T
        .replace(/[,;|]/g, " ")
        .split(/\s+/)
        .filter((w) => w && !FLAG.has(w));
    const key = words.join(" ");
    return b && /[a-z]/.test(key) && key.length > 1 ? `${b}|${key}` : "";
}

/** The identical picture on tyres of 3 or more brands is a "no image" picture, never a tyre photo. */
export function findPlaceholders(files, minBrands = 3) {
    const brands = new Map();
    for (const { hash, brand } of files) {
        if (!hash || !brand) continue;
        if (!brands.has(hash)) brands.set(hash, new Set());
        brands.get(hash).add(String(brand).trim().toLowerCase());
    }
    return new Set([...brands].filter(([, b]) => b.size >= minBrands).map(([h]) => h));
}

const donorKey = (p) => {
    const model = imageModelKey(p.product_name, p.brand_name);
    return model ? `${model}|${String(p.merchant_product_third_category || "").toLowerCase()}` : "";
};

/** Photos of the same brand + model + season in another size, nearest rim size first. */
export function donorFinder(withImage) {
    const map = new Map();
    for (const p of withImage) {
        const k = donorKey(p);
        if (k) map.set(k, [...(map.get(k) || []), p]);
    }
    return (p) => {
        const inch = (x) => Number(String(x.diameter ?? "").replace(/\D/g, "")) || 0;
        const list = map.get(donorKey(p)) || [];
        return list.reduce((a, b) => (!a || Math.abs(inch(b) - inch(p)) < Math.abs(inch(a) - inch(p)) ? b : a), null);
    };
}
