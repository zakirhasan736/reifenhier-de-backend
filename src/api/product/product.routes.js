import { getPriceIndex } from "./priceIndex.js";
import express from "express";
import { requireAdmin } from '../../middleware/adminAuth.js';
import multer from "multer";
import { getSeoLandings, getPriceHistory,
     productLists,
     listingShowcase,
     productSitemapSlugs,
      // getProductsBySession,
      uploadCsv, getProductDetails, getBrandSummary, updateFeaturedSettings, getLatestProducts, getFeaturedProducts, GetFilterTyres, getSearchSuggestions } from "./product.controller.js";
import { getImportProgress } from "./importAWINCsv.js";
import { googleMerchantFeed } from "./googleMerchantFeed.controller.js";
import { getPriceDrops } from "../utils/priceDrops.js";
import { getCheapestTyres } from "./cheapestTyres.js";
import { goLookup } from "./goLookup.controller.js";
const upload = multer({ dest: "uploads/" });

const router = express.Router();

// Legacy/compatibility routes used by the frontend and older callers.
router.get("/", productLists);
router.get("/product-lists", productLists);
router.get("/listing-showcase", listingShowcase);
router.get("/cheapest-tyres", getCheapestTyres);
router.get("/price-drops", getPriceDrops);
router.get("/price-index", getPriceIndex);
router.get("/sitemap-slugs", productSitemapSlugs);
router.get("/go-lookup/:awProductId", goLookup);
router.get("/product-details/:slug", getProductDetails);

router.post("/upload-csv", requireAdmin, upload.single("file"), uploadCsv);

// New: import progress
router.get("/upload-csv-progress", getImportProgress);
router.get("/import/status", getImportProgress);
// New: Products details data
// router.get("/product-details/:productId", getProductDetails);
router.get("/product-details/:slug", getProductDetails);

// New: Brand summary
router.get("/brand-summary", getBrandSummary);

// New: Latest products
router.get("/latest-products", getLatestProducts);

// New: Latest winter products
router.get("/sessions-products", getFeaturedProducts);
router.put('/sessions-settings', requireAdmin, updateFeaturedSettings);

// Concrete paths must be registered before /:slug, otherwise Express
// treats "filter-tyres" / "suggestions" as product slugs (404).
router.get("/filter-tyres", GetFilterTyres);
router.get("/suggestions", getSearchSuggestions);
router.get("/google-merchant-feed.xml", googleMerchantFeed);
router.get("/seo-landings", getSeoLandings);
router.get("/price-history/:slug", getPriceHistory);

// Keep this last so it does not swallow concrete routes.
router.get("/:slug", getProductDetails);


export default router;
