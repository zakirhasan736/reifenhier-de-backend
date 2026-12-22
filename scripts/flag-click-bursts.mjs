#!/usr/bin/env node
/**
 * Mark past bot bursts in the click log (last 90 days), so /ops counts real
 * shoppers. A burst = one visitor (uuid; IP only once it is the real visitor
 * IP) with >= 8 shop exits inside 10 minutes, or >= 25 in one day.
 * Only sets suspect/suspect_reason — nothing is deleted, AWIN is untouched.
 *
 *   npm run clicks:flag-bursts            # dry run: show what would be marked
 *   npm run clicks:flag-bursts -- --apply # write the flags
 */
import dotenv from 'dotenv'
import mongoose from 'mongoose'
import Click from '../src/models/click.js'

dotenv.config()
const APPLY = process.argv.includes('--apply')
const PER_10MIN = Math.max(3, Number(process.env.CLICK_BURST_10MIN || 8))
const PER_DAY = Math.max(10, Number(process.env.CLICK_BURST_DAY || 25))

const uri = process.env.MONGO_URI || process.env.MONGODB_URI
if (!uri) {
  console.error('MONGO_URI missing')
  process.exit(1)
}
await mongoose.connect(uri)

const since = new Date(Date.now() - 90 * 86400000)
const clicks = await Click.find({ clicked_at: { $gte: since }, uuid: { $nin: [null, '', 'guest'] } })
  .select('_id uuid clicked_at suspect')
  .sort({ uuid: 1, clicked_at: 1 })
  .lean()

const flag = new Map()
let i = 0
while (i < clicks.length) {
  let j = i
  while (j < clicks.length && clicks[j].uuid === clicks[i].uuid) j++
  const run = clicks.slice(i, j)
  for (let k = 0; k < run.length; k++) {
    const t = +run[k].clicked_at
    const in10 = run.filter(c => +c.clicked_at <= t && +c.clicked_at > t - 600000).length
    const inDay = run.filter(c => +c.clicked_at <= t && +c.clicked_at > t - 86400000).length
    if (in10 > PER_10MIN) flag.set(String(run[k]._id), `burst_${in10}_in_10min`)
    else if (inDay > PER_DAY) flag.set(String(run[k]._id), `burst_${inDay}_in_24h`)
  }
  i = j
}

const total = await Click.countDocuments({ clicked_at: { $gte: since } })
const visitors = new Set(clicks.filter(c => flag.has(String(c._id))).map(c => c.uuid)).size
console.log(`Clicks (90 days): ${total}. Bot bursts: ${flag.size} clicks from ${visitors} visitors.`)
if (APPLY && flag.size) {
  const ops = [...flag].map(([id, reason]) => ({
    updateOne: { filter: { _id: id }, update: { $set: { suspect: true, suspect_reason: reason } } },
  }))
  for (let s = 0; s < ops.length; s += 1000) await Click.bulkWrite(ops.slice(s, s + 1000), { ordered: false })
  console.log(`Marked ${flag.size} clicks as suspect.`)
} else if (flag.size) {
  console.log('Dry run — add --apply to mark them.')
}
await mongoose.disconnect()
