import { Router } from 'express';
import Wheel from '../../models/wheel.js';
import { adminAuth } from '../../middleware/auth.js';
import { pickCardOffers, pickHighlights } from '../utils/cardOffers.js';
import { runWheelImport, wheelImportStatus } from './import.js';

export const router = Router();
const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

const num = (v) => {
  const t = String(v ?? '').trim();
  if (!t) return undefined; // empty/missing param ≠ 0
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};
const list = (v) =>
  String(v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Query string → Mongo filter. Shared by list + facets. */
export function wheelFilter(q = {}) {
  const f = { minPrice: { $gt: 0 } };
  const diameters = list(q.diameter).map(num).filter(Boolean);
  if (diameters.length) f.diameter = { $in: diameters };
  const widths = list(q.width).map(num).filter(Boolean);
  if (widths.length) f.width = { $in: widths };
  const pcds = list(q.pcd).map((p) => p.replace('.', ','));
  if (pcds.length) f.pcdLabel = { $in: pcds };
  const etMin = num(q.et_min);
  const etMax = num(q.et_max);
  if (etMin !== undefined || etMax !== undefined) f.et = { ...(etMin !== undefined && { $gte: etMin }), ...(etMax !== undefined && { $lte: etMax }) };
  // the wheel's centre bore must be at least the car's hub (centring rings close the gap)
  const hub = num(q.hub);
  if (hub) f.centerBore = { $gte: hub - 0.05 };
  const brands = list(q.brand);
  if (brands.length) f.brand = { $in: brands.map((b) => new RegExp(`^${esc(b)}$`, 'i')) };
  const colors = list(q.color);
  if (colors.length) f.colorGroup = { $in: colors };
  const types = list(q.type).filter((t) => ['alu', 'stahl', 'komplettrad'].includes(t));
  if (types.length) f.type = { $in: types };
  const pMin = num(q.price_min);
  const pMax = num(q.price_max);
  if (pMin !== undefined) f.minPrice.$gte = pMin;
  if (pMax !== undefined) f.minPrice.$lte = pMax;
  if (q.in_stock === '1') f.inStock = true;
  const text = String(q.q || '').trim().slice(0, 60);
  if (text) {
    const re = new RegExp(esc(text).replace(/\s+/g, '.*'), 'i');
    f.$or = [{ name: re }, { brand: re }, { design: re }];
  }
  return f;
}

const SORTS = {
  price_asc: { minPrice: 1, _id: 1 },
  price_desc: { minPrice: -1, _id: 1 },
  offers: { offerCount: -1, minPrice: 1 },
  newest: { createdAt: -1 },
  size: { diameter: 1, width: 1, minPrice: 1 },
};

export const CARD_FIELDS =
  'slug name brand design type color colorGroup finish width diameter et pcdLabel centerBore tyreSize image images minPrice maxPrice offerCount inStock offers certificate price_trend';

/** Shops that deliver first, then cheapest. */
const inOrder = (offers) =>
  (offers || []).filter((o) => o.price > 0).sort((a, b) => Number(a.in_stock === false) - Number(b.in_stock === false) || a.price - b.price);

/** Trim offers to what a card needs: 3 cheapest shops + 1 extra shop with labels, no raw affiliate URLs. */
export function toCard(w) {
  const all = inOrder(w.offers);
  const offers = pickCardOffers(all, { seed: w._id })
    .map((o) => ({
      vendor: o.vendor,
      vendor_id: o.vendor_id,
      vendor_logo: o.vendor_logo,
      price: o.price,
      in_stock: o.in_stock,
      delivery_time: o.delivery_time,
      delivery_cost: o.delivery_cost,
      affiliate_product_cloak_url: o.affiliate_product_cloak_url,
      spot: o.spot,
      extra: o.extra,
    }));
  const { offers: _drop, images, price_trend, ...rest } = w;
  return {
    ...rest,
    offerCount: all.length || rest.offerCount || 0,
    offers,
    images: Array.isArray(images) ? images.slice(0, 4) : [],
    ...(price_trend?.points?.length ? { price_trend: { points: price_trend.points.slice(-31) } } : {}),
  };
}

async function facets(filter) {
  const without = (k) => {
    const f = { ...filter };
    delete f[k];
    return f;
  };
  const count = (field, f) =>
    Wheel.aggregate([{ $match: f }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]).then((r) =>
      r.filter((x) => x._id !== null && x._id !== '' && x._id !== undefined).map((x) => ({ value: x._id, count: x.n }))
    );
  const [diameter, width, pcd, brand, color, type, ranges] = await Promise.all([
    count('diameter', without('diameter')),
    count('width', without('width')),
    count('pcdLabel', without('pcdLabel')),
    count('brand', without('brand')),
    count('colorGroup', without('colorGroup')),
    count('type', without('type')),
    Wheel.aggregate([
      { $match: filter },
      { $group: { _id: null, etMin: { $min: '$et' }, etMax: { $max: '$et' }, priceMin: { $min: '$minPrice' }, priceMax: { $max: '$minPrice' } } },
    ]),
  ]);
  const r = ranges[0] || {};
  return {
    diameter,
    width,
    pcd: pcd.sort((a, b) => b.count - a.count),
    brand: brand.sort((a, b) => b.count - a.count),
    color,
    type,
    et: { min: r.etMin ?? null, max: r.etMax ?? null },
    price: { min: r.priceMin ?? null, max: r.priceMax ?? null },
  };
}

router.get(
  '/',
  handle(async (req, res) => {
    const filter = wheelFilter(req.query);
    const page = Math.max(1, Math.min(200, Number(req.query.page) || 1));
    const limit = Math.max(1, Math.min(48, Number(req.query.limit) || 24));
    const sort = SORTS[req.query.sort] || SORTS.offers;
    const [total, rows, f] = await Promise.all([
      Wheel.countDocuments(filter),
      Wheel.find(filter).select(CARD_FIELDS).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      req.query.facets === '0' ? null : facets(filter),
    ]);
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ total, page, limit, wheels: rows.map(toCard), facets: f });
  })
);

/** Homepage strip: one wheel per design, best offer count first. */
router.get(
  '/home',
  handle(async (req, res) => {
    const limit = Math.max(1, Math.min(16, Number(req.query.limit) || 8));
    const rows = await Wheel.aggregate([
      { $match: { minPrice: { $gt: 0 }, image: { $nin: [null, ''] }, inStock: true } },
      { $sort: { offerCount: -1, minPrice: 1 } },
      { $group: { _id: { brand: '$brand', design: '$design' }, doc: { $first: '$$ROOT' } } },
      { $replaceRoot: { newRoot: '$doc' } },
      { $sort: { offerCount: -1, minPrice: 1 } },
      { $limit: limit },
    ]);
    const total = await Wheel.countDocuments({ minPrice: { $gt: 0 } });
    res.set('Cache-Control', 'public, max-age=900');
    res.json({ total, wheels: rows.map(toCard) });
  })
);

router.get(
  '/slug/:slug',
  handle(async (req, res) => {
    const w = await Wheel.findOne({ slug: String(req.params.slug).slice(0, 200) }).lean();
    if (!w) return res.status(404).json({ error: 'not_found' });
    // other sizes/colours of the same design + same-bolt-pattern alternatives
    const [variants, similar] = await Promise.all([
      Wheel.find({ brand: w.brand, design: w.design, _id: { $ne: w._id }, minPrice: { $gt: 0 } })
        .select(CARD_FIELDS)
        .sort({ diameter: 1, width: 1, minPrice: 1 })
        .limit(24)
        .lean(),
      Wheel.find({ pcdLabel: w.pcdLabel, diameter: w.diameter, design: { $ne: w.design }, minPrice: { $gt: 0 } })
        .select(CARD_FIELDS)
        .sort({ offerCount: -1, minPrice: 1 })
        .limit(8)
        .lean(),
    ]);
    const { lastSeenRun: _r, key: _k, ...wheel } = w;
    wheel.offers = (wheel.offers || []).map(({ original_affiliate_url: _o, ...o }) => o).sort((a, b) => a.price - b.price);
    res.set('Cache-Control', 'public, max-age=300');
    wheel.offerCount = wheel.offers.length || wheel.offerCount;
    wheel.highlight_offers = pickHighlights(inOrder(wheel.offers), { seed: w._id });
    res.json({ wheel, variants: variants.map(toCard), similar: similar.map(toCard) });
  })
);

/** Slugs for the sitemap. */
router.get(
  '/slugs',
  handle(async (_req, res) => {
    // Sitemap = wheels that compare 2+ shops only. Single-shop wheel pages stay
    // live and linked but aren't pushed: the tyre catalogue showed that
    // pushing every thin variant ends in "Crawled – currently not indexed".
    const minOffers = Math.max(1, Number(process.env.WHEEL_SITEMAP_MIN_OFFERS) || 2);
    const rows = await Wheel.find({ minPrice: { $gt: 0 }, offerCount: { $gte: minOffers } })
      .sort({ offerCount: -1 })
      .limit(5000)
      .select('slug updatedAt -_id')
      .lean();
    res.set('Cache-Control', 'public, max-age=3600');
    res.json(rows);
  })
);

export const adminRouter = Router();
adminRouter.get('/status', adminAuth, (_req, res) => res.json(wheelImportStatus));
adminRouter.post(
  '/import',
  adminAuth,
  handle(async (_req, res) => {
    runWheelImport().catch(() => {});
    res.status(202).json({ started: true });
  })
);
