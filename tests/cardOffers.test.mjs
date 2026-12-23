import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDeliveryCost } from '../src/api/utils/offerPricing.js'
import { pickCardOffers } from '../src/api/utils/cardOffers.js'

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
