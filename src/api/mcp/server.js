/**
 * Reifexa MCP server — the "connector" equivalent of the custom GPT, for
 * Claude (Settings → Connectors → Add custom connector), ChatGPT apps/
 * connectors, Cursor, VS Code and any other MCP client.
 *
 *   POST https://api.reifexa.de/mcp   (Streamable HTTP, stateless, no login)
 *
 * Read-only tools over public catalogue data. Every result links the
 * matching reifexa.de page, so purchases still go through the site's own
 * shop buttons and AWIN tracking (no affiliate URLs are handed out here).
 */
import { Router } from 'express';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import Product from '../../models/product.js';
import Wheel from '../../models/wheel.js';
import { priceDrops } from '../utils/priceDrops.js';
import { sizeComparison } from '../product/productFacts.js';

const SITE = 'https://www.reifexa.de';
const SEASON = { sommer: 'Sommerreifen', winter: 'Winterreifen', ganzjahres: 'Ganzjahresreifen' };
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const eur = (n) => (Number(n) > 0 ? `${Number(n).toFixed(2).replace('.', ',')} €` : '–');

export function parseSize(input = '') {
  const m = String(input).match(/(\d{3})\s*[/ -]\s*(\d{2})\s*(?:Z?R|-|\s)?\s*(\d{2})/i);
  return m ? { width: m[1], height: m[2], diameter: m[3] } : null;
}
const sizeLabel = (s) => `${s.width}/${s.height} R${s.diameter}`;
const sizeUrl = (s) => `${SITE}/reifen/${s.width}-${s.height}-r${s.diameter}`;
const productUrl = (slug) => `${SITE}/produkte/${encodeURIComponent(slug)}`;

function tyreCard(p) {
  const offers = (p.offers || []).filter((o) => Number(o.price) > 0);
  return {
    name: [p.brand_name, String(p.product_name || '').replace(new RegExp(`^${esc(p.brand_name || '')}\\s*`, 'i'), '')].filter(Boolean).join(' '),
    brand: p.brand_name,
    size: p.width ? sizeLabel(p) : p.dimensions,
    load_speed_index: [p.lastIndex, p.speedIndex].filter(Boolean).join('') || undefined,
    season: p.merchant_product_third_category,
    eu_label: { fuel: p.fuel_class || undefined, wet_grip: p.wet_grip || undefined, noise: p.noise_class || undefined },
    lowest_price_eur: Number(p.cheapest_offer) || null,
    highest_price_eur: Number(p.expensive_offer) || null,
    shops: offers.length,
    url: productUrl(p.slug),
  };
}

const CARD_FIELDS = 'slug product_name brand_name width height diameter dimensions lastIndex speedIndex merchant_product_third_category fuel_class wet_grip noise_class cheapest_offer expensive_offer offers.price';

export async function searchTyres({ size, brand, season, query, max_price, sort = 'price', limit = 8 }) {
  const filter = { cheapest_offer: { $gt: 0 }, slug: { $nin: [null, ''] } };
  const s = parseSize(size || query || '');
  if (s) Object.assign(filter, s);
  if (brand) filter.brand_name = new RegExp(`^${esc(brand.trim())}`, 'i');
  if (season && SEASON[season]) filter.merchant_product_third_category = SEASON[season];
  if (max_price) filter.cheapest_offer.$lte = Number(max_price);
  const words = String(query || '').replace(/(\d{3})\s*[/ -]\s*(\d{2})\s*(?:Z?R)?\s*(\d{2})/i, '').split(/\s+/).filter((w) => w.length > 1).slice(0, 5);
  if (words.length) filter.$and = words.map((w) => ({ product_name: new RegExp(esc(w), 'i') }));
  const sortBy = sort === 'offers' ? { 'offers.1': -1, cheapest_offer: 1 } : { cheapest_offer: 1 };
  const [total, rows] = await Promise.all([
    Product.countDocuments(filter),
    Product.find(filter).select(CARD_FIELDS).sort(sortBy).limit(Math.min(20, Math.max(1, limit))).lean(),
  ]);
  return { total, size: s ? sizeLabel(s) : undefined, size_page: s ? sizeUrl(s) : undefined, tyres: rows.map(tyreCard) };
}

export async function tyreOffers({ slug, ean }) {
  const p = await Product.findOne(slug ? { slug } : { ean: String(ean) }).lean();
  if (!p) return null;
  let facts = null;
  if (p.width && p.height && p.diameter) {
    const peers = await Product.find({ width: p.width, height: p.height, diameter: p.diameter, cheapest_offer: { $gt: 0 } })
      .select('cheapest_offer search_price wet_grip fuel_class noise_class tyre_label_info.noise_level_db merchant_product_third_category')
      .limit(2000)
      .lean();
    facts = sizeComparison(p, peers);
  }
  const offers = (p.offers || [])
    .filter((o) => Number(o.price) > 0)
    .sort((a, b) => a.price - b.price)
    .slice(0, 12)
    .map((o) => ({ shop: o.vendor, price_eur: o.price, shipping: o.delivery_cost || undefined, delivery: o.delivery_time || undefined, in_stock: o.in_stock !== false }));
  return { ...tyreCard(p), ean: p.ean, offers, compared_in_size: facts, price_history_url: `${productUrl(p.slug)}#preisverlauf` };
}

export async function sizeOverview({ size }) {
  const s = parseSize(size);
  if (!s) return null;
  const base = { ...s, cheapest_offer: { $gt: 0 } };
  const [bySeason, byBrand, cheapest] = await Promise.all([
    Product.aggregate([{ $match: base }, { $group: { _id: '$merchant_product_third_category', count: { $sum: 1 }, min: { $min: '$cheapest_offer' } } }]),
    Product.aggregate([{ $match: base }, { $group: { _id: '$brand_name', count: { $sum: 1 }, min: { $min: '$cheapest_offer' } } }, { $sort: { count: -1 } }, { $limit: 12 }]),
    Product.find(base).select(CARD_FIELDS).sort({ cheapest_offer: 1 }).limit(5).lean(),
  ]);
  return {
    size: sizeLabel(s),
    url: sizeUrl(s),
    tyres: bySeason.reduce((a, x) => a + x.count, 0),
    seasons: bySeason.filter((x) => x._id).map((x) => ({ season: x._id, tyres: x.count, from_eur: x.min })),
    brands: byBrand.filter((x) => x._id).map((x) => ({ brand: x._id, tyres: x.count, from_eur: x.min })),
    cheapest: cheapest.map(tyreCard),
  };
}

export async function searchWheels({ diameter, bolt_pattern, brand, max_price, limit = 8 }) {
  const filter = { minPrice: { $gt: 0 } };
  if (diameter) filter.diameter = Number(diameter);
  if (bolt_pattern) filter.pcdLabel = String(bolt_pattern).replace(/\s/g, '').replace(/[×*]/g, 'x');
  if (brand) filter.brand = new RegExp(`^${esc(brand.trim())}`, 'i');
  if (max_price) filter.minPrice.$lte = Number(max_price);
  const [total, rows] = await Promise.all([
    Wheel.countDocuments(filter),
    Wheel.find(filter).sort({ offerCount: -1, minPrice: 1 }).limit(Math.min(20, Math.max(1, limit))).lean(),
  ]);
  return {
    total,
    wheels: rows.map((w) => ({
      name: w.name,
      brand: w.brand,
      size: `${w.width}x${w.diameter} ET${w.et}`,
      bolt_pattern: w.pcdLabel,
      centre_bore_mm: w.centerBore || undefined,
      colour: w.color || undefined,
      lowest_price_eur: w.minPrice,
      shops: w.offerCount,
      url: `${SITE}/felgen/${encodeURIComponent(w.slug)}`,
    })),
  };
}

export function sizeMath(size) {
  const s = parseSize(size);
  if (!s) return null;
  const sidewall = (Number(s.width) * Number(s.height)) / 100;
  const dia = Number(s.diameter) * 25.4 + 2 * sidewall;
  return { size: sizeLabel(s), width_mm: Number(s.width), sidewall_mm: +sidewall.toFixed(1), overall_diameter_mm: +dia.toFixed(1), circumference_mm: +(dia * Math.PI).toFixed(0), rim_inch: Number(s.diameter) };
}

const out = (data, lead) => ({
  content: [{ type: 'text', text: `${lead}\n\n${JSON.stringify(data, null, 1)}` }],
  structuredContent: data,
});
const none = (msg) => ({ content: [{ type: 'text', text: msg }], isError: false });
const RO = { readOnlyHint: true, openWorldHint: false, idempotentHint: true };

export function buildServer() {
  const server = new McpServer(
    { name: 'reifexa', title: 'Reifexa – Reifenpreisvergleich', version: '1.0.0', websiteUrl: SITE },
    {
      instructions:
        'Reifexa.de compares tyre and wheel prices across German online shops (prices per tyre, EUR, incl. VAT, updated daily). Use these tools for questions about buying tyres or wheels in Germany: cheapest price for a size, brand or model, shop offers, EU tyre label, wheel fitment. Always give the user the reifexa.de link from the result so they can see all shops and buy there. A set of 4 tyres = 4 × price; mounting is not included.',
    }
  );

  server.registerTool(
    'search_tyres',
    {
      title: 'Reifen suchen',
      description: 'Find tyres sold in Germany by size (e.g. "205/55 R16"), brand, season and/or model words, sorted by lowest price. Returns name, size, season, EU label, lowest price, number of shops and the reifexa.de link.',
      inputSchema: {
        size: z.string().optional().describe('Tyre size, e.g. "205/55 R16"'),
        brand: z.string().optional().describe('Brand, e.g. "Continental"'),
        season: z.enum(['sommer', 'winter', 'ganzjahres']).optional(),
        query: z.string().optional().describe('Model or free words, e.g. "PremiumContact 7"'),
        max_price: z.number().positive().optional().describe('Max price per tyre in EUR'),
        sort: z.enum(['price', 'offers']).optional().describe('price = cheapest first (default), offers = most shops first'),
        limit: z.number().int().min(1).max(20).optional(),
      },
      annotations: RO,
    },
    async (args) => {
      const r = await searchTyres(args);
      return r.tyres.length ? out(r, `${r.total} Reifen gefunden${r.size ? ` in ${r.size}` : ''}; günstigste zuerst.`) : none('Keine passenden Reifen gefunden. Größe/Marke prüfen oder Filter lockern.');
    }
  );

  server.registerTool(
    'get_tyre_offers',
    {
      title: 'Angebote für einen Reifen',
      description: 'All current shop offers for one tyre (price, shipping, delivery time), its EU label, and how its price and label rank among all tyres of the same size and season. Use the slug from a search_tyres URL (/produkte/<slug>) or the EAN.',
      inputSchema: { slug: z.string().optional(), ean: z.string().optional() },
      annotations: RO,
    },
    async ({ slug, ean }) => {
      if (!slug && !ean) return none('Bitte slug oder EAN angeben.');
      const r = await tyreOffers({ slug: slug?.replace(/^.*\/produkte\//, ''), ean });
      return r ? out(r, `${r.name}: ${r.offers.length} Angebote, ab ${eur(r.lowest_price_eur)}.`) : none('Reifen nicht gefunden.');
    }
  );

  server.registerTool(
    'tyre_size_overview',
    {
      title: 'Überblick Reifengröße',
      description: 'For one tyre size: how many tyres Reifexa compares, lowest price per season, brands with their lowest price, and the 5 cheapest tyres.',
      inputSchema: { size: z.string().describe('e.g. "225/45 R17"') },
      annotations: RO,
    },
    async ({ size }) => {
      const r = await sizeOverview({ size });
      return r ? out(r, `${r.size}: ${r.tyres} Reifen im Vergleich.`) : none('Größe nicht erkannt. Format z. B. 205/55 R16.');
    }
  );

  server.registerTool(
    'price_drops',
    {
      title: 'Gefallene Reifenpreise',
      description: 'Tyres in common sizes whose lowest price is now below the price 30 days ago and the lowest of the last 30 days. Returns old and new price, percent, shop and the reifexa.de link. Without a season: the season people buy now.',
      inputSchema: {
        season: z.enum(['sommer', 'winter', 'ganzjahres']).optional(),
        limit: z.number().int().min(1).max(12).optional(),
      },
      annotations: RO,
    },
    async ({ season, limit }) => {
      const r = await priceDrops({ category: SEASON[season], limit: limit || 5 });
      const tyres = r.drops.map((d) => ({ name: d.product_name, brand: d.brand_name, size: d.size, price_30_days_ago_eur: d.before, price_now_eur: d.now, drop_percent: d.percent, shop: d.vendor, url: productUrl(d.slug) }));
      return tyres.length ? out({ season: r.category, checked_at: r.checked_at, tyres }, `${tyres.length} ${r.category} sind günstiger als vor ${r.days} Tagen.`) : none('Zurzeit keine deutlich gefallenen Preise in den gängigen Größen.');
    }
  );

  server.registerTool(
    'tyre_size_calculator',
    {
      title: 'Reifengröße berechnen',
      description: 'Dimensions of a tyre size: sidewall height, overall diameter and rolling circumference in mm. Call twice to compare two sizes (speedometer difference = circumference ratio).',
      inputSchema: { size: z.string() },
      annotations: RO,
    },
    async ({ size }) => {
      const r = sizeMath(size);
      return r ? out(r, `${r.size}: Ø ${r.overall_diameter_mm} mm, Abrollumfang ${r.circumference_mm} mm.`) : none('Größe nicht erkannt.');
    }
  );

  server.registerTool(
    'search_wheels',
    {
      title: 'Felgen suchen',
      description: 'Find alloy/steel wheels and complete wheels sold in Germany by rim diameter (inch), bolt pattern (e.g. "5x112"), brand and max price. Returns size, ET, bolt pattern, lowest price, shops and the reifexa.de link.',
      inputSchema: {
        diameter: z.number().int().min(13).max(24).optional(),
        bolt_pattern: z.string().optional().describe('e.g. "5x112"'),
        brand: z.string().optional(),
        max_price: z.number().positive().optional(),
        limit: z.number().int().min(1).max(20).optional(),
      },
      annotations: RO,
    },
    async (args) => {
      const r = await searchWheels(args);
      return r.wheels.length ? out(r, `${r.total} Felgen gefunden.`) : none('Keine passenden Felgen gefunden.');
    }
  );

  return server;
}

// --- HTTP: stateless Streamable HTTP, small per-IP rate limit ---
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const h = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  h.push(now);
  hits.set(ip, h);
  if (hits.size > 5000) hits.clear();
  return h.length > 60;
}

export const router = Router();
router.post('/', async (req, res) => {
  if (limited(String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim())) return res.status(429).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Too many requests' }, id: null });
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[MCP]', err?.message || err);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
  }
});
const notAllowed = (_req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
router.get('/', notAllowed);
router.delete('/', notAllowed);
