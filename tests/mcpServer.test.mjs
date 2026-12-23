import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
process.env.AWIN_CLOAK_SECRET = 'test-secret-test-secret-test-sec'
const { default: Product } = await import('../src/models/product.js')
const { default: Wheel } = await import('../src/models/wheel.js')
const { router, parseSize, sizeMath } = await import('../src/api/mcp/server.js')
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js')

const tyres = [
  { slug: 'conti-pc7-205-55-r16', ean: '4019238000001', product_name: 'Continental PremiumContact 7 205/55 R16 91V', brand_name: 'Continental', width: '205', height: '55', diameter: '16', lastIndex: '91', speedIndex: 'V', merchant_product_third_category: 'Sommerreifen', fuel_class: 'B', wet_grip: 'A', noise_class: 'B', cheapest_offer: 79.9, expensive_offer: 95, offers: [{ vendor: 'reifen.com', price: 82 }, { vendor: 'Reifentiefpreis DE', price: 79.9, delivery_time: '2–4 Tage' }] },
]
let lastFilter
const chain = (rows) => { const c = { select: () => c, sort: () => c, limit: () => c, lean: async () => rows }; return c }
Product.find = (f) => { lastFilter = f; return chain(tyres) }
Product.findOne = () => ({ lean: async () => tyres[0] })
Product.countDocuments = async () => 1
Product.aggregate = async () => [{ _id: 'Sommerreifen', count: 120, min: 49.9 }]
Wheel.find = () => chain([{ name: 'Borbet Y', brand: 'Borbet', width: 8, diameter: 18, et: 45, pcdLabel: '5x112', minPrice: 179.5, offerCount: 2, slug: 'borbet-y' }])
Wheel.countDocuments = async () => 1

test('helpers', () => {
  assert.deepEqual(parseSize('205/55 R16'), { width: '205', height: '55', diameter: '16' })
  assert.deepEqual(parseSize('2055516'), null)
  assert.equal(sizeMath('205/55 R16').overall_diameter_mm, 631.9)
})

test('MCP over HTTP: tools list + calls return reifexa links', async () => {
  const app = express(); app.use(express.json()); app.use('/mcp', router)
  const srv = app.listen(0); const port = srv.address().port
  const client = new Client({ name: 't', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)))
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(t => t.name).sort(), ['get_tyre_offers', 'price_drops', 'search_tyres', 'search_wheels', 'tyre_size_calculator', 'tyre_size_overview'])
  assert.ok(tools.every(t => t.annotations?.readOnlyHint))
  const r = await client.callTool({ name: 'search_tyres', arguments: { size: '205/55 R16', season: 'sommer', brand: 'Conti' } })
  assert.equal(lastFilter.width, '205'); assert.equal(lastFilter.merchant_product_third_category, 'Sommerreifen')
  assert.equal(r.structuredContent.tyres[0].url, 'https://www.reifexa.de/produkte/conti-pc7-205-55-r16')
  assert.equal(r.structuredContent.size_page, 'https://www.reifexa.de/reifen/205-55-r16')
  const o = await client.callTool({ name: 'get_tyre_offers', arguments: { slug: 'https://www.reifexa.de/produkte/conti-pc7-205-55-r16' } })
  assert.equal(o.structuredContent.offers[0].shop, 'Reifentiefpreis DE')
  assert.ok(!JSON.stringify(o).includes('awin1.com'), 'no raw affiliate links')
  const w = await client.callTool({ name: 'search_wheels', arguments: { diameter: 18, bolt_pattern: '5 x 112' } })
  assert.equal(w.structuredContent.wheels[0].url, 'https://www.reifexa.de/felgen/borbet-y')
  await client.close(); srv.close()
})
