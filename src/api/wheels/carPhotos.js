/**
 * Real car photos for the wheel preview, from Wikimedia Commons.
 *
 * Only freely licensed files are offered (CC0, CC BY, CC BY-SA, public
 * domain — never NC/ND or "fair use"), and every use carries the author +
 * licence credit that these licences require. Commons is the legal source:
 * manufacturer or random web photos may not be used on a commercial site.
 */
import { Router } from 'express';
import CarPhoto from '../../models/carPhoto.js';
import { adminAuth } from '../../middleware/auth.js';
import { vehicleKey } from '../fitment/data.js';

const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const UA = 'ReifexaBot/1.0 (https://www.reifexa.de; info@reifexa.de)';
const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

const stripHtml = (s = '') =>
  String(s)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Licences we can use commercially with attribution. */
export function isFreeLicense(name = '') {
  const n = String(name).trim();
  if (!n) return false;
  if (/\b(NC|ND|non-?commercial|no ?deriv|fair use|copyrighted|all rights)\b/i.test(n)) return false;
  return /^(CC0|CC[ -]BY(-SA)?\b|Public domain|PD\b|PD-)/i.test(n);
}

/** Commons API page → candidate (or null when not usable). */
export function toCandidate(page) {
  const ii = page?.imageinfo?.[0];
  if (!ii) return null;
  const meta = ii.extmetadata || {};
  const license = stripHtml(meta.LicenseShortName?.value);
  if (!isFreeLicense(license)) return null;
  if (!/^image\/(jpeg|png|webp)$/i.test(ii.mime || 'image/jpeg')) return null;
  if ((ii.width || 0) < 900 || (ii.width || 0) < (ii.height || 0)) return null; // landscape, big enough
  const title = String(page.title || '').replace(/^File:/, '');
  return {
    title,
    url: ii.thumburl || ii.url,
    original: ii.url,
    pageUrl: ii.descriptionurl,
    width: ii.thumbwidth || ii.width,
    height: ii.thumbheight || ii.height,
    license,
    licenseUrl: stripHtml(meta.LicenseUrl?.value),
    artist: stripHtml(meta.Artist?.value).slice(0, 160) || 'Wikimedia Commons',
    // straight side views first: those are the ones where wheels are round
    side: /\b(side|profile|seite|seitenansicht|lateral|left|right|links|rechts)\b/i.test(title) && !/\b(rear|front|heck|front-?side|3\/4)\b/i.test(title),
  };
}

async function commonsSearch(query, limit = 24) {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${query} filetype:bitmap`,
    gsrlimit: String(limit),
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiurlwidth: '1280',
    iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist',
  });
  const res = await fetch(`${COMMONS}?${params}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`Commons ${res.status}`);
  const j = await res.json();
  return Object.values(j?.query?.pages || {});
}

export async function findCandidates(make, model) {
  const name = `${make} ${model}`.trim();
  const queries = [`${name} side view`, `${name} profile`, `${name} seitenansicht`, name];
  const seen = new Set();
  const out = [];
  for (const q of queries) {
    let pages = [];
    try {
      pages = await commonsSearch(q);
    } catch {
      continue;
    }
    for (const p of pages) {
      const c = toCandidate(p);
      if (c && !seen.has(c.title)) {
        seen.add(c.title);
        out.push(c);
      }
    }
    if (out.filter((c) => c.side).length >= 12) break;
  }
  return out.sort((a, b) => Number(b.side) - Number(a.side)).slice(0, 36);
}

const pub = (p) =>
  p && {
    make: p.make,
    model: p.model,
    url: p.url,
    pageUrl: p.pageUrl,
    width: p.width,
    height: p.height,
    license: p.license,
    licenseUrl: p.licenseUrl,
    artist: p.artist,
    front: p.front,
    rear: p.rear,
    r: p.r,
    squash: p.squash || 1,
    rimR: p.rimR || p.r * 0.66,
    rimInch: p.rimInch || 17,
    body: p.body || 'kompakt',
  };

const BODIES = ['kleinwagen', 'kompakt', 'limousine', 'kombi', 'suv', 'van'];

const inRange = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;

export function validPhoto(b = {}) {
  return (
    typeof b.make === 'string' &&
    b.make.trim() &&
    typeof b.model === 'string' &&
    b.model.trim() &&
    /^https:\/\/upload\.wikimedia\.org\//.test(String(b.url || '')) &&
    /^https:\/\/commons\.wikimedia\.org\//.test(String(b.pageUrl || '')) &&
    isFreeLicense(b.license) &&
    ['front', 'rear'].every((k) => inRange(b[k]?.x, 0, 1) && inRange(b[k]?.y, 0, 1)) &&
    inRange(b.r, 0.01, 0.3) &&
    (b.squash === undefined || inRange(b.squash, 0.5, 1.2)) &&
    (b.rimR === undefined || (inRange(b.rimR, 0.005, 0.3) && b.rimR < b.r)) &&
    (b.rimInch === undefined || inRange(b.rimInch, 13, 24)) &&
    (b.body === undefined || BODIES.includes(b.body))
  );
}

export const router = Router();
// all approved photos (small list) — powers the "Echtes Auto" picker
router.get(
  '/car-photos',
  handle(async (_req, res) => {
    const rows = await CarPhoto.find().sort({ make: 1, model: 1 }).limit(500).lean();
    res.set('Cache-Control', 'public, max-age=900');
    res.json({ photos: rows.map((p) => ({ key: p.key, ...pub(p) })) });
  })
);
router.get(
  '/car-photo',
  handle(async (req, res) => {
    const key = vehicleKey(req.query.make, req.query.model);
    let p = await CarPhoto.findOne({ key }).lean();
    // "Golf 7" → fall back to "Golf" if only the base model has a photo
    if (!p) {
      const base = String(req.query.model || '').replace(/\s*(\d+|[IVX]+|mk\s?\d+|\(.*\))\s*$/i, '').trim();
      if (base && base !== req.query.model) p = await CarPhoto.findOne({ key: vehicleKey(req.query.make, base) }).lean();
    }
    res.set('Cache-Control', 'public, max-age=3600');
    if (!p) return res.status(404).json({ error: 'not_found' });
    res.json(pub(p));
  })
);

export const adminRouter = Router();
adminRouter.get(
  '/car-photos',
  adminAuth,
  handle(async (_req, res) => {
    const rows = await CarPhoto.find().sort({ updatedAt: -1 }).limit(500).lean();
    res.json(rows.map((p) => ({ ...pub(p), key: p.key, updatedAt: p.updatedAt })));
  })
);
adminRouter.get(
  '/car-photo/candidates',
  adminAuth,
  handle(async (req, res) => {
    const make = String(req.query.make || '').trim().slice(0, 40);
    const model = String(req.query.model || '').trim().slice(0, 60);
    if (!make || !model) return res.status(400).json({ error: 'make_model_required' });
    res.json({ candidates: await findCandidates(make, model) });
  })
);
adminRouter.put(
  '/car-photo',
  adminAuth,
  handle(async (req, res) => {
    const b = req.body || {};
    if (!validPhoto(b)) return res.status(400).json({ error: 'invalid_photo' });
    const doc = {
      key: vehicleKey(b.make, b.model),
      make: b.make.trim(),
      model: b.model.trim(),
      title: String(b.title || '').slice(0, 300),
      url: b.url,
      pageUrl: b.pageUrl,
      width: Number(b.width) || undefined,
      height: Number(b.height) || undefined,
      license: b.license,
      licenseUrl: String(b.licenseUrl || '').slice(0, 300),
      artist: String(b.artist || '').slice(0, 160),
      front: b.front,
      rear: b.rear,
      r: b.r,
      squash: b.squash ?? 1,
      rimR: b.rimR ?? b.r * 0.66,
      rimInch: b.rimInch ?? 17,
      body: b.body || 'kompakt',
      approvedBy: req.admin?.email || req.user?.email || 'ops',
    };
    const saved = await CarPhoto.findOneAndUpdate({ key: doc.key }, { $set: doc }, { upsert: true, new: true }).lean();
    res.json({ key: saved.key, ...pub(saved) });
  })
);
adminRouter.delete(
  '/car-photo/:key',
  adminAuth,
  handle(async (req, res) => {
    await CarPhoto.deleteOne({ key: String(req.params.key).slice(0, 120) });
    res.json({ ok: true });
  })
);
