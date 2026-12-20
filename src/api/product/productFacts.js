/**
 * Facts that make each product page different from its neighbours —
 * computed from our own catalogue, never invented:
 *   - modelKey(): which products are the SAME tyre model (for the
 *     "Andere Last-/Geschwindigkeitsindex" box, which used to list other
 *     models of the same brand and size)
 *   - sizeComparison(): how this tyre's price and EU label rank among all
 *     tyres we compare in the same size (and season)
 */
const FLAG = new Set([
  'xl', 'rf', 'fr', 'mfs', 'evc', 'evr', 'ev', 'mo', 'mo1', 'mos', 'mo-s', 'ao', 'ao1', 'rg', 'fsl', 'rof', 'runflat', 'ssr',
  'ms', 'm+s', '3pmsf', '(+)', '*', 'c_s', 'cs', 'sil', 'silent', 'seal', 'sealinside', 'j', 'lr', 'tl', 'bsw', 'owl', 'rwl', 'sbl',
  'ncs', 'elt', 'a8a', 'ks', 'b', 'emt', 'zp', 'hl', 'enliten', 'dot', 'demo', 'por', 'fp', 'edr', 'edt', 'mgt', 'vol', 'n0', 'n1',
  'n2', 'n3', 'n4', 'n5', 'ro1', 'ro2', 'pncs', 'acoustic', 'contisilent', 'contiseal', 'frv', 'ow', 'c',
]);

export function modelKey(name = '', brand = '') {
  let s = String(name || '').toLowerCase();
  const b = String(brand || '').toLowerCase().trim();
  if (b && s.startsWith(b)) s = s.slice(b.length);
  s = s
    .replace(/\b(?:hl|lt|p)?\d{2,3}\s*\/\s*\d{2}\s*z?r?f?\s*\d{2}c?\b/gi, ' ') // sizes
    .replace(/\b\d{2,3}x\d{1,2}[.,]?\d{0,2}\s*r\s*\d{2}\b/gi, ' ') // 31x10.50 R15
    .replace(/(^|\s)\(?\d{2,3}\)?\s*\/?\s*\d{0,3}\s*\(?[a-z]{1,2}\)?(\/\d{2,3}\(?[a-z]{1,2}\)?)?(?=\s|$)/gi, ' ') // 91V, 103H/101H, 95(Y)
    .replace(/\b\d+pr\b/gi, ' ') // 8PR
    .replace(/[,;|]/g, ' ');
  const words = s.split(/\s+/).filter((w) => w && !FLAG.has(w));
  return words.slice(0, 2).join(' ');
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const letterRank = (v) => {
  const i = LETTERS.indexOf(String(v || '').trim().toUpperCase().charAt(0));
  return i < 0 ? null : i;
};
const db = (p) => {
  const n = Number(p?.tyre_label_info?.noise_level_db ?? String(p?.noise_class || '').match(/\d{2}/)?.[0]);
  return Number.isFinite(n) && n > 40 && n < 90 ? n : null;
};
const price = (p) => Number(p?.cheapest_offer || p?.search_price || 0) || null;

/** Share (0–100) of `others` for which better(other) is false, i.e. this product is at least as good. */
function share(others, mine, value, lowerIsBetter = true) {
  const m = value(mine);
  if (m == null) return null;
  const vals = others.map(value).filter((v) => v != null);
  if (vals.length < 5) return null;
  const atLeastAsGood = vals.filter((v) => (lowerIsBetter ? m <= v : m >= v)).length;
  return Math.round((atLeastAsGood / vals.length) * 100);
}

/**
 * peers: products in the same size (incl. the product itself is fine).
 * Returns null when there are too few to compare.
 */
export function sizeComparison(product, peers = []) {
  const season = String(product?.merchant_product_third_category || '').trim();
  const sameSeason = season ? peers.filter((p) => String(p.merchant_product_third_category || '').trim() === season) : [];
  const group = sameSeason.length >= 8 ? sameSeason : peers;
  const pool = group.filter((p) => String(p._id) !== String(product._id));
  if (pool.length < 5) return null;
  const prices = pool.map(price).filter(Boolean).sort((a, b) => a - b);
  const median = prices.length ? prices[Math.floor(prices.length / 2)] : null;
  return {
    compared: pool.length,
    season: group === sameSeason ? season : '',
    priceMedian: median,
    cheaperThanPct: share(pool, product, price, true),
    wetGripPct: share(pool, product, (p) => letterRank(p.wet_grip), true),
    fuelPct: share(pool, product, (p) => letterRank(p.fuel_class), true),
    quietPct: share(pool, product, db, true),
    myNoiseDb: db(product),
  };
}
