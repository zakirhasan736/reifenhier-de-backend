/**
 * Wheel import from AWIN product feeds.
 *
 *   Main feed (default, no setting needed): the regular AWIN tyre import
 *   (importAWINCsv) reads the same CSV once and hands every wheel row to
 *   importWheelsFromRows() — so wheels arrive with every tyre import
 *   (cron, manual upload, zip). AWIN_IMPORT_WHEELS=0 turns that off.
 *
 *   AWIN_WHEEL_FEED_IDS=12345,67890   optional extra wheel-only feeds,
 *                                     imported by their own 6-hourly cron
 *                                     (AWIN → Toolbox → Create-a-Feed lists them)
 *   AWIN_CSV_URL                      used as template (apikey, cid, columns)
 *   AWIN_WHEEL_SCAN_ALL=1             also pick wheel rows out of every row
 *                                     of these feeds' mixed shop feeds
 *
 * Rows are grouped per wheel (EAN, else brand|design|size|ET|PCD|colour);
 * each shop becomes an offer with the same cloaked AWIN link as tyres, so
 * /to → /r/:token click tracking, clickref and bot filtering are unchanged.
 */
import fs from 'fs';
import csv from 'csv-parser';
import cron from 'node-cron';
import crypto from 'crypto';
import Wheel from '../../models/wheel.js';
import affiliateCloak from '../utils/affiliateCloak.js';
import { findLogo } from '../utils/logoFinder.js';
import { getVendorPaymentIcons } from '../utils/vendorPaymentIcons.js';
import { detectCsvSeparator } from '../utils/awinCsv.js';
import { collectFeedImages, pickAwinImageUrl, dedupeOffers, hasAwinAffiliateLink, pickOfferPrice, pickDescription } from '../utils/offerUtils.js';
import { parseInStock, dropOutOfStockWhenAlternatives } from '../utils/offerPricing.js';
import { parseFeedUrl, buildFeedUrl, downloadAwinFeed } from '../utils/awinFeedDownload.js';
import { parseWheelSpecs, isWheelRow, designName, pcdLabel } from './parse.js';

const slugPart = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const fmt = (n) => String(n).replace('.', '-');

export function wheelKey(row, s) {
  const ean = String(row.ean || row.product_GTIN || row.upc || '').replace(/\D/g, '');
  if (ean.length >= 8) return `ean:${ean}`;
  const brand = slugPart(row.brand_name);
  return ['spec', brand, slugPart(designName(row, row.brand_name)), s.width, s.diameter, s.et, s.bolts, s.pcd, slugPart(s.color || s.colorGroup)].join('|');
}

export function wheelSlug(doc) {
  const hash = crypto.createHash('sha1').update(doc.key).digest('hex').slice(0, 6);
  return [
    slugPart(doc.brand),
    slugPart(doc.design) || 'felge',
    `${fmt(doc.width)}x${fmt(doc.diameter)}`,
    Number.isFinite(doc.et) ? `et${doc.et}` : '',
    doc.pcdLabel ? slugPart(doc.pcdLabel) : '',
    slugPart(doc.color || doc.colorGroup),
    hash,
  ]
    .filter(Boolean)
    .join('-')
    .replace(/-{2,}/g, '-');
}

function buildOffer(row) {
  const price = pickOfferPrice(row);
  const url = row.aw_deep_link;
  return {
    vendor: row.merchant_name,
    vendor_id: String(row.merchant_id || ''),
    vendor_logo: findLogo('vendors', row.merchant_name),
    product_name: row.product_name,
    price: typeof price === 'number' && price > 0 ? price : 0,
    currency: row.currency || 'EUR',
    payment_icons: getVendorPaymentIcons(row.merchant_name),
    original_affiliate_url: url,
    affiliate_product_cloak_url: url ? affiliateCloak.encodeAffiliateUrl(url) : null,
    delivery_cost: row.delivery_cost,
    delivery_time: row.delivery_time,
    merchant_deep_link: row.merchant_deep_link,
    in_stock: parseInStock(row.in_stock),
    aw_product_id: String(row.aw_product_id || ''),
  };
}

/** Pure: feed rows → wheel documents (tested without a database). */
export function buildWheelDocs(rows, { dedicatedFeed = true } = {}) {
  const groups = new Map();
  let skipped = 0;
  for (const row of rows) {
    if (!hasAwinAffiliateLink(row) || !isWheelRow(row, { dedicatedFeed })) {
      skipped++;
      continue;
    }
    const s = parseWheelSpecs(row);
    const key = wheelKey(row, s);
    if (!groups.has(key)) groups.set(key, { key, specs: s, rows: [] });
    groups.get(key).rows.push(row);
  }
  const docs = [];
  for (const { key, specs: s, rows: list } of groups.values()) {
    const master = list[0];
    const offers = dropOutOfStockWhenAlternatives(dedupeOffers(list.map(buildOffer))).filter((o) => o.price > 0);
    if (!offers.length) continue;
    offers.sort((a, b) => a.price - b.price);
    const images = orderWheelImages(collectFeedImages(list, master));
    // fill specs another shop wrote down when the first one didn't
    const merged = { ...s };
    for (const r of list.slice(1)) {
      const o = parseWheelSpecs(r);
      for (const k of ['et', 'centerBore', 'loadKg']) if (!Number.isFinite(merged[k]) && Number.isFinite(o[k])) merged[k] = o[k];
      for (const k of ['colorGroup', 'finish', 'color', 'certificate', 'tyreSize']) if (!merged[k] && o[k]) merged[k] = o[k];
    }
    const brand = String(master.brand_name || '').trim();
    const doc = {
      key,
      ean: key.startsWith('ean:') ? key.slice(4) : '',
      name: String(master.product_name || '').trim(),
      brand,
      design: designName(master, brand),
      type: merged.type,
      color: merged.color,
      colorGroup: merged.colorGroup,
      finish: merged.finish,
      width: merged.width,
      diameter: merged.diameter,
      et: Number.isFinite(merged.et) ? merged.et : undefined,
      bolts: merged.bolts,
      pcd: merged.pcd,
      pcdLabel: pcdLabel(merged.bolts, merged.pcd),
      centerBore: Number.isFinite(merged.centerBore) ? merged.centerBore : undefined,
      tyreSize: merged.tyreSize || undefined,
      loadKg: Number.isFinite(merged.loadKg) ? merged.loadKg : undefined,
      certificate: merged.certificate || undefined,
      image: images[0] || pickAwinImageUrl(master, []) || '',
      images: images.slice(0, 8),
      description: pickDescription(list, ''),
      offers,
      minPrice: offers[0].price,
      maxPrice: offers[offers.length - 1].price,
      offerCount: offers.length,
      inStock: offers.some((o) => o.in_stock !== false),
    };
    doc.slug = wheelSlug(doc);
    docs.push(doc);
  }
  return { docs, skipped, groups: groups.size };
}

function readCsv(filePath) {
  return new Promise((resolve, reject) => {
    const rows = [];
    fs.createReadStream(filePath)
      .pipe(csv({ separator: detectCsvSeparator(filePath) }))
      .on('data', (r) => rows.push(r))
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
}

export const wheelImportStatus = { running: false, lastRun: null, lastResult: null, lastError: null };

/**
 * AWIN's image proxy (images2.productserve.com/?url=ssl:www.reifen.com/…)
 * often can't fetch the shop's photo and answers a 70×70 "No image
 * available" picture, while the shop's own URL works. Unwrap the proxy and
 * try the shop's direct image first; keep the proxied one as a later fallback.
 */
export function unwrapProductserve(url) {
  try {
    const u = new URL(url);
    if (!/productserve\.com$/i.test(u.hostname)) return null;
    const inner = u.searchParams.get('url');
    if (!inner) return null;
    const direct = inner.replace(/^ssl:/i, 'https://').replace(/^(?!https?:\/\/)/i, 'https://');
    return /^https?:\/\/[^/]+\.[a-z]{2,}\//i.test(direct) ? direct.replace(/^http:/i, 'https:') : null;
  } catch {
    return null;
  }
}

export function orderWheelImages(images = []) {
  const direct = [];
  const proxied = [];
  for (const raw of images) {
    const u = String(raw || '').trim();
    if (!/^https?:\/\//i.test(u)) continue;
    const d = unwrapProductserve(u);
    if (d) {
      direct.push(d);
      proxied.push(u);
    } else direct.push(u.replace(/^http:/i, 'https:'));
  }
  return [...new Set([...direct, ...proxied])];
}

/** Last 90 days of the lowest price, one point per day: [[YYYY-MM-DD, price]]. */
export function nextTrend(prev, price, today = new Date().toISOString().slice(0, 10)) {
  const pts = Array.isArray(prev?.points) ? prev.points.filter((p) => Array.isArray(p) && p[0] !== today) : [];
  if (Number(price) > 0) pts.push([today, Math.round(Number(price) * 100) / 100]);
  return { points: pts.slice(-90), updated_at: new Date() };
}

/** Import one CSV file. Removes wheels from the same shops that vanished from the feed. */
export async function importWheelsFromFile(filePath, { dedicatedFeed = true, log = console.log } = {}) {
  return importWheelsFromRows(await readCsv(filePath), { dedicatedFeed, log });
}

/** Rows already read from a CSV (e.g. by the tyre import) → Wheel collection. */
export async function importWheelsFromRows(rows, { dedicatedFeed = false, log = console.log, source = 'feed' } = {}) {
  const { docs, skipped } = buildWheelDocs(rows, { dedicatedFeed });
  const run = `run-${Date.now()}`;
  let upserted = 0;
  for (let i = 0; i < docs.length; i += 500) {
    const chunk = docs.slice(i, i + 500);
    const prev = new Map(
      (await Wheel.find({ key: { $in: chunk.map((d) => d.key) } }).select('key price_trend').lean()).map((w) => [w.key, w.price_trend])
    );
    const ops = chunk.map((d) => ({
      updateOne: {
        filter: { key: d.key },
        update: { $set: { ...d, price_trend: nextTrend(prev.get(d.key), d.minPrice), lastSeenRun: run } },
        upsert: true,
      },
    }));
    const r = await Wheel.bulkWrite(ops, { ordered: false });
    upserted += (r.upsertedCount || 0) + (r.modifiedCount || 0);
  }
  // Only clean up shops that were in this feed and only if it wasn't empty/broken.
  let removed = 0;
  // only shops that actually had wheel rows in this file
  const wheelRows = dedicatedFeed ? rows : rows.filter((r) => isWheelRow(r, { dedicatedFeed: false }));
  const vendors = [...new Set(wheelRows.map((r) => String(r.merchant_id || '')).filter(Boolean))];
  if (docs.length >= 20 && vendors.length) {
    const r = await Wheel.deleteMany({ 'offers.vendor_id': { $in: vendors }, lastSeenRun: { $ne: run } });
    removed = r.deletedCount || 0;
  }
  const result = { source, rows: rows.length, wheels: docs.length, skipped, upserted, removed, vendors: vendors.length };
  wheelImportStatus.lastRun = new Date();
  wheelImportStatus.lastResult = result;
  wheelImportStatus.lastError = null;
  log(`[WHEELS] ${JSON.stringify(result)}`);
  return result;
}

export async function runWheelImport({ log = console.log } = {}) {
  const setting = String(process.env.AWIN_WHEEL_FEED_IDS || '').trim();
  const useMain = /^(main|all)$/i.test(setting);
  const ids = setting.split(/[,\s]+/).filter((x) => /^\d+$/.test(x));
  if (!useMain && !ids.length) return { skipped: 'AWIN_WHEEL_FEED_IDS not set' };
  if (wheelImportStatus.running) return { skipped: 'already running' };
  wheelImportStatus.running = true;
  wheelImportStatus.lastRun = new Date();
  try {
    const url = useMain ? process.env.AWIN_CSV_URL : buildFeedUrl(parseFeedUrl(process.env.AWIN_CSV_URL), { fid: ids.join(',') });
    const { file } = await downloadAwinFeed(url, { log });
    // A mixed feed must be filtered by category + specs; a pure wheel feed can trust its rows.
    const dedicatedFeed = !useMain && process.env.AWIN_WHEEL_SCAN_ALL !== '1';
    const result = await importWheelsFromFile(file, { dedicatedFeed, log });
    fs.promises.unlink(file).catch(() => {});
    wheelImportStatus.lastResult = result;
    wheelImportStatus.lastError = null;
    return result;
  } catch (err) {
    wheelImportStatus.lastError = err.message;
    log(`[WHEELS] import failed: ${err.message}`);
    throw err;
  } finally {
    wheelImportStatus.running = false;
  }
}

/** Picks wheel rows while the tyre import streams the main CSV. */
export function wheelsFromMainImportEnabled() {
  return process.env.AWIN_IMPORT_WHEELS !== '0';
}

/** Every 6 h at :41 — only for extra wheel-only feeds; the main feed is handled by the tyre import. */
export function startWheelImportCron() {
  const setting = String(process.env.AWIN_WHEEL_FEED_IDS || '').trim();
  if (!setting || /^(main|all)$/i.test(setting)) {
    console.log('[WHEELS] wheels are imported together with the main AWIN tyre import');
    return;
  }
  cron.schedule('41 */6 * * *', () => runWheelImport().catch(() => {}), { timezone: 'Europe/Berlin' });
  setTimeout(() => runWheelImport().catch(() => {}), 5 * 60000);
  console.log('[WHEELS] wheel import scheduled every 6 h');
}
