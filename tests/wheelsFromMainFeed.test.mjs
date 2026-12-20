import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
process.env.AWIN_CLOAK_SECRET = 'test-secret-test-secret-test-sec'
const { default: Wheel } = await import('../src/models/wheel.js')
const { importWheelsFromFile, wheelImportStatus, wheelsFromMainImportEnabled } = await import('../src/api/wheels/import.js')

// A mixed AWIN CSV (tyres + wheels + Kompletträder), as the new feed delivers it.
const cols = ['aw_deep_link', 'aw_product_id', 'merchant_id', 'merchant_name', 'brand_name', 'product_name', 'search_price', 'in_stock', 'ean', 'aw_image_url', 'merchant_image_url', 'category_name', 'merchant_product_second_category', 'currency']
const line = (o) => cols.map((c) => `"${String(o[c] ?? '').replace(/"/g, '""')}"`).join(',')
const r = (id, mid, shop, brand, name, price, cat, second = '', ean = '') => ({
  aw_deep_link: `https://www.awin1.com/pclick.php?p=${id}&a=1&m=${mid}`, aw_product_id: id, merchant_id: mid, merchant_name: shop,
  brand_name: brand, product_name: name, search_price: price, in_stock: 1, ean, aw_image_url: `https://images2.productserve.com/?url=${id}.jpg`,
  merchant_image_url: `https://shop.example/${id}.jpg`, category_name: cat, merchant_product_second_category: second, currency: 'EUR',
})
const csv = [cols.join(','),
  line(r(1, 11, 'Reifen.com', 'Continental', 'Continental PremiumContact 6 205/55 R16 91V', 89.9, 'Reifen', 'Reifen', '4019238000001')),
  line(r(2, 11, 'Reifen.com', 'Borbet', 'Borbet Y 8x18 ET45 5x112 ML57,1 black glossy', 189.9, 'Felgen', 'Felgen', '4260123456789')),
  line(r(3, 22, 'Reifen24 DE', 'Borbet', 'BORBET Y 8,0x18 ET45 5x112 57,1 schwarz glänzend', 179.5, 'Alufelgen', '', '4260123456789')),
  line(r(4, 22, 'Reifen24 DE', 'Michelin', 'Michelin Alpin 6 205/55 R16 91H', 99, 'Winterreifen')),
  line(r(5, 11, 'Reifen.com', 'Dezent', 'Kompletträder 6,5x16 ET46 5x112 Dezent TR mit Continental 205/55 R16 91H', 699, 'Kompletträder', 'Kompletträder')),
].join('\n')

test('wheels are read from the same mixed CSV the tyre import uses', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rx-')), 'feed.csv')
  fs.writeFileSync(file, csv)
  const written = []
  Wheel.bulkWrite = async (ops) => { written.push(...ops.map((o) => o.updateOne.update.$set)); return { upsertedCount: ops.length } }
  Wheel.deleteMany = async () => ({ deletedCount: 0 })
  Wheel.find = () => ({ select: () => ({ lean: async () => [] }) })
  const res = await importWheelsFromFile(file, { dedicatedFeed: false, log: () => {} })
  assert.equal(res.wheels, 2, 'Borbet (2 shops) + Kompletträder')
  assert.equal(written.length, 2)
  assert.ok(!written.some((w) => /Continental PremiumContact|Michelin Alpin/.test(w.name)), 'no tyres in wheels')
  const borbet = written.find((w) => w.brand === 'Borbet')
  assert.equal(borbet.offerCount, 2)
  assert.equal(borbet.minPrice, 179.5)
  assert.match(borbet.image, /productserve|shop\.example/, 'wheel image comes from the feed')
  assert.equal(wheelImportStatus.lastResult.wheels, 2)
})

test('main tyre import hands wheel rows to the wheel import (on by default)', () => {
  delete process.env.AWIN_IMPORT_WHEELS
  assert.equal(wheelsFromMainImportEnabled(), true)
  process.env.AWIN_IMPORT_WHEELS = '0'
  assert.equal(wheelsFromMainImportEnabled(), false)
  delete process.env.AWIN_IMPORT_WHEELS
  const src = fs.readFileSync(new URL('../src/api/product/importAWINCsv.js', import.meta.url), 'utf8')
  assert.match(src, /isWheelRow\(row/)
  assert.match(src, /importWheelsFromRows\(wheelRows/)
})
