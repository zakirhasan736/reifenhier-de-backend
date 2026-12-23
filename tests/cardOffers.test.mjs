import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDeliveryCost } from '../src/api/utils/offerPricing.js'
import { maxDeliveryDays, pickCardOffers } from '../src/api/utils/cardOffers.js'

const o = (vendor, price, delivery_cost, extra = {}) => ({ vendor, price, delivery_cost, ...extra })
const H = 3600000
const view = (list) => list.map((x) => [x.vendor, x.spot])

test('cheapest first, best total second, a close shop third', () => {
  const offers = [o('A', 80, '5.90'), o('B', 81.5, '0.00'), o('C', 82, '4,90'), o('D', 95, '0')]
  assert.deepEqual(view(pickCardOffers(offers)), [['A', 'best_price'], ['B', 'best_total'], ['C', 'option']])
})

test('one unknown shipping cost: nobody is called best total', () => {
  const offers = [o('A', 80, '5.90'), o('B', 81.5, '0'), o('C', 82, '')]
  assert.deepEqual(view(pickCardOffers(offers)), [['A', 'best_price'], ['B', 'second_price'], ['C', 'option']])
})

test('every shop within the limit gets the same share, none above it', () => {
  const offers = [o('A', 80, '0'), o('B', 81, '0'), o('C', 82, '0'), o('D', 83, '0'), o('E', 84, '0'), o('F', 84.5, '0')]
  const seen = {}
  for (let i = 0; i < 30; i++) {
    const third = pickCardOffers(offers, { seed: 'p1', now: i * H, tolerancePct: 5 })[2].vendor
    seen[third] = (seen[third] || 0) + 1
  }
  assert.deepEqual(seen, { C: 10, D: 10, E: 10 })
})

test('out of stock never gets a label and only fills an empty place', () => {
  const offers = [o('A', 80, '0'), o('X', 50, '0', { in_stock: false })]
  assert.deepEqual(view(pickCardOffers(offers)), [['A', 'best_price'], ['X', undefined]])
  assert.equal(pickCardOffers([o('X', 50, '0', { in_stock: false })])[0].spot, undefined)
  assert.deepEqual(pickCardOffers([]), [])
})

test('"free from 2 tyres" is a condition, not 2 euro and not free for one tyre', () => {
  assert.equal(parseDeliveryCost('Kostenlose Lieferung (ab 2 Reifen)'), undefined)
  assert.equal(parseDeliveryCost('Kostenlos'), 0)
  assert.equal(parseDeliveryCost('5.95'), 5.95)
  const offers = [o('A', 80, '5.90'), o('B', 81.5, '0'), o('ReifenDirekt.de', 82, 'Kostenlose Lieferung (ab 2 Reifen)')]
  assert.deepEqual(view(pickCardOffers(offers)), [['A', 'best_price'], ['B', 'second_price'], ['ReifenDirekt.de', 'option']])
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
test('nobody close in price: the fastest shop gets the third spot', () => {
  assert.deepEqual(view(pickCardOffers(REAL)), [['Reifentiefpreis DE', 'best_price'], ['reifen DE', 'second_price'], ['Reifen24 DE', 'fastest']])
})
test('equally fast shops take turns', () => {
  const offers = [...REAL.slice(0, 2), t('Goodwheel DE', 47.15, '5.95', '1-3 Werktage'), ...REAL.slice(2)]
  const seen = {}
  for (let i = 0; i < 24; i++) { const v = pickCardOffers(offers, { now: i * H })[2]; seen[v.vendor] = (seen[v.vendor] || 0) + 1; assert.equal(v.spot, 'fastest') }
  assert.deepEqual(seen, { 'Goodwheel DE': 12, 'Reifen24 DE': 12 })
})
test('no "fastest" when it is not certain, already shown, or too expensive', () => {
  const third = (offers) => pickCardOffers(offers)[2].spot
  assert.equal(third([...REAL, t('Neu', 60, '0', '')]), undefined)
  assert.equal(third([t('Schnell', 42, '0', '1-3 Werktage'), ...REAL.slice(1)]), undefined)
  assert.equal(third([REAL[0], REAL[1], t('Reifen24 DE', 49.5, '0', '1-3 Werktage')]), undefined)
})
