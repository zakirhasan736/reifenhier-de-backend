import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDeliveryCost } from '../src/api/utils/offerPricing.js'
import { maxDeliveryDays, pickCardOffers } from '../src/api/utils/cardOffers.js'

const o = (vendor, price, delivery_cost, extra = {}) => ({ vendor, price, delivery_cost, ...extra })
const H = 3600000
const view = (list) => list.map((x) => [x.vendor, x.spot, ...(x.extra ? ['extra'] : [])])

test('always the three cheapest in price order; best total is labelled where it stands', () => {
  const offers = [o('A', 80, '5.90'), o('B', 81.5, '0.00'), o('C', 82, '4,90'), o('D', 95, '0')]
  assert.deepEqual(view(pickCardOffers(offers)), [['A', 'best_price'], ['B', 'best_total'], ['C', 'third_price']])
})
test('best total outside the three becomes the extra shop', () => {
  const offers = [o('A', 80, '5.90'), o('B', 81, '5.90'), o('C', 82, '5.90'), o('D', 83, '0')]
  assert.deepEqual(view(pickCardOffers(offers)).at(-1), ['D', 'best_total', 'extra'])
})
test('unknown or conditional shipping: nobody is called best total', () => {
  assert.equal(parseDeliveryCost('Kostenlose Lieferung (ab 2 Reifen)'), undefined)
  assert.equal(parseDeliveryCost('Kostenlos'), 0)
  assert.equal(parseDeliveryCost('5.95'), 5.95)
  for (const v of ['', 'Kostenlose Lieferung (ab 2 Reifen)'])
    assert.deepEqual(view(pickCardOffers([o('A', 80, '5.90'), o('B', 81.5, '0'), o('C', 82, v)])), [['A', 'best_price'], ['B', 'second_price'], ['C', 'third_price']])
})
test('shops within 5% take equal turns in the two extra places, none above it', () => {
  const offers = [o('A', 80, '0'), o('B', 81, '0'), o('C', 82, '0'), o('D', 83, '0'), o('E', 83.5, '0'), o('F', 84, '0'), o('G', 84.5, '0')]
  const seen = {}
  for (let i = 0; i < 30; i++) {
    const list = pickCardOffers(offers, { seed: 'p1', now: i * H, tolerancePct: 5 })
    assert.deepEqual(list.slice(0, 3).map((x) => x.vendor), ['A', 'B', 'C'])
    assert.equal(list.length, 5)
    for (const x of list.slice(3)) { assert.equal(x.spot, 'option'); assert.equal(x.extra, true); seen[x.vendor] = (seen[x.vendor] || 0) + 1 }
  }
  assert.deepEqual(seen, { D: 20, E: 20, F: 20 })
})
test('best total and one more shop never name the same shop twice', () => {
  const offers = [o('A', 80, '5.90'), o('B', 81, '5.90'), o('C', 82, '5.90'), o('D', 83, '0'), o('E', 83.5, '5.90')]
  assert.deepEqual(view(pickCardOffers(offers)).slice(3), [['D', 'best_total', 'extra'], ['E', 'option', 'extra']])
})
test('sold out never gets a label and only fills an empty place', () => {
  assert.deepEqual(view(pickCardOffers([o('A', 80, '0'), o('X', 50, '0', { in_stock: false })])), [['A', 'best_price'], ['X', undefined]])
  assert.equal(pickCardOffers([o('X', 50, '0', { in_stock: false })])[0].spot, undefined)
  assert.deepEqual(pickCardOffers([]), [])
})
test('delivery days from the shop texts', () => {
  assert.equal(maxDeliveryDays({ delivery_time: 'sofort versandfertig, Lieferfrist 5-7 Werktage' }), 7)
  assert.equal(maxDeliveryDays({ delivery_time: '1 - 3 Werktage' }), 3)
  assert.equal(maxDeliveryDays({ vendor: 'Reifentiefpreis DE', delivery_time: '' }), 5)
  assert.equal(maxDeliveryDays({ vendor: 'X', delivery_time: '' }), undefined)
  assert.equal(maxDeliveryDays({ vendor: 'X', delivery_time: 'sofort lieferbar' }), undefined)
})

const t = (vendor, price, delivery_cost, delivery_time) => o(vendor, price, delivery_cost, { delivery_time })
const REAL = [ // Triangle TW401 205/55 R16, 23 Dec 2026
  t('Reifentiefpreis DE', 42.76, '0', ''), t('reifen DE', 44.34, '0.00', 'sofort versandfertig, Lieferfrist 5-7 Werktage'),
  t('Reifen24 DE', 47.55, '5.95', 'sofort versandfertig, Lieferfrist 1-3 Werktage'), t('Reifen.com', 51.5, '0.00', '2-5 Werktage'),
]
test('real prices: the fastest shop is labelled among the three', () => {
  assert.deepEqual(view(pickCardOffers(REAL)), [['Reifentiefpreis DE', 'best_price'], ['reifen DE', 'second_price'], ['Reifen24 DE', 'fastest']])
})
test('the fastest shop outside the three is the extra shop', () => {
  const offers = [REAL[0], REAL[1], t('Reifen.com', 45.5, '0', '2-5 Werktage'), REAL[2]]
  assert.deepEqual(view(pickCardOffers(offers)).at(-1), ['Reifen24 DE', 'fastest', 'extra'])
})
test('no "fastest" when it is not certain, already the best price, or too expensive', () => {
  const none = (offers) => assert.ok(!pickCardOffers(offers).some((x) => x.spot === 'fastest'))
  none([...REAL, t('Neu', 60, '0', '')])
  none([t('Schnell', 42, '0', '1-3 Werktage'), ...REAL.slice(1)])
  none([REAL[0], REAL[1], t('Reifen24 DE', 49.5, '0', '1-3 Werktage')])
})
const { pickHighlights } = await import('../src/api/utils/cardOffers.js')
test('product page: fastest and one shop near the best price, never the best price itself', () => {
  const r = pickHighlights(REAL, { seed: 'x', now: 0 })
  assert.deepEqual(r.map((x) => [x.vendor, x.spot]), [['Reifen24 DE', 'fastest'], ['reifen DE', 'option']])
})
test('product page: shops within 5% take equal turns, none above', () => {
  const offers = [o('A', 80, ''), o('B', 81, ''), o('C', 83, ''), o('D', 90, '')]
  const seen = {}
  for (let i = 0; i < 20; i++) for (const x of pickHighlights(offers, { seed: 'p', now: i * H, tolerancePct: 5 })) seen[x.vendor + x.spot] = (seen[x.vendor + x.spot] || 0) + 1
  assert.deepEqual(seen, { Boption: 10, Coption: 10 })
  assert.deepEqual(pickHighlights([o('A', 80, '0')]), [])
})
