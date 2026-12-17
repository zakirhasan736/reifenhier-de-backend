import test from 'node:test'
import assert from 'node:assert/strict'
import { parseWheelSpecs, isWheelRow, designName, pcdLabel } from '../src/api/wheels/parse.js'

const p = (name, extra = {}) => parseWheelSpecs({ product_name: name, ...extra })

test('classic German name: 8x18 ET45 5x112 ML57,1 black glossy', () => {
  const s = p('Borbet Y 8x18 ET45 5x112 ML57,1 black glossy')
  assert.equal(s.width, 8); assert.equal(s.diameter, 18); assert.equal(s.et, 45)
  assert.equal(s.bolts, 5); assert.equal(s.pcd, 112); assert.equal(s.centerBore, 57.1)
  assert.equal(s.colorGroup, 'Schwarz'); assert.equal(s.finish, 'glänzend'); assert.equal(s.type, 'alu')
})

test('comma decimals, bare centre bore after PCD', () => {
  const s = p('RONAL R70-blue 7,5x17 ET35 5x112 76,1 jetblack-matt')
  assert.equal(s.width, 7.5); assert.equal(s.diameter, 17); assert.equal(s.et, 35)
  assert.equal(s.pcd, 112); assert.equal(s.centerBore, 76.1); assert.equal(s.finish, 'matt')
})

test('8Jx18 H2, LK 5/112, ET with space, 114,3', () => {
  let s = p('Dezent TR 8Jx18 H2 LK 5/112 ET 45')
  assert.equal(s.width, 8); assert.equal(s.diameter, 18); assert.equal(s.pcd, 112); assert.equal(s.et, 45)
  s = p('Alutec Grip 7,0x17 5x114,3 ET40 graphit')
  assert.equal(s.pcd, 114.3); assert.equal(s.bolts, 5); assert.equal(s.colorGroup, 'Grau / Anthrazit')
})

test('diameter-first order 18x8.0 and specs in other columns', () => {
  const s = p('MAK Stockholm 18x8.0', { specifications: 'Lochkreis: 5x112 · Einpresstiefe: 45 mm · Mittenloch: 66,5', colour: 'Mattschwarz' })
  assert.equal(s.width, 8); assert.equal(s.diameter, 18); assert.equal(s.et, 45); assert.equal(s.centerBore, 66.5)
  assert.equal(s.colorGroup, 'Schwarz')
})

test('complete wheel with tyre size, steel rim', () => {
  const s = p('Kompletträder Winter 6,5x16 ET46 5x112 mit Continental 205/55 R16 91H')
  assert.equal(s.type, 'komplettrad'); assert.equal(s.tyreSize, '205/55 R16')
  assert.equal(p('Kronprinz Stahlfelge 6x15 ET47 5x112').type, 'stahl')
})

test('certificate and load', () => {
  const s = p('Rial Lucca 7x16 ET38 4x100 ML63,3', { description: 'Mit ABE, Traglast 600 kg' })
  assert.equal(s.certificate, 'ABE'); assert.equal(s.loadKg, 600); assert.equal(s.bolts, 4); assert.equal(s.pcd, 100)
})

test('isWheelRow keeps wheels, drops tyres and accessories', () => {
  assert.ok(isWheelRow({ product_name: 'Borbet Y 8x18 ET45 5x112 ML57,1', category_name: 'Alufelgen' }))
  assert.ok(!isWheelRow({ product_name: 'Continental PremiumContact 6 205/55 R16 91V', category_name: 'Reifen' }))
  assert.ok(!isWheelRow({ product_name: 'Felgenschloss Set M14x1,5', category_name: 'Felgen Zubehör' }))
  assert.ok(!isWheelRow({ product_name: 'Motorrad Felge 3.5x17', category_name: 'Motorrad Felgen' }))
  // dedicated wheel feed without category, specs only
  assert.ok(isWheelRow({ product_name: 'Ronal R70 7,5x17 ET35 5x112' }, { dedicatedFeed: true }))
  // no bolt pattern → not usable
  assert.ok(!isWheelRow({ product_name: 'Alufelge 7x16 ET38', category_name: 'Alufelgen' }))
})

test('design name strips brand, specs and colours', () => {
  assert.equal(designName({ product_name: 'Borbet Y 8x18 ET45 5x112 ML57,1 black glossy' }, 'Borbet'), 'Y')
  assert.equal(designName({ product_name: 'RONAL R70-blue 7,5x17 ET35 5x112 76,1 jetblack-matt' }, 'Ronal'), 'R70')
  assert.equal(designName({ product_name: 'AEZ Straight 7x16 ET38 4x100 ML63,3 high gloss silver' }, 'AEZ'), 'Straight')
  assert.equal(designName({ product_name: 'MAK Stockholm 8x18 ET45 5x112 Gunmetal Mirror Face' }, 'MAK'), 'Stockholm')
  assert.equal(pcdLabel(5, 114.3), '5x114,3')
})
