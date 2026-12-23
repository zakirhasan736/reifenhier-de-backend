
import mongoose from "mongoose";
import slugify from 'slugify';



// Embedded Offer schema
const OfferSchema = new mongoose.Schema({
  vendor: String,
  vendor_id: String,
  vendor_logo: String,
  product_name: String,
  brand_name: String,
  price: Number,
  savings_amount: Number,
  savings_percent: String,
  payment_icons: [String], 
  average_rating: Number,
  review_count: Number,
  currency: String,
  aw_deep_link: String,
  original_affiliate_url: String,
  affiliate_product_cloak_url: String,
  delivery_cost: String,
  delivery_time: String,
  merchant_deep_link: String,
  product_category: String,
  in_stock: Boolean,
  aw_product_id: String,
  // merchant-page verification (refreshPricesFromMerchants)
  merchant_price: Number,
  merchant_price_checked_at: Date,
  price_mismatch: Boolean,
  // reifen.com live price (syncReifenComPrices): "awin" or "reifen.com-live"
  price_source: String,
  awin_price: Number,
  live_price_checked_at: Date,
  live_price_status: String,
}, { _id: false });
 
// Main Product schema
const ProductSchema = new mongoose.Schema({
  ean: { type: String, required: true, unique: true },
  // fingerprint of the last imported AWIN data — unchanged products are skipped
  import_hash: { type: String },
  // not sold by reifen.com, imported from another shop (utils/otherShopTyres.js)
  other_shop_only: { type: Boolean, default: undefined },
  // compact best-price series for sparklines: { points: [[YYYY-MM-DD, price]], updated_at }
  price_trend: { type: mongoose.Schema.Types.Mixed },
  aw_product_id: String,
  merchant_product_id: String,
  product_name: String,
  brand_name: String,
  brand_logo: String,
  category_name: String,
  category_id: String,
  product_image: String,
  awin_image_url: String,
  image_borrowed: Boolean, // photo of the same tyre model in another size (no own photo found)
  description: String,
  dimensions: String,
  colour: String,
  product_short_description: String,
  specifications: String,
  condition: String,
  product_model: String,
  model_number: String,
  keywords: String,
  promotional_text: String,
  product_type: String,
  vendor: String,
  merchant_deep_link: String,
  commission_group: String,
  merchant_product_category_path: String, 
  merchant_product_second_category: String,
  merchant_product_third_category: {
    type: String,
    set: val => val?.trim() || 'all sessions',
  },
  store_price: { type: Number },
  rrp_price: { type: Number },
  main_price: { type: Number },
  saving: String,
  search_price: { type: Number },
  savings_amount: { type: Number },
  savings_percent: { type: String }, 
  cheapest_offer: { type: Number },
  expensive_offer: { type: Number },
  payment_methods: [String],
  cheapest_vendor: {
    vendor: String,
    vendor_id: String,
    vendor_logo: String,
    aw_deep_link: String,
    affiliate_product_cloak_url: String,
    original_affiliate_url: String,
    delivery_cost: String,
    payment_icons: [String],
    price: Number,
    in_stock: Boolean,
    aw_product_id: String,
  },
  // reifen.com = default vendor, shown on every product (see utils/reifenCom.js)
  default_vendor: {
    vendor: String,
    vendor_id: String,
    vendor_logo: String,
    aw_deep_link: String,
    affiliate_product_cloak_url: String,
    original_affiliate_url: String,
    delivery_cost: String,
    payment_icons: [String],
    price: Number,
    in_stock: Boolean,
    aw_product_id: String,
  },
  reifen_com_price: Number,
  reifen_com_price_checked_at: Date,
  // reifen.com detail scrape (ratings, gallery, EU label): last finished attempt
  last_scraped_at: { type: Date, index: true },
  base_price: String,
  base_price_amount: String,
  base_price_text: String,
  product_price_old: String,
  delivery_restrictions: String,
  delivery_weight: String,
  warranty: String,
  average_rating: {
    type: Number,
    default: 0,
  },
  review_count: {
    type: Number,
    default: 0,
  },
  reviews: {
    type: Number,
    default: 0,
  },
  rating: {
    type: Number,
    default: 0,
  },
  gallery_images: [String],

  tyre_label_info: {
    type: Object,
    default: null,
  },
  
  terms_of_contract: String,
  delivery_time: String,
  delivery_cost: String,
  valid_from: String,
  valid_to: String,
  is_for_sale: String,
  web_offer: String,
  pre_order: String,
  stock_status: String,
  size_stock_status: String,
  size_stock_amount: String,
  in_stock: String,
  stock_quantity: String,
  number_available: String,
  noise_class: String,
  wet_grip: String,
  fuel_class: String,
  custom_1: String,
  custom_2: String,
  custom_3: String,
  custom_4: String,
  custom_5: String,
  custom_6: String,
  custom_7: String,
  custom_8: String,
  custom_9: String,
  isbn: String,
  upc: String,
  mpn: String,
  width: String,
  height: String,
  diameter: String,
  speedIndex: String,
  lastIndex: String,
  parent_product_id: String,
  product_GTIN: String,
  basket_link: String,
  product_url: String,
  product_affiliate_url: String,
  merchant_thumb_url: String,
  aw_thumb_url: String,
  large_image: String,
  alternate_image: String,
  alternate_image_two: String,
  alternate_image_three: String,
  alternate_image_four: String,
  last_updated: String,
  last_imported_at: Date,
  offers: [OfferSchema],
  slug: {
    type: String,
    unique: true,
    required: true,
    lowercase: true,
    trim: true,
  },
  related_cheaper: [
    {
      _id: mongoose.Schema.Types.ObjectId,
      brand_name: String,
      product_name: String,
      url: String, 
      price: String,
    }
  ],
}, { timestamps: true });

ProductSchema.pre("save", function (next) {
  if (!this.slug && this.product_name && this.brand_name) {
    const nameWithoutDimensions = this.product_name.replace(/\b\d{3}\/\d{2}\s?R\d{2}\b/g, "").trim();
    this.slug = slugify(`${this.brand_name} ${nameWithoutDimensions}`, { lower: true });
  }
  next();
});

// Lookups for legacy /go/<aw_product_id> paths (see goLookup.controller.js)
ProductSchema.index({ "offers.aw_product_id": 1 });
ProductSchema.index({ aw_product_id: 1 });

export default mongoose.models.Product || mongoose.model("Product", ProductSchema);
