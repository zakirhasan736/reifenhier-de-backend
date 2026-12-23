import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { carTyreSize, createOtherShopCollector, otherShopMasterRow, otherShopTyre, tyreSeason } from '../src/api/utils/otherShopTyres.js'
import { collectCarTyreKeys } from '../src/api/product/importAWINCsv.js'

const row = (x = {}) => ({ merchant_name: 'Goodwheel DE', merchant_id: '14800', brand_name: 'Nexen', product_name: 'Nexen N Blue 205/55 R16 91V Sommerreifen', search_price: '61.90', in_stock: '1', aw_deep_link: 'https://www.awin1.com/pclick.php?p=1&a=2985775&m=14800', ...x })

test('car sizes only', () => {
  assert.equal(carTyreSize('Nexen 205/55R16 91V'), '205/55 R16')
  assert.equal(carTyreSize('245/40 ZR18 97Y XL'), '245/40 R18')
  for (const s of ['180/55 ZR17 73W', '205/65 R16C 107T', '205/65 R16 C', '315/70 R22.5', '195/65', '']) assert.equal(carTyreSize(s), null, s)
})
test('season must be certain', () => {
  assert.equal(tyreSeason('Vector 4Seasons Ganzjahresreifen'), 'Ganzjahresreifen')
  assert.equal(tyreSeason('WinterContact'), 'Winterreifen')
  assert.equal(tyreSeason('Nexen N Blue'), null)
  assert.equal(tyreSeason('Sommer Winter Sale'), null)
})
test('doubtful rows are left out', () => {
  assert.deepEqual(otherShopTyre(row()), { dimensions: '205/55 R16', season: 'Sommerreifen' })
  for (const bad of [{ in_stock: '0' }, { search_price: '' }, { brand_name: '' }, { category_name: 'Motorradreifen' }, { aw_deep_link: 'https://shop.de' }, { merchant_name: 'Reifen.com' }]) {
    assert.equal(otherShopTyre(row(bad)), null, JSON.stringify(bad))
  }
})
test('one shop calling it a truck tyre, or a reifen.com row, blocks the product in any order', () => {
  for (const bad of [row({ category_name: 'LKW-Reifen' }), row({ merchant_name: 'Reifen.com' })]) {
    for (const rows of [[row(), bad], [bad, row()]]) {
      const c = createOtherShopCollector()
      rows.forEach((r) => c.add('k', r))
      assert.equal(c.pick(10).size, 0)
    }
  }
})
test('limit: comparable products first, then the ones already online', () => {
  const c = createOtherShopCollector()
  c.add('a', row()); c.add('b', row()); c.add('c', row()); c.add('c', row({ merchant_id: '2' }))
  assert.deepEqual([...c.pick(2, new Set(['b']))], ['c', 'b'])
})
test('master row gets the size and category the site filters by', () => {
  const m = otherShopMasterRow([row({ dimensions: '' })])
  assert.equal(m.dimensions, '205/55 R16')
  assert.equal(m.merchant_product_third_category, 'Sommerreifen')
})
test('reading a feed file: reifen.com tyres and other tyres are kept apart', async () => {
  const cols = ['merchant_name', 'merchant_id', 'ean', 'brand_name', 'product_name', 'search_price', 'in_stock', 'aw_deep_link', 'merchant_product_second_category', 'merchant_product_third_category']
  const line = (r) => cols.map((c) => `"${r[c] ?? ''}"`).join(',')
  const file = path.join(os.tmpdir(), `feed-${process.pid}.csv`)
  fs.writeFileSync(file, [cols.join(','),
    line(row({ merchant_name: 'Reifen.com', ean: '4000000000011', merchant_product_second_category: 'Reifen', merchant_product_third_category: 'Sommerreifen' })),
    line(row({ ean: '4000000000011' })),
    line(row({ ean: '4000000000028' })),
    line(row({ ean: '4000000000035', product_name: 'RONAL R70 7,5x17 ET35 5x112 76,1 Alufelge' }))].join('\n'))
  const other = createOtherShopCollector()
  const keys = await collectCarTyreKeys(file, ',', other)
  fs.unlinkSync(file)
  assert.deepEqual([...keys], ['4000000000011'])
  assert.deepEqual([...other.pick(10)], ['4000000000028'])
})
