import { Vehicle, vehicleKey, validFitment, normalizeFitment, normalizeSize, AI_SOURCE_PREFIX } from './data.js'
import Product from '../../models/product.js'
import { aiOneCar, fitmentModel } from './ai.js'
import { makeWeight } from './makes.js'

/** Validate + normalise + de-duplicate fitment records (invalid ones are dropped). */
export function cleanFitments(records = []) {
  const seen = new Set()
  const out = []
  for (const r of Array.isArray(records) ? records : []) {
    if (!validFitment(r)) continue
    const f = normalizeFitment(r)
    const k = `${f.size}|${f.variant}|${f.axle}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push(f)
  }
  return out.slice(0, 100)
}

/** Store AI records on a model — never touches a model an admin reviewed. */
export async function saveAiFitments(filter, records, extra = {}) {
  const fitments = cleanFitments(records)
  const set = fitments.length
    ? { fitments, 'ai.status': 'filled', 'ai.model': fitmentModel(), 'ai.at': new Date(), 'ai.error': null, ...extra }
    : { 'ai.status': 'failed', 'ai.error': 'no valid sizes', 'ai.at': new Date(), ...extra }
  await Vehicle.updateOne({ ...filter, reviewed: { $ne: true } }, { $set: set, $inc: { 'ai.attempts': 1 } })
  return fitments.length
}

/** rank 1..N over all models with data: make weight × popularity. */
export async function recomputeRanks() {
  const rows = await Vehicle.aggregate([
    { $project: { key: 1, popularity: 1, reviewed: 1, has: { $gt: [{ $size: { $ifNull: ['$fitments', []] } }, 0] } } },
  ])
  // models with tyre sizes first, so "top 50" in a plan are 50 usable models
  const score = (v) => (v.has ? 1e6 : 0) + makeWeight(v.key.split(':')[0]) * (v.popularity || 30) * (v.reviewed ? 1.05 : 1)
  rows.sort((a, b) => score(b) - score(a) || a.key.localeCompare(b.key))
  const ops = rows.map((v, i) => ({ updateOne: { filter: { _id: v._id }, update: { $set: { rank: i + 1 } } } }))
  for (let i = 0; i < ops.length; i += 1000) await Vehicle.bulkWrite(ops.slice(i, i + 1000), { ordered: false })
  return rows.length
}

/** Models that have data (reviewed or AI-filled). */
export const withData = { 'fitments.0': { $exists: true } }
export const isVerified = (row) => Boolean(row?.reviewed)

/** "VW" + "Golf 7" → vw:golf7, then vw:golf (generation number typed). */
export async function findModel(make, model) {
  const key = vehicleKey(make, model)
  const [brand, name] = key.split(':')
  if (!brand || !name) return null
  const exact = await Vehicle.findOne({ key, ...withData }).lean()
  if (exact) return exact
  const stripped = name.replace(/\d+$/, '')
  if (stripped && stripped !== name) {
    const base = await Vehicle.findOne({ key: `${brand}:${stripped}`, ...withData }).lean()
    if (base) return base
  }
  return null
}

export function fitmentsForYear(row, year) {
  const y = Number(year) || 0
  return (row?.fitments || []).filter((f) => !y || (f.yearFrom <= y && f.yearTo >= y))
}

/**
 * Searchlight: our table first; a car we do not know is asked to the AI once
 * and saved as KI-Vorschlag (the database grows with every new car).
 */
export async function visitorLookup(make, model, year) {
  const found = await findModel(make, model)
  if (found) return found
  if (!process.env.ANTHROPIC_API_KEY) return null
  let ai = null
  try {
    ai = await aiOneCar(make, model)
  } catch (err) {
    console.error('[fitment] visitor AI failed:', err?.message || err)
    return null
  }
  const fitments = cleanFitments(ai?.fitments)
  if (!ai || !fitments.length) return null
  const key = vehicleKey(ai.make, ai.model)
  if (key.startsWith(':') || key.endsWith(':')) return null
  const existing = await Vehicle.findOne({ key }).lean()
  if (existing?.fitments?.length) return existing // AI named a model we already have
  await Vehicle.updateOne(
    { key },
    { $setOnInsert: { key, make: ai.make, model: ai.model, popularity: 20, 'ai.origin': 'visitor' } },
    { upsert: true }
  )
  await saveAiFitments({ key }, fitments)
  return Vehicle.findOne({ key }).lean()
}

/** Which models use this size? Most common first. */
export async function modelsForSize(rawSize, { limit = 12, maxRank } = {}) {
  const size = normalizeSize(rawSize)
  if (!size) return null
  const filter = { 'fitments.size': size, ...(maxRank ? { rank: { $lte: maxRank } } : {}) }
  const [rows, total] = await Promise.all([
    Vehicle.find(filter).select('make model key fitments reviewed rank -_id').sort({ rank: 1 }).limit(limit).lean(),
    Vehicle.countDocuments(filter),
  ])
  return { size, total, rows }
}

/* ───────────────────────────── versions ───────────────────────────── */

const FUELS = ['petrol', 'diesel', 'hybrid', 'plugin-hybrid', 'electric', 'lpg', 'cng']
const LOAD = /^\d{2,3}$/
const SPEED = /^[L-NP-WYZ]$/
const intOr = (v, d = null) => (Number.isInteger(Number(v)) ? Number(v) : d)

let marketCache = null
/** Tyre sizes the shops in our AWIN feeds sell (cached 6 h). */
export async function marketSizes() {
  if (marketCache && Date.now() - marketCache.at < 6 * 3600000) return marketCache.set
  const rows = await Product.aggregate([
    { $match: { width: { $nin: [null, ''] }, height: { $nin: [null, ''] }, diameter: { $nin: [null, ''] } } },
    { $group: { _id: { w: '$width', h: '$height', d: '$diameter' } } },
  ])
  const set = new Set()
  for (const r of rows) {
    const s = normalizeSize(`${String(r._id.w).replace(/\D/g, '')}/${String(r._id.h).replace(/\D/g, '')} R${String(r._id.d).replace(/\D/g, '')}`)
    if (s) set.add(s)
  }
  marketCache = { at: Date.now(), set }
  return set
}

/**
 * Validate AI versions for one generation: names, fuel, kW, years inside the
 * generation, sizes in the right format with plausible indexes; each size is
 * marked `market` when a shop sells it. Invalid entries are dropped.
 */
export function cleanVersions(raw, { generation, yearFrom, yearTo, market = new Set(), source }) {
  const now = new Date().getUTCFullYear() + 1
  const out = []
  for (const v of Array.isArray(raw) ? raw : []) {
    const name = String(v?.name || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    if (!name) continue
    const from = Math.max(intOr(v?.yearFrom, yearFrom), yearFrom)
    const to = Math.min(v?.yearTo == null || v?.yearTo === '' ? yearTo : intOr(v.yearTo, yearTo), yearTo, now)
    if (from > to) continue
    const body = String(v?.body || '').trim().slice(0, 30)
    // same name + body with overlapping years = listed twice; a facelift with
    // its own (later) years stays a separate version
    const k = `${name.toLowerCase()}|${body.toLowerCase()}`
    if (out.some((o) => `${o.name.toLowerCase()}|${(o.body || '').toLowerCase()}` === k && o.yearFrom <= to && from <= o.yearTo)) continue
    const sizes = []
    const sizeSeen = new Set()
    for (const s of Array.isArray(v?.sizes) ? v.sizes : []) {
      const size = normalizeSize(`${String(s?.width ?? '').replace(/\D/g, '')}/${String(s?.height ?? '').replace(/\D/g, '')} R${String(s?.diameter ?? '').replace(/\D/g, '')}`)
      if (!size) continue
      const axle = ['front', 'rear'].includes(s?.axle) ? s.axle : 'both'
      const sk = `${size}|${axle}`
      if (sizeSeen.has(sk)) continue
      sizeSeen.add(sk)
      const li = String(s?.loadIndex ?? '').replace(/\D/g, '')
      const si = String(s?.speedIndex ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1)
      sizes.push({
        size, axle, standard: s?.standard !== false,
        ...(LOAD.test(li) && Number(li) >= 60 && Number(li) <= 130 ? { loadIndex: li } : {}),
        ...(SPEED.test(si) ? { speedIndex: si } : {}),
        market: market.has(size),
      })
      if (sizes.length >= 8) break
    }
    if (!sizes.length) continue
    if (!sizes.some((x) => x.standard)) sizes[0].standard = true
    const kw = intOr(v?.powerKw)
    out.push({
      generation, name, yearFrom: from, yearTo: to, sizes, source, reviewed: false,
      ...(FUELS.includes(v?.fuel) ? { fuel: v.fuel } : {}),
      ...(kw && kw >= 20 && kw <= 1500 ? { powerKw: kw } : {}),
      ...(body ? { body } : {}),
    })
    if (out.length >= 25) break
  }
  return out
}

/** Generations of a model, from its fitments: name + build-year span. */
export function generationsOf(row) {
  const map = new Map()
  for (const f of row?.fitments || []) {
    const g = map.get(f.variant) || { generation: f.variant, yearFrom: f.yearFrom, yearTo: f.yearTo }
    g.yearFrom = Math.min(g.yearFrom, f.yearFrom)
    g.yearTo = Math.max(g.yearTo, f.yearTo)
    map.set(f.variant, g)
  }
  return [...map.values()].sort((a, b) => a.yearFrom - b.yearFrom)
}

/**
 * Replace the AI versions of one generation (reviewed versions are kept).
 * Returns the number of versions stored.
 */
export async function saveGenerationVersions(id, generation, versions) {
  const row = await Vehicle.findById(id).select('versions').lean()
  if (!row) return 0
  const keep = (row.versions || []).filter((v) => v.generation !== generation || v.reviewed)
  const keptNames = new Set(keep.filter((v) => v.generation === generation).map((v) => v.name.toLowerCase()))
  const next = [...keep, ...versions.filter((v) => !keptNames.has(v.name.toLowerCase()))]
  await Vehicle.updateOne(
    { _id: id },
    { $set: { versions: next, 'versionsAi.at': new Date() }, $addToSet: { 'versionsAi.done': generation }, $pull: { 'versionsAi.failed': generation } }
  )
  return versions.length
}

export const versionSource = () => `${AI_SOURCE_PREFIX} (${fitmentModel()}) – bitte prüfen`
