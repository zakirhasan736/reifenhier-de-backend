import mongoose from 'mongoose';

/**
 * Real car photo per model for the wheel preview — freely licensed images
 * from Wikimedia Commons only (CC0 / CC BY / CC BY-SA / public domain), with
 * the credit we must show. Wheel positions are marked once in /ops so the
 * rim can be placed exactly over the car's own wheels.
 * Coordinates are fractions of the image width/height (0–1).
 */
const Point = new mongoose.Schema({ x: Number, y: Number }, { _id: false });

const CarPhotoSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true }, // vehicleKey(make, model)
    make: String,
    model: String,
    title: String, // Commons file title
    url: String, // image (thumb) URL
    pageUrl: String, // Commons file page (credit link)
    width: Number,
    height: Number,
    license: String,
    licenseUrl: String,
    artist: String,
    front: Point, // wheel centres
    rear: Point,
    r: Number, // tyre radius, fraction of image width
    squash: { type: Number, default: 1 }, // vertical/horizontal ratio (slight 3/4 views)
    rimR: Number, // visible rim radius of the original wheel, fraction of image width
    rimInch: { type: Number, default: 17 }, // original rim size on the photo
    body: { type: String, default: 'kompakt' }, // kleinwagen|kompakt|limousine|kombi|suv|van
    approvedBy: String,
  },
  { timestamps: true }
);

export default mongoose.models.CarPhoto || mongoose.model('CarPhoto', CarPhotoSchema);
