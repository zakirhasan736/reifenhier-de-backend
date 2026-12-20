// One-off / safe to repeat: re-order every wheel's images so the shop's own
// photo comes first (AWIN's proxy often shows "No image available").
//   node src/api/wheels/fixImages.js
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Wheel from '../../models/wheel.js';
import { orderWheelImages } from './import.js';

dotenv.config();

await mongoose.connect(process.env.MONGODB_URI);
const rows = await Wheel.find({}, { image: 1, images: 1 }).lean();
const ops = [];
for (const w of rows) {
  const images = orderWheelImages([...(w.images || []), w.image].filter(Boolean)).slice(0, 8);
  if (images[0] && (images[0] !== w.image || images.join() !== (w.images || []).join())) {
    ops.push({ updateOne: { filter: { _id: w._id }, update: { $set: { image: images[0], images } } } });
  }
}
for (let i = 0; i < ops.length; i += 500) await Wheel.bulkWrite(ops.slice(i, i + 500), { ordered: false });
console.log(`[WHEELS] images re-ordered on ${ops.length} of ${rows.length} wheels`);
await mongoose.disconnect();
