#!/usr/bin/env node
/**
 * What the Auto-API sells right now: vehicle data, plan coverage, customers,
 * leads.   node scripts/auto-api-status.mjs        (add --json for raw output)
 */
import mongoose from 'mongoose'
import dotenv from 'dotenv'
import { Vehicle, Access, plans } from '../src/api/fitment/data.js'
import { withData } from '../src/api/fitment/service.js'
import AutoApiEvent from '../src/models/autoApiEvent.js'

dotenv.config()
await mongoose.connect(process.env.MONGODB_URI)
const n = (x) => Number(x || 0).toLocaleString('de-DE')
const since = new Date(Date.now() - 30 * 864e5)

const [models, withSizes, reviewed, failed, visitors, top50, top500, agg, sizes, byMake, years, topSizes, access, events, noIndex] = await Promise.all([
  Vehicle.countDocuments(), Vehicle.countDocuments(withData), Vehicle.countDocuments({ ...withData, reviewed: true }),
  Vehicle.countDocuments({ 'ai.status': 'failed' }), Vehicle.countDocuments({ 'ai.origin': 'visitor' }),
  Vehicle.countDocuments({ ...withData, rank: { $lte: 50 } }), Vehicle.countDocuments({ ...withData, rank: { $lte: 500 } }),
  Vehicle.aggregate([{ $match: withData }, { $project: { n: { $size: '$fitments' }, v: { $size: { $setUnion: ['$fitments.variant', []] } } } }, { $group: { _id: null, records: { $sum: '$n' }, variants: { $sum: '$v' } } }]),
  Vehicle.distinct('fitments.size'),
  Vehicle.aggregate([{ $match: withData }, { $group: { _id: '$make', models: { $sum: 1 }, reviewed: { $sum: { $cond: ['$reviewed', 1, 0] } }, best: { $min: '$rank' } } }, { $sort: { best: 1 } }]),
  Vehicle.aggregate([{ $match: withData }, { $unwind: '$fitments' }, { $group: { _id: null, from: { $min: '$fitments.yearFrom' }, to: { $max: '$fitments.yearTo' } } }]),
  Vehicle.aggregate([{ $match: withData }, { $unwind: '$fitments' }, { $group: { _id: '$fitments.size', models: { $addToSet: '$key' } } }, { $project: { n: { $size: '$models' } } }, { $sort: { n: -1 } }, { $limit: 10 }]),
  Access.aggregate([{ $group: { _id: { status: '$status', plan: '$plan' }, n: { $sum: 1 } } }]),
  AutoApiEvent.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: '$type', n: { $sum: 1 }, visitors: { $addToSet: '$sid' } } }]).catch(() => []),
  Vehicle.aggregate([{ $match: withData }, { $unwind: '$fitments' }, { $match: { $or: [{ 'fitments.loadIndex': { $exists: false } }, { 'fitments.loadIndex': '' }] } }, { $count: 'n' }]),
])
const [ver] = await Vehicle.aggregate([{ $match: { 'versions.0': { $exists: true } } }, { $project: { n: { $size: '$versions' } } }, { $group: { _id: null, n: { $sum: '$n' }, models: { $sum: 1 } } }])
const a = agg[0] || {}
const out = {
  data: { versions: ver?.n || 0, modelsWithVersions: ver?.models || 0, models, withSizes, reviewed, unreviewedAi: withSizes - reviewed, aiFailed: failed, addedByVisitors: visitors, generations: a.variants, sizeRecords: a.records, recordsWithoutLoadIndex: noIndex[0]?.n || 0, distinctSizes: sizes.length, makes: byMake.length, years: years[0] ? `${years[0].from}–${years[0].to}` : '–' },
  planCoverage: { free: `${top50}/${plans.free.models}`, pro: `${top500}/${plans.pro.models}`, advanced: withSizes },
  makes: byMake.slice(0, 15).map(m => `${m._id}: ${m.models} Modelle (${m.reviewed} geprüft)`),
  topSizes: topSizes.map(s => `${s._id}: ${s.n} Modelle`),
  customers: access.map(x => `${x._id.plan} / ${x._id.status}: ${x.n}`),
  leads30d: Object.fromEntries(events.map(e => [e._id, `${e.n} (${e.visitors.length} Besucher)`])),
}
if (process.argv.includes('--json')) console.log(JSON.stringify(out, null, 2))
else {
  console.log('\n🚗 AUTO-API DATEN')
  console.log(`  Modellfamilien gesamt:      ${n(models)}  (mit Reifengrößen: ${n(withSizes)})`)
  console.log(`  Davon von euch geprüft:     ${n(reviewed)}   KI-Vorschläge ungeprüft: ${n(withSizes - reviewed)}   KI fehlgeschlagen: ${n(failed)}`)
  console.log(`  Generationen / Varianten:   ${n(a.variants)}`)
  console.log(`  Versionen (Motor/Ausstattung): ${n(ver?.n)}  in ${n(ver?.models)} Modellen  (Ziel: 5.000+ → node scripts/fitment-ai-fill.mjs --step versions --target 5000)`)
  console.log(`  Reifengrößen-Zuordnungen:   ${n(a.records)}  (ohne Last-/Speedindex: ${n(noIndex[0]?.n)})`)
  console.log(`  Verschiedene Reifengrößen:  ${n(sizes.length)}   Marken: ${byMake.length}   Baujahre: ${out.data.years}`)
  console.log(`  Von Besuchern ergänzt:      ${n(visitors)}`)
  console.log('\n📦 TARIF-ABDECKUNG (Modelle mit Daten)')
  console.log(`  Free  (Top ${plans.free.models}):   ${out.planCoverage.free}`)
  console.log(`  Pro   (Top ${plans.pro.models}):  ${out.planCoverage.pro}`)
  console.log(`  Advanced (alle):  ${n(withSizes)}`)
  console.log('\n🏷  MARKEN (Top 15)'); out.makes.forEach(l => console.log('  ' + l))
  console.log('\n🛞 HÄUFIGSTE GRÖSSEN'); out.topSizes.forEach(l => console.log('  ' + l))
  console.log('\n👥 KUNDEN'); (out.customers.length ? out.customers : ['  noch keine']).forEach(l => console.log('  ' + l))
  console.log('\n🛒 LEADS letzte 30 Tage'); const L = out.leads30d
  for (const k of ['pricing_view', 'plan_select', 'checkout_view', 'form_start', 'submit']) console.log(`  ${k.padEnd(14)} ${L[k] || 0}`)
  console.log('')
}
await mongoose.disconnect()
