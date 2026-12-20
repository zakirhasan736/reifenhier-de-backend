import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
process.env.AWIN_CLOAK_SECRET = 'test-secret-test-secret-test-sec'
const { collectCarTyreKeys, compactRow } = await import('../src/api/product/importAWINCsv.js')

const cols = ['merchant_name', 'merchant_id', 'ean', 'product_name', 'merchant_product_second_category', 'merchant_product_third_category', 'aw_deep_link', 'description']
const line = (o) => cols.map((c) => `"${o[c] ?? ''}"`).join(',')
test('pass 1 finds only products with a reifen.com car-tyre row', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rx-')), 'f.csv')
  fs.writeFileSync(file, [cols.join(','),
    line({ merchant_name: 'Reifen.com', ean: '4019238000001', product_name: 'Conti PC6 205/55 R16', merchant_product_second_category: 'Reifen', merchant_product_third_category: 'Sommerreifen' }),
    line({ merchant_name: 'Reifen24 DE', ean: '4019238000001', product_name: 'Conti PC6 205/55 R16' }),
    line({ merchant_name: 'Reifen24 DE', ean: '4019238000999', product_name: 'only other shop' }),
    line({ merchant_name: 'Reifen.com', ean: '4260123456789', product_name: 'Borbet Y 8x18 ET45 5x112', merchant_product_second_category: 'Felgen', merchant_product_third_category: 'Alufelgen' }),
  ].join('\n'))
  const keys = await collectCarTyreKeys(file, ',')
  assert.deepEqual([...keys], ['4019238000001'])
})

test('compactRow drops empty columns only', () => {
  assert.deepEqual(compactRow({ a: '', b: 'x', c: '0', d: undefined }), { b: 'x', c: '0' })
})
