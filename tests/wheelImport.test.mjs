import test from 'node:test'
import assert from 'node:assert/strict'
process.env.AWIN_CLOAK_SECRET = 'test-secret-test-secret-test-sec'
const { buildWheelDocs, wheelSlug } = await import('../src/api/wheels/import.js')
const { wheelFilter, toCard } = await import('../src/api/wheels/routes.js')

const row = (o) => ({
  aw_deep_link: `https://www.awin1.com/pclick.php?p=${o.id}&a=1&m=${o.mid}`,
  aw_product_id: String(o.id), merchant_id: String(o.mid), merchant_name: o.shop, brand_name: o.brand,
  product_name: o.name, search_price: String(o.price), in_stock: o.stock ?? '1', ean: o.ean || '',
  aw_image_url: `https://img.example/${o.id}.jpg`, category_name: 'Alufelgen', currency: 'EUR', delivery_time: '2-4 Werktage',
})

const rows = [
  row({ id: 1, mid: 14701, shop: 'Reifentiefpreis DE', brand: 'Borbet', name: 'Borbet Y 8x18 ET45 5x112 ML57,1 black glossy', price: 189.9, ean: '4260123456789' }),
  row({ id: 2, mid: 22988, shop: 'Reifen24 DE', brand: 'Borbet', name: 'BORBET Y 8,0x18 ET45 5x112 57,1 schwarz glänzend', price: 179.5, ean: '4260123456789' }),
  row({ id: 3, mid: 22988, shop: 'Reifen24 DE', brand: 'Ronal', name: 'Ronal R70 7,5x17 ET35 5x112 76,1 jetblack-matt', price: 149 }),
  row({ id: 4, mid: 22988, shop: 'Reifen24 DE', brand: 'Continental', name: 'Continental PremiumContact 6 205/55 R16 91V', price: 89 }),
  { ...row({ id: 5, mid: 1, shop: 'X', brand: 'Rial', name: 'Rial Lucca 7x16 ET38 4x100', price: 99 }), aw_deep_link: 'https://shop.example/no-affiliate' },
]

test('buildWheelDocs groups by EAN, cheapest first, cloaked links, skips tyres and non-AWIN rows', () => {
  const { docs, skipped } = buildWheelDocs(rows, { dedicatedFeed: false })
  assert.equal(skipped, 2)
  assert.equal(docs.length, 2)
  const borbet = docs.find((d) => d.brand === 'Borbet')
  assert.equal(borbet.offerCount, 2)
  assert.equal(borbet.minPrice, 179.5)
  assert.equal(borbet.offers[0].vendor, 'Reifen24 DE')
  assert.ok(borbet.offers[0].affiliate_product_cloak_url && !borbet.offers[0].affiliate_product_cloak_url.includes('awin1'))
  assert.equal(borbet.pcdLabel, '5x112'); assert.equal(borbet.centerBore, 57.1); assert.equal(borbet.colorGroup, 'Schwarz')
  assert.match(borbet.slug, /^borbet-y-8x18-et45-5x112-/)
  assert.equal(docs.find((d) => d.brand === 'Ronal').design, 'R70')
  assert.equal(wheelSlug(borbet), borbet.slug)
})

test('wheelFilter builds the expected Mongo query', () => {
  const f = wheelFilter({ diameter: '18,19', pcd: '5x114.3', et_min: '35', et_max: '50', hub: '57.1', color: 'Schwarz', type: 'alu,bogus', price_max: '300', q: 'borbet y' })
  assert.deepEqual(f.diameter, { $in: [18, 19] })
  assert.deepEqual(f.pcdLabel, { $in: ['5x114,3'] })
  assert.deepEqual(f.et, { $gte: 35, $lte: 50 })
  assert.ok(f.centerBore.$gte > 57 && f.centerBore.$gte < 57.1)
  assert.deepEqual(f.type, { $in: ['alu'] })
  assert.equal(f.minPrice.$lte, 300)
  assert.ok(f.$or[0].name.test('Borbet Y 8x18'))
})

test('wheelFilter: missing or empty params add no price/ET limits', () => {
  assert.deepEqual(wheelFilter({}), { minPrice: { $gt: 0 } })
  assert.deepEqual(wheelFilter({ diameter: '18', et_min: '', price_max: '' }), { minPrice: { $gt: 0 }, diameter: { $in: [18] } })
  assert.deepEqual(wheelFilter({ et_min: '0' }).et, { $gte: 0 })
})

test('toCard: three cheapest shops and one extra with labels, real shop count, no raw affiliate URLs', () => {
  const c = toCard({ _id: 'w', slug: 's', offerCount: 3, offers: [{ price: 103, original_affiliate_url: 'x', vendor: 'c' }, { price: 100, vendor: 'a' }, { price: 102, vendor: 'b' }, { price: 104, vendor: 'd' }, { price: 190, vendor: 'e' }, { price: 90, vendor: 'sold', in_stock: false }] })
  assert.deepEqual(c.offers.map((o) => [o.vendor, o.spot, o.extra]), [['a', 'best_price', undefined], ['b', 'second_price', undefined], ['c', 'third_price', undefined], ['d', 'option', true]])
  assert.equal(c.offerCount, 6)
  assert.ok(c.offers.every((o) => !('original_affiliate_url' in o)))
})
