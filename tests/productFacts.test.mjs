import test from 'node:test'
import assert from 'node:assert/strict'
import { modelKey, sizeComparison } from '../src/api/product/productFacts.js'

test('modelKey groups index variants of one model, separates other models', () => {
  const k = (n) => modelKey(n, 'Dunlop')
  assert.equal(k('195/55 R16 91V Sport Blu Response XL'), k('195/55 R16 87H Sport Blu Response'))
  assert.notEqual(k('195/55 R16 91V Sport Blu Response XL'), k('195/55 R16 87V Blue Response TG'))
  assert.notEqual(k('195/55 R16 91V Sport Blu Response XL'), k('195/55 R16 87T SP Winter Sport 4D MS MO MFS'))
  assert.equal(modelKey('195/65 R15 91V Bravuris 6 EVc', 'Barum'), modelKey('195/65 R15 95T Bravuris 6 XL EVc', 'Barum'))
  assert.notEqual(modelKey('195/65 R15 91T Polaris 6 EVc', 'Barum'), modelKey('195/65 R15 91V Bravuris 6 EVc', 'Barum'))
  assert.equal(modelKey('Continental 205/65 R16C 107/105T VanContact Eco 8PR', 'Continental'), 'vancontact eco')
})

test('sizeComparison ranks price and EU label within the same size + season', () => {
  const mk = (i, o) => ({ _id: 'p' + i, merchant_product_third_category: 'Sommerreifen', cheapest_offer: 60 + i * 5, wet_grip: 'B', fuel_class: 'C', tyre_label_info: { noise_level_db: 70 + (i % 3) }, ...o })
  const peers = Array.from({ length: 10 }, (_, i) => mk(i))
  const me = mk(99, { cheapest_offer: 62, wet_grip: 'A', fuel_class: 'C', tyre_label_info: { noise_level_db: 69 } })
  const r = sizeComparison(me, [...peers, me])
  assert.equal(r.compared, 10)
  assert.equal(r.season, 'Sommerreifen')
  assert.equal(r.cheaperThanPct, 90)
  assert.equal(r.wetGripPct, 100)
  assert.equal(r.fuelPct, 100)
  assert.equal(r.quietPct, 100)
  assert.equal(sizeComparison(me, peers.slice(0, 3)), null)
})
