import mongoose from "mongoose";

/** One document (_id "de"): the tyre price index, written by src/api/utils/buildPriceIndex.js. */
const PriceIndexSchema = new mongoose.Schema({ _id: String, data: mongoose.Schema.Types.Mixed, updated_at: Date }, { versionKey: false });

export default mongoose.models.PriceIndex || mongoose.model("PriceIndex", PriceIndexSchema, "price_index");
