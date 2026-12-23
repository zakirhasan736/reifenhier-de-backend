import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import mongoose from 'mongoose'

process.env.AWIN_CLOAK_SECRET ||= 'test-secret-test-secret-test-sec'
const { importAWINCsv } = await import('../src/api/product/importAWINCsv.js')

// Stand-in database: the importer runs for real, only the collections are in memory.
const db = new Map()
const lean = (v) => ({ lean: async () => v })
for (const name of mongoose.modelNames()) {
  const M = mongoose.model(name)
  for (const fn of ['findOneAndUpdate', 'updateOne', 'updateMany', 'bulkWrite', 'insertMany', 'deleteMany']) M[fn] = async () => ({})
  M.findOne = () => lean(null)
  M.find = () => lean([])
  if (name !== 'Product') continue
  M.find = (q = {}) => lean([...db.values()].filter((p) => (q.other_shop_only ? p.other_shop_only === true : true) && (!q.ean?.$in || q.ean.$in.includes(p.ean))))
  M.bulkWrite = async (ops) => ops.forEach((o) => {
    if (o.insertOne) db.set(o.insertOne.document.ean, { _id: o.insertOne.document.ean, ...o.insertOne.document })
    else Object.assign(db.get(o.updateOne.filter._id), o.updateOne.update.$set)
  })
  M.deleteMany = async (q) => {
    let n = 0
    for (const e of q.ean.$in) if ((!q.other_shop_only || db.get(e)?.other_shop_only) && db.delete(e)) n++
    return { deletedCount: n }
  }
}

const cols = ['merchant_name', 'merchant_id', 'ean', 'brand_name', 'product_name', 'dimensions', 'search_price', 'delivery_cost', 'in_stock', 'aw_deep_link', 'aw_product_id', 'merchant_product_second_category', 'merchant_product_third_category']
const base = { brand_name: 'Nexen', in_stock: '1', aw_product_id: '1', delivery_cost: '4.90' }
const feed = [
  { ...base, merchant_name: 'Reifen.com', merchant_id: '7605', ean: '4000000000011', product_name: 'Nexen A 205/55 R16 91V', dimensions: '205/55 R16', search_price: '70', merchant_product_second_category: 'Reifen', merchant_product_third_category: 'Sommerreifen' },
  { ...base, merchant_name: 'Goodwheel DE', merchant_id: '14800', ean: '4000000000011', product_name: 'Nexen A 205/55 R16', search_price: '69' },
  { ...base, merchant_name: 'Goodwheel DE', merchant_id: '14800', ean: '4000000000028', product_name: 'Nexen B 195/65 R15 91T Winterreifen', search_price: '55' },
]
async function run(flag, max) {
  process.env.IMPORT_OTHER_SHOP_TYRES = flag
  if (max === undefined) delete process.env.OTHER_SHOP_TYRES_MAX
  else process.env.OTHER_SHOP_TYRES_MAX = max
  const file = path.join(os.tmpdir(), `import-${process.pid}.csv`)
  const line = (r) => cols.map((c) => `"${(c === 'aw_deep_link' ? `https://www.awin1.com/pclick.php?p=1&a=2985775&m=${r.merchant_id}` : r[c]) ?? ''}"`).join(',')
  fs.writeFileSync(file, [cols.join(','), ...feed.map(line)].join('\n'))
  await importAWINCsv(file)
  fs.rmSync(file, { force: true })
  return [...db.keys()].sort()
}

test('switch off: catalogue as before; on: the other tyre comes online; off again: it is removed', async () => {
  assert.deepEqual(await run('0'), ['4000000000011'])
  assert.equal(db.get('4000000000011').offers.length, 2)

  assert.deepEqual(await run('1'), ['4000000000011', '4000000000028'])
  const p = db.get('4000000000028')
  assert.deepEqual([p.other_shop_only, p.width, p.height, p.diameter, p.merchant_product_third_category], [true, '195', '65', '15', 'Winterreifen'])
  assert.deepEqual([p.cheapest_vendor.vendor, p.cheapest_offer, p.default_vendor], ['Goodwheel DE', 55, null])
  assert.ok(p.slug && p.offers[0].affiliate_product_cloak_url)

  assert.deepEqual(await run('1', '0'), ['4000000000011'], 'over the limit')
  await run('1')
  assert.deepEqual(await run('0'), ['4000000000011'], 'switched off')
})
