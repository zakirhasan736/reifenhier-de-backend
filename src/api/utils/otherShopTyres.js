/**
 * Car tyres that reifen.com does not sell (IMPORT_OTHER_SHOP_TYRES=1).
 *
 * reifen.com's own category used to be the only proof that a row is a car tyre.
 * Other feeds have no such clean category, so a tyre is taken only when size and
 * season are certain; anything doubtful (motorcycle, van C, truck, wheel) is left out.
 */
import { parseInStock, pickRowPrice } from "./offerPricing.js";
import { hasAwinAffiliateLink } from "./offerUtils.js";
import { isReifenComRow } from "./reifenCom.js";

export const otherShopTyresEnabled = () => process.env.IMPORT_OTHER_SHOP_TYRES === "1";

/** Upper limit: protects the database quota, the importer's memory and Google (thin pages). */
export function otherShopTyresMax() {
    const n = Number(process.env.OTHER_SHOP_TYRES_MAX ?? 3000);
    return Number.isInteger(n) && n >= 0 ? n : 3000;
}

const TEXT_FIELDS = [
    "product_name", "category_name", "merchant_category", "merchant_product_category_path",
    "merchant_product_second_category", "merchant_product_third_category", "product_type",
];
const NOT_A_CAR_TYRE = /motorrad|motorcycle|moped|roller|scooter|fahrrad|bicycle|lkw|truck|nutzfahrzeug|transporter|llkw|traktor|agrar|landwirt|quad|\batv\b|anhänger|trailer|schlauch|felge|komplettr|schneekette|runderneuert|gebraucht/i;
const SIZE = /\b(\d{3})\s*\/\s*(\d{2})\s*(?:ZR|R)\s*(\d{2})(?![\d]|[.,]\d)(\s*C\b)?/i;

/** "205/55 R16" for a car tyre size, else null. */
export function carTyreSize(text) {
    const m = SIZE.exec(String(text || ""));
    if (!m || m[4]) return null; // C = van tyre
    const [width, height, diameter] = [Number(m[1]), Number(m[2]), Number(m[3])];
    // Car tyre widths end in 5; 120, 160, 180, 190 … are motorcycle sizes.
    if (width % 10 !== 5 || width < 125 || width > 355) return null;
    if (height < 25 || height > 85 || diameter < 13 || diameter > 23) return null;
    return `${width}/${height} R${diameter}`;
}

export function tyreSeason(text) {
    const t = String(text || "").toLowerCase();
    if (/ganzjahr|allwetter|all[\s-]?season|4[\s-]?season|quatrac/.test(t)) return "Ganzjahresreifen";
    const winter = /winter/.test(t);
    const summer = /sommer|summer/.test(t);
    if (winter === summer) return null; // neither, or both: not certain
    return winter ? "Winterreifen" : "Sommerreifen";
}

const rowText = (row) => TEXT_FIELDS.map((f) => row[f] || "").join(" ");
export const looksLikeOtherVehicle = (row) => NOT_A_CAR_TYRE.test(rowText(row));

/** { dimensions, season } when this row is certainly a buyable car tyre, else null. */
export function otherShopTyre(row = {}) {
    if (isReifenComRow(row) || !hasAwinAffiliateLink(row)) return null;
    if (!String(row.brand_name || "").trim() || !String(row.product_name || "").trim()) return null;
    if (!(pickRowPrice(row) > 0) || !parseInStock(row.in_stock) || looksLikeOtherVehicle(row)) return null;
    const dimensions = carTyreSize(row.dimensions) || carTyreSize(row.product_name);
    const season = tyreSeason(rowText(row));
    return dimensions && season ? { dimensions, season } : null;
}

/** Collects candidates while the feed is read once (keeps keys only, no rows). */
export function createOtherShopCollector() {
    const shops = new Map(); // key -> Set(merchant)
    const blocked = new Set();
    return {
        add(key, row) {
            if (blocked.has(key)) return;
            // reifen.com lists this EAN (as a car tyre or as something else): its rule decides.
            if (isReifenComRow(row) || looksLikeOtherVehicle(row)) {
                blocked.add(key);
                shops.delete(key);
                return;
            }
            if (!otherShopTyre(row)) return;
            if (!shops.has(key)) shops.set(key, new Set());
            shops.get(key).add(String(row.merchant_id || row.merchant_name || ""));
        },
        /** Most shops first (a real comparison); products already online stay before new ones. */
        pick(max, existing = new Set()) {
            return new Set(
                [...shops.entries()]
                    .sort((a, b) => b[1].size - a[1].size
                        || Number(existing.has(b[0])) - Number(existing.has(a[0]))
                        || (a[0] < b[0] ? -1 : 1))
                    .slice(0, max)
                    .map(([key]) => key)
            );
        },
        stats: () => ({ found: shops.size, comparable: [...shops.values()].filter((s) => s.size > 1).length }),
    };
}

/** The row that supplies name, picture and size, with the category the site filters by. */
export function otherShopMasterRow(rows = []) {
    const usable = rows
        .map((row) => ({ row, tyre: otherShopTyre(row) }))
        .filter((x) => x.tyre)
        .sort((a, b) => String(b.row.description || "").length - String(a.row.description || "").length
            || pickRowPrice(a.row) - pickRowPrice(b.row));
    if (!usable.length) return null;
    const { row, tyre } = usable[0];
    return {
        ...row,
        dimensions: tyre.dimensions,
        merchant_product_second_category: "Reifen",
        merchant_product_third_category: tyre.season,
    };
}
