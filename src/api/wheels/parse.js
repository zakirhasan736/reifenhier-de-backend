/**
 * Wheel (Felge / Komplettrad) spec parsing from AWIN feed rows.
 *
 * Shops write specs in many ways, e.g.
 *   "Borbet Y 8x18 ET45 5x112 ML57,1 black glossy"
 *   "RONAL R70-blue 7,5x17 ET35 5x112 76,1 jetblack-matt"
 *   "8Jx18 H2 LK 5/112 ET 45"   ·   "18x8.0 ET45 5x114.3"
 * We read the product name first, then description/specifications/custom
 * fields, and only keep rows where at least diameter, width and bolt pattern
 * are known — otherwise "which wheel fits" can't be answered.
 */

const num = (s) => (s == null ? NaN : Number(String(s).replace(',', '.')));
const round1 = (n) => Math.round(n * 10) / 10;

const SIZE = /(?<![\d.,])(\d{1,2}(?:[.,]\d{1,2})?)\s*J?\s*[xX×]\s*(\d{1,2}(?:[.,]\d{1,2})?)(?:\s*(?:H2|H|Zoll|"|″))?(?![\d.,]|\s*[xX×])/g;
const ET = /\b(?:ET|Einpresstiefe|Offset)\s*[:=]?\s*(-?\s?\d{1,3}(?:[.,]\d)?)\s*(?:mm)?\b/i;
const PCD = /(?:\b(?:LK|Lochkreis|PCD|Lochzahl\/Lochkreis)\s*[:=]?\s*)?(?<![\d.,])([3-8])\s*[xX×/]\s*(9[89]|1\d\d|2[0-1]\d)(?:[.,](\d))?(?![\d])/;
const CB_LABELLED = /\b(?:ML|MLB|NB|CB|Mittenloch|Mittenlochbohrung|Nabenbohrung|Zentrierung|Zentrierbohrung|Bohrung)\s*[:=]?\s*(\d{2,3}(?:[.,]\d{1,2})?)\s*(?:mm)?/i;
const CB_BARE = /(?<![\d.,x×/])(5[4-9]|6\d|7\d|8\d|9\d|1[0-2]\d)[.,](\d{1,2})(?![\d])/;
const TYRE = /\b(\d{3})\s*\/\s*(\d{2})\s*Z?R\s*(\d{2})\b/i;
const LOAD = /\b(?:Traglast|Tragfähigkeit|Radlast|Load)\s*[:=]?\s*(\d{3,4})\s*kg/i;
const CERT = /\b(ABE|EG-?ABE|KBA[\s-]?\d{3,6}|Teilegutachten|TÜV-?Gutachten|ECE[-\s]?R124)\b/i;

export const COLOR_GROUPS = [
  { group: 'Schwarz', re: /schwarz|black|jetblack|nero|noir|anthrazit-?schwarz/i },
  { group: 'Grau / Anthrazit', re: /anthrazit|gunmetal|graphit|grau|grey|gray|titan|dark ?silver|himalaya/i },
  { group: 'Silber', re: /silber|silver|argent|hyper ?silver|brillantsilber/i },
  { group: 'Poliert / Chrom', re: /polier|polished|chrom|chrome|diamond ?cut|glanzgedreht|machined|frontkopiert/i },
  { group: 'Bronze / Gold', re: /bronze|gold|kupfer|copper|champagner/i },
  { group: 'Weiß', re: /wei(ß|ss)|white/i },
  { group: 'Farbig', re: /\b(rot|red|blau|blue|grün|green|orange|gelb|yellow)\b/i },
];

const FINISH = [
  { re: /glänzend|glossy|gloss|hochglanz/i, label: 'glänzend' },
  { re: /\bmatt\b|matte|seidenmatt|satin/i, label: 'matt' },
];

/** All text a shop might put specs into, name first. */
export function rowText(row = {}) {
  return [
    row.product_name,
    row.product_short_description,
    row.specifications,
    row.description,
    row.colour,
    row.dimensions,
    ...Array.from({ length: 9 }, (_, i) => row[`custom_${i + 1}`]),
    row.product_model,
    row.model_number,
  ]
    .filter((v) => v != null && String(v).trim())
    .map(String)
    .join(' · ');
}

function parseSize(text) {
  for (const m of text.matchAll(SIZE)) {
    const a = num(m[1]);
    const b = num(m[2]);
    // width first (8x18) or diameter first (18x8)
    if (a >= 3.5 && a <= 13 && b >= 12 && b <= 24 && Number.isInteger(b * 2)) return { width: a, diameter: b };
    if (b >= 3.5 && b <= 13 && a >= 12 && a <= 24 && Number.isInteger(a * 2)) return { width: b, diameter: a };
  }
  return null;
}

export function parseWheelSpecs(row = {}) {
  const name = String(row.product_name || '');
  const text = rowText(row);
  const size = parseSize(name) || parseSize(text);
  const etM = name.match(ET) || text.match(ET);
  const et = etM ? num(etM[1].replace(/\s/g, '')) : NaN;
  const pcdM = name.match(PCD) || text.match(PCD);
  const bolts = pcdM ? Number(pcdM[1]) : NaN;
  const pcd = pcdM ? num(`${pcdM[2]}${pcdM[3] ? `.${pcdM[3]}` : ''}`) : NaN;

  let centerBore = NaN;
  const cbL = name.match(CB_LABELLED) || text.match(CB_LABELLED);
  if (cbL) centerBore = num(cbL[1]);
  else {
    // a bare "57,1" / "76.1" after the bolt pattern in the name
    const afterPcd = pcdM ? name.slice(name.indexOf(pcdM[0]) + pcdM[0].length) : name;
    const cbB = afterPcd.match(CB_BARE);
    if (cbB) centerBore = num(`${cbB[1]}.${cbB[2]}`);
  }
  if (!(centerBore >= 50 && centerBore <= 130)) centerBore = NaN;

  const colourText = String(row.colour || '').trim() || name;
  const colorGroup = (COLOR_GROUPS.find((c) => c.re.test(colourText)) || COLOR_GROUPS.find((c) => c.re.test(name)))?.group || '';
  const finish = FINISH.find((f) => f.re.test(colourText) || f.re.test(name))?.label || '';

  const isComplete = /komplettr|kompletträd|complete wheel|radsatz|räder\s+mit\s+reifen/i.test(text) || TYRE.test(name);
  const type = isComplete ? 'komplettrad' : /stahl|steel|\bkronprinz\b/i.test(text) ? 'stahl' : 'alu';
  const tyre = TYRE.exec(name) || (isComplete ? TYRE.exec(text) : null);
  const load = text.match(LOAD);
  const cert = text.match(CERT);

  return {
    width: size ? size.width : NaN,
    diameter: size ? size.diameter : NaN,
    et: Number.isFinite(et) && et >= -60 && et <= 120 ? et : NaN,
    bolts,
    pcd: Number.isFinite(pcd) ? round1(pcd) : NaN,
    centerBore: Number.isFinite(centerBore) ? round1(centerBore) : NaN,
    colorGroup,
    finish,
    color: String(row.colour || '').trim(),
    type,
    tyreSize: tyre ? `${tyre[1]}/${tyre[2]} R${tyre[3]}` : '',
    loadKg: load ? Number(load[1]) : NaN,
    certificate: cert ? cert[1].toUpperCase().replace(/\s+/g, ' ') : '',
  };
}

export const pcdLabel = (bolts, pcd) =>
  Number.isFinite(bolts) && Number.isFinite(pcd) ? `${bolts}x${String(pcd).replace('.', ',')}` : '';

const CATEGORY_FIELDS = [
  'category_name',
  'merchant_category',
  'merchant_product_category_path',
  'merchant_product_second_category',
  'merchant_product_third_category',
  'product_type',
];

/** Row is a car wheel (rim or complete wheel) we can describe. */
export function isWheelRow(row = {}, { dedicatedFeed = false } = {}) {
  const cat = CATEGORY_FIELDS.map((k) => row[k] || '').join(' ');
  const name = String(row.product_name || '');
  const wheelWord = /(alu|stahl|leichtmetall)?felge|komplettr|räder|\bwheels?\b|\brims?\b/i;
  const looksWheel = wheelWord.test(cat) || wheelWord.test(name);
  if (!dedicatedFeed && !looksWheel) return false;
  // never motorcycle/bicycle/truck/accessories
  if (/motorrad|fahrrad|bike|lkw|nutzfahrzeug|felgenschloss|radschraube|radmutter|zentrierring|felgenbaum|reinigung|zubehör/i.test(`${cat} ${name}`)) return false;
  const s = parseWheelSpecs(row);
  return Number.isFinite(s.diameter) && Number.isFinite(s.width) && Number.isFinite(s.bolts) && Number.isFinite(s.pcd);
}

const SPEC_TOKENS = [
  /\b\d{1,2}(?:[.,]\d{1,2})?\s*J?\s*[xX×]\s*\d{1,2}(?:[.,]\d{1,2})?\s*(?:H2|H)?\b/g,
  /\bET\s*[:=]?\s*-?\d{1,3}(?:[.,]\d)?\s*(?:mm)?/gi,
  /\b(?:LK|PCD)?\s*[3-8]\s*[xX×/]\s*\d{2,3}(?:[.,]\d)?\b/gi,
  /\b(?:ML|MLB|NB|CB)\s*[:=]?\s*\d{2,3}(?:[.,]\d{1,2})?/gi,
  /\b\d{2,3}[.,]\d{1,2}\b/g,
  /\b\d{3}\s*\/\s*\d{2}\s*Z?R\s*\d{2}\b.*$/i,
  /\b(alufelgen?|felgen?|kompletträder|komplettrad|stahlfelgen?|zoll)\b/gi,
];

/** "Borbet Y 8x18 ET45 5x112 ML57,1 black glossy" → design "Y". */
export function designName(row = {}, brand = '') {
  let s = String(row.product_name || '');
  if (brand) s = s.replace(new RegExp(`^\\s*${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'i'), '');
  for (const re of SPEC_TOKENS) s = s.replace(re, ' ');
  for (const c of COLOR_GROUPS) s = s.replace(new RegExp(`\\b(${c.re.source})[\\w-]*`, 'gi'), ' ');
  s = s.replace(/\b(high|glänzend|glossy|gloss|matt|matte|hochglanz|front|lip|poliert|polished|mirror|face|frontkopiert)\b/gi, ' ');
  return s.replace(/[|·,;/]+/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s-]+|[\s-]+$/g, '').trim();
}
