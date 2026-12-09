import AutoApiEvent, { AUTO_API_EVENTS } from '../../models/autoApiEvent.js'
import { Access, Vehicle, plans, AI_SOURCE_PREFIX } from '../fitment/data.js'
import { withData } from '../fitment/service.js'
import { resolveRange } from './ops.controller.js'

let coverageCache = null

/** What the vehicle database holds (cached 10 min – it changes slowly). */
async function coverage() {
  if (coverageCache && Date.now() - coverageCache.at < 10 * 60000) return coverageCache.data
  const [models, withSizes, reviewed, failed, visitors, top50, top500, agg, sizes, makes, years, aiRecords] = await Promise.all([
    Vehicle.countDocuments(),
    Vehicle.countDocuments(withData),
    Vehicle.countDocuments({ ...withData, reviewed: true }),
    Vehicle.countDocuments({ 'ai.status': 'failed' }),
    Vehicle.countDocuments({ 'ai.origin': 'visitor' }),
    Vehicle.countDocuments({ ...withData, rank: { $lte: 50 } }),
    Vehicle.countDocuments({ ...withData, rank: { $lte: 500 } }),
    Vehicle.aggregate([
      { $match: withData },
      { $project: { n: { $size: '$fitments' }, v: { $size: { $setUnion: ['$fitments.variant', []] } },
        idx: { $size: { $filter: { input: '$fitments', cond: { $gt: [{ $strLenCP: { $ifNull: ['$$this.loadIndex', ''] } }, 0] } } } } } },
      { $group: { _id: null, records: { $sum: '$n' }, variants: { $sum: '$v' }, withIndex: { $sum: '$idx' } } },
    ]),
    Vehicle.distinct('fitments.size'),
    Vehicle.distinct('make', withData),
    Vehicle.aggregate([{ $match: withData }, { $unwind: '$fitments' }, { $group: { _id: null, from: { $min: '$fitments.yearFrom' }, to: { $max: '$fitments.yearTo' } } }]),
    Vehicle.aggregate([{ $match: withData }, { $unwind: '$fitments' }, { $match: { 'fitments.source': { $regex: `^${AI_SOURCE_PREFIX}` } } }, { $count: 'n' }]),
  ])
  const [ver] = await Vehicle.aggregate([
    { $match: { 'versions.0': { $exists: true } } },
    { $project: { n: { $size: '$versions' }, s: { $sum: { $map: { input: '$versions', in: { $size: '$$this.sizes' } } } },
      off: { $sum: { $map: { input: '$versions', in: { $size: { $filter: { input: '$$this.sizes', cond: { $eq: ['$$this.market', false] } } } } } } } } },
    { $group: { _id: null, versions: { $sum: '$n' }, models: { $sum: 1 }, sizes: { $sum: '$s' }, off: { $sum: '$off' } } },
  ])
  const a = agg[0] || {}
  const data = {
    versions: ver?.versions || 0, modelsWithVersions: ver?.models || 0,
    versionSizesNotSold: ver?.off || 0, versionSizes: ver?.sizes || 0,
    models, withSizes, reviewed, unreviewed: withSizes - reviewed, failed, visitorRequested: visitors,
    variants: a.variants || 0, records: a.records || 0, recordsWithIndex: a.withIndex || 0, aiRecords: aiRecords[0]?.n || 0,
    sizes: sizes.length, makes: makes.length, yearFrom: years[0]?.from || null, yearTo: years[0]?.to || null,
    planCoverage: { free: top50, pro: top500, advanced: withSizes },
  }
  coverageCache = { at: Date.now(), data }
  return data
}

/** GET /api/ops/auto-api?preset=…|from&to – funnel, leads, customers, data. */
export async function autoApiOverview(req, res) {
  const range = resolveRange(req.query)
  if (range.error) return res.status(400).json({ error: range.error })
  const { from, to } = range
  const today = new Date().toISOString().slice(0, 10)
  const [steps, byPlan, sources, recent, statusCounts, active, usage, data] = await Promise.all([
    AutoApiEvent.aggregate([
      { $match: { createdAt: { $gte: from, $lt: to } } },
      { $group: { _id: { type: '$type', sid: { $cond: [{ $eq: ['$sid', ''] }, '$_id', '$sid'] } } } },
      { $group: { _id: '$_id.type', visitors: { $sum: 1 } } },
    ]),
    AutoApiEvent.aggregate([
      { $match: { createdAt: { $gte: from, $lt: to }, type: { $in: ['plan_select', 'checkout_view', 'submit'] } } },
      { $group: { _id: { type: '$type', plan: '$plan' }, n: { $sum: 1 } } },
    ]),
    AutoApiEvent.aggregate([
      { $match: { createdAt: { $gte: from, $lt: to }, type: 'checkout_view' } },
      { $project: { src: { $cond: [{ $ne: ['$utmSource', ''] }, '$utmSource', { $cond: [{ $ne: ['$referrer', ''] }, '$referrer', 'direkt'] }] } } },
      { $group: { _id: '$src', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 6 },
    ]),
    Access.find().sort({ createdAt: -1 }).limit(15)
      .select('email company name plan billing status createdAt lastUsedAt requests usageDate paidUntil website useCase').lean(),
    Access.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Access.find({ status: 'active' }).select('plan billing').lean(),
    Access.aggregate([{ $match: { status: 'active', usageDate: today } }, { $group: { _id: null, requests: { $sum: '$requests' }, keys: { $sum: 1 } } }]),
    coverage(),
  ])
  const funnel = Object.fromEntries(AUTO_API_EVENTS.map(t => [t, steps.find(s => s._id === t)?.visitors || 0]))
  const plansBy = {}
  for (const row of byPlan) {
    const id = row._id.plan || 'unbekannt'
    plansBy[id] ||= { plan_select: 0, checkout_view: 0, submit: 0 }
    plansBy[id][row._id.type] = row.n
  }
  const mrr = active.reduce((sum, a) => {
    const p = plans[a.plan]
    if (!p?.price) return sum
    return sum + (a.billing === 'yearly' ? p.priceYearly / 12 : p.price)
  }, 0)
  const status = Object.fromEntries(statusCounts.map(s => [s._id, s.n]))
  res.json({
    range: { from, to },
    funnel,
    byPlan: plansBy,
    sources: sources.map(s => ({ source: s._id.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, ''), n: s.n })),
    applications: { pending: status.pending || 0, active: status.active || 0, revoked: status.revoked || 0 },
    recent: recent.map(a => ({ ...a, requestsToday: a.usageDate === today ? a.requests : 0 })),
    revenue: { mrr: Math.round(mrr * 100) / 100, activePaid: active.filter(a => plans[a.plan]?.price > 0).length },
    usageToday: { requests: usage[0]?.requests || 0, keys: usage[0]?.keys || 0 },
    data,
  })
}
