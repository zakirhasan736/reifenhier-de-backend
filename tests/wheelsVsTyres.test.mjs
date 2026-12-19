import test from 'node:test'
import assert from 'node:assert/strict'
import { isCarTyreGroup } from '../src/api/utils/validators.js'
import { isWheelRow } from '../src/api/wheels/parse.js'

// Mixed feed (tyres + wheels): the tyre import must keep tyres only, the wheel import wheels only.
const tyre = { merchant_name: 'Reifen.com', merchant_product_second_category: 'Reifen', merchant_product_third_category: 'Sommerreifen', product_name: 'Continental PremiumContact 6 205/55 R16 91V', category_name: 'Reifen' }
const tyreOther = { merchant_name: 'Reifen24 DE', product_name: 'Continental PremiumContact 6 205/55 R16 91V', category_name: 'Reifen' }
const wheelRc = { merchant_name: 'Reifen.com', merchant_product_second_category: 'Felgen', merchant_product_third_category: 'Alufelgen', product_name: 'Borbet Y 8x18 ET45 5x112 ML57,1 black glossy', category_name: 'Felgen' }
const wheelOther = { merchant_name: 'Reifen24 DE', product_name: 'RONAL R70 7,5x17 ET35 5x112 76,1', category_name: 'Alufelgen' }
const complete = { merchant_name: 'Reifen.com', merchant_product_second_category: 'Kompletträder', merchant_product_third_category: 'Winter', product_name: 'Kompletträder 6,5x16 ET46 5x112 mit Continental 205/55 R16 91H', category_name: 'Kompletträder' }

test('tyre import ignores wheel rows in a mixed feed', () => {
  assert.equal(isCarTyreGroup([tyre, tyreOther]), true)
  assert.equal(isCarTyreGroup([wheelRc]), false)
  assert.equal(isCarTyreGroup([wheelOther]), false)
  assert.equal(isCarTyreGroup([complete]), false)
})

test('wheel import ignores tyre rows in a mixed feed', () => {
  for (const r of [tyre, tyreOther]) assert.equal(isWheelRow(r, { dedicatedFeed: false }), false)
  for (const r of [wheelRc, wheelOther, complete]) assert.equal(isWheelRow(r, { dedicatedFeed: false }), true)
})
