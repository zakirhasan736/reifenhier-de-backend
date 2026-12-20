import mongoose from 'mongoose';

/** One shop offer for a wheel — same shape as tyre offers so the exit link works unchanged. */
const WheelOfferSchema = new mongoose.Schema(
  {
    vendor: String,
    vendor_id: String,
    vendor_logo: String,
    product_name: String,
    price: Number,
    currency: String,
    payment_icons: [String],
    original_affiliate_url: String,
    affiliate_product_cloak_url: String,
    delivery_cost: String,
    delivery_time: String,
    merchant_deep_link: String,
    in_stock: Boolean,
    aw_product_id: String,
  },
  { _id: false }
);

/**
 * Car wheels (Alufelgen, Stahlfelgen, Kompletträder) from wheel feeds.
 * Kept apart from tyre products: different specs, filters and pages.
 */
const WheelSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true }, // grouping key (EAN or brand|design|specs)
    slug: { type: String, required: true, unique: true },
    ean: { type: String, index: true },
    name: String,
    brand: { type: String, index: true },
    design: String,
    type: { type: String, enum: ['alu', 'stahl', 'komplettrad'], default: 'alu', index: true },
    color: String,
    colorGroup: { type: String, index: true },
    finish: String,
    width: { type: Number, index: true }, // inch (J)
    diameter: { type: Number, index: true }, // inch
    et: { type: Number, index: true }, // mm
    bolts: Number,
    pcd: Number, // mm
    pcdLabel: { type: String, index: true }, // "5x112"
    centerBore: Number, // mm
    tyreSize: String, // complete wheels
    loadKg: Number,
    certificate: String,
    image: String,
    images: [String],
    description: String,
    offers: [WheelOfferSchema],
    minPrice: { type: Number, index: true },
    maxPrice: Number,
    offerCount: Number,
    inStock: Boolean,
    lastSeenRun: { type: String, index: true },
    // lowest price per day, last 90 days: { points: [[YYYY-MM-DD, price]], updated_at }
    price_trend: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

WheelSchema.index({ diameter: 1, pcdLabel: 1, minPrice: 1 });

export default mongoose.models.Wheel || mongoose.model('Wheel', WheelSchema);
