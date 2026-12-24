import test from 'node:test'
import assert from 'node:assert/strict'
import { createIndex, priceAt, weekEnds } from '../src/api/product/priceIndex.js'
const W = 'Winterreifen', S = 'Sommerreifen'
const tyre = (season = W, name = 'A') => ({ merchant_product_third_category: season, product_name: name, width: '205', height: '55', diameter: 'R16' })
const fill = (ix, n, points, season, name) => { for (let i = 0; i < n; i++) ix.add(tyre(season, name), points) }
const val = (r, s = W) => r.weeks.map((w) => w.values[s])

test('week ends: Sundays and today; price holds until the next change', () => {
  assert.deepEqual(weekEnds('2026-11-18'), ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-18'])
  assert.deepEqual(weekEnds('2026-11-08'), ['2026-11-01', '2026-11-08'])
  const p = [['2026-10-27', 50], ['2026-11-05', 45]]
  assert.equal(priceAt(p, '2026-10-20'), null); assert.equal(priceAt(p, '2026-11-04'), 50); assert.equal(priceAt(p, '2026-12-01'), 45)
})
test('index is chained and compares only the same tyres', () => {
  const ix = createIndex({ today: '2026-11-15' })
  fill(ix, 100, [['2026-10-27', 100], ['2026-11-03', 90], ['2026-11-10', 99]])
  fill(ix, 500, [['2026-11-09', 20]]) // new cheap tyres must not pull the index down
  const r = ix.result()
  assert.deepEqual(val(r), [100, 90, 99]); assert.equal(r.tyres, 600)
  assert.deepEqual(r.weeks.map((w) => w.final), [true, true, false])
})
test('up 25 % and down 20 % cancel out (geometric mean); errors and DOT tyres are ignored', () => {
  const ix = createIndex({ today: '2026-11-08' })
  fill(ix, 60, [['2026-10-27', 80], ['2026-11-04', 100]]); fill(ix, 60, [['2026-10-27', 100], ['2026-11-04', 80]])
  fill(ix, 50, [['2026-10-27', 100], ['2026-11-04', 5]]); fill(ix, 200, [['2026-10-27', 100], ['2026-11-04', 70]], W, 'Alt DOT 2020')
  assert.deepEqual(val(ix.result()), [100, 100])
})
test('no number with too few tyres', () => {
  const ix = createIndex({ today: '2026-11-08' })
  fill(ix, 99, [['2026-10-27', 100]], S)
  assert.deepEqual(val(ix.result(), S), [null, null])
})
test('a published week never changes', () => {
  const a = createIndex({ today: '2026-11-10' })
  fill(a, 100, [['2026-10-27', 100], ['2026-11-03', 90]])
  const first = a.result()
  const b = createIndex({ today: '2026-11-15', frozen: first.weeks })
  fill(b, 200, [['2026-10-27', 100], ['2026-11-12', 110]]) // other tyres are in the catalogue now
  const r = b.result()
  assert.deepEqual(val(r), [100, 90, 99])
  assert.equal(r.weeks[1].tyres[W], 100)
})
test('sizes: median, lowest price and change in 28 days', () => {
  const ix = createIndex({ today: '2026-12-24' })
  for (let i = 0; i < 11; i++) ix.add(tyre(), [['2026-11-01', 50 + i], ['2026-12-10', (50 + i) * 0.9]])
  assert.deepEqual(ix.result().sizes, [{ size: '205/55 R16', season: W, tyres: 11, from: 45, median: 49.5, change28: -10 }])
})
