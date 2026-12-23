import test from 'node:test'
import assert from 'node:assert/strict'
import { purgeTyre, purgeWheel, shopFilter } from '../src/api/utils/feedPurge.js'
import { compareCatalogue } from '../src/api/utils/feedCheck.js'
const A = { vendor: 'Reifen.com', vendor_id: '1', price: 60 }, B = { vendor: 'Goodwheel DE', vendor_id: '2', price: 50 }
const shops = [{ id: '1', name: 'Reifen.com' }]
const inFeed = shopFilter(shops), keys = new Set(['4000000000010'])

test('a shop counts as present by id or by name', () => {
  assert.ok(inFeed({ vendor: 'reifen.com ' })); assert.ok(inFeed({ vendor: 'Neuer Name', vendor_id: 1 })); assert.ok(!inFeed(B)); assert.ok(!inFeed({}))
})
test('tyre: missing shop goes, prices are calculated again', () => {
  const r = purgeTyre({ ean: '04000000000010', offers: [{ ...A }, { ...B }] }, inFeed, keys)
  assert.deepEqual(r.offers.map((o) => o.vendor), ['Reifen.com']); assert.equal(r.cheapest_offer, 60); assert.equal(r.total_offers, 1); assert.equal(r.cheapest_vendor.vendor, 'Reifen.com')
  assert.equal(purgeTyre({ ean: '4000000000010', offers: [{ ...A }] }, inFeed, keys), null)
})
test('tyre: not in the feed or no shop left means delete', () => {
  assert.equal(purgeTyre({ ean: '4000000000099', offers: [{ ...A }] }, inFeed, keys), 'delete')
  assert.equal(purgeTyre({ ean: '4000000000010', offers: [{ ...B }] }, inFeed, keys), 'delete')
})
test('wheel: same rules, lowest price from shops that deliver', () => {
  const r = purgeWheel({ offers: [{ ...B }, { ...A, in_stock: false, price: 40 }, { ...A }] }, inFeed)
  assert.deepEqual([r.minPrice, r.maxPrice, r.offerCount, r.inStock], [60, 60, 2, true])
  assert.equal(purgeWheel({ offers: [B] }, inFeed), 'delete'); assert.equal(purgeWheel({ offers: [A] }, inFeed), null)
})
test('check: missing shops are normal, a broken feed stops, an unusable feed is blocked', () => {
  const t = Array.from({ length: 10 }, (_, i) => ({ ean: `400000000${i}010`, offers: [A, B] }))
  const all = new Set(t.map((x) => x.ean))
  const r = compareCatalogue(t, all, shops)
  assert.deepEqual([r.gone, r.stop, r.lost, r.blocked], [0, [], [{ shop: 'Goodwheel DE', offers: 10 }], ''])
  assert.equal(compareCatalogue(t, new Set([...all].slice(0, 6)), shops).stop.length, 0)
  assert.equal(compareCatalogue(t, new Set([...all].slice(0, 4)), shops).stop.length, 1)
  assert.match(compareCatalogue(t, all, shops, { emptyFeeds: ['Goodwheel'] }).stop[0], /empty feed for Goodwheel/)
  assert.match(compareCatalogue(t, new Set(), shops).blocked, /reifen\.com/)
})
