import test from 'node:test'
import assert from 'node:assert/strict'
import { donorFinder, findPlaceholders, imageModelKey, sourceUrls } from '../src/api/utils/imageFill.js'
import { checkColumns, checkFeedUrl, compareCatalogue, feedSettings, REQUIRED } from '../src/api/utils/feedCheck.js'

const px = 'https://images2.productserve.com/?w=200&h=200&url=ssl%3Ashop.example.de%2Fa.jpg&feedId=1&k=x'
test('image sources: shop URLs first, AWIN proxy last, gallery used, no "no image" files', () => {
  assert.deepEqual(sourceUrls({ product_image: '/images/product-image/2026/08/a.webp', awin_image_url: px, gallery_images: ['https://b.de/g.jpg', 'https://b.de/no-image.png'], alternate_image_four: 'https://b.de/4.jpg' }),
    ['https://shop.example.de/a.jpg', 'https://b.de/4.jpg', 'https://b.de/g.jpg', px])
  assert.deepEqual(sourceUrls({}), [])
})
test('same model means every word of the name', () => {
  const k = (n, b) => imageModelKey(n, b)
  assert.equal(k('205/55 R16 94V WinterContact TS 870 XL', 'Continental'), k('Continental 225/45 R17 91H WinterContact TS 870', 'Continental'))
  assert.notEqual(k('205/55 R16 94V WinterContact TS 870 XL', 'Continental'), k('205/55 R16 94V WinterContact TS 860 XL', 'Continental'))
  assert.notEqual(k('225/40 R18 92Y Pilot Sport 4', 'Michelin'), k('225/40 R18 92Y Pilot Sport 4 S', 'Michelin'))
  assert.equal(k('175/65 R14 86T Snow Lion TR 777 XL', 'Triangle'), 'triangle|snow lion tr 777')
  assert.equal(k('205/55 R16 91V', 'X'), ''); assert.equal(k('205/55 R16 91V Eco', ''), '')
})
test('one picture on three brands is a placeholder, on one brand it is not', () => {
  const f = (hash, brand) => ({ hash, brand })
  assert.deepEqual([...findPlaceholders([f('x', 'A'), f('x', 'B'), f('x', 'C'), f('y', 'A'), f('y', 'a '), f('y', 'A'), f('', 'A'), f('', 'B'), f('', 'C')])], ['x'])
})
test('donor: same model and season, nearest rim size', () => {
  const p = (d, img, season = 'Winterreifen', name = 'TW401') => ({ product_name: `205/55 R${d} 94V ${name}`, brand_name: 'Triangle', merchant_product_third_category: season, diameter: `R${d}`, product_image: img })
  const find = donorFinder([p(20, 'a'), p(17, 'b'), p(16, 'c', 'Sommerreifen')])
  assert.equal(find(p(16)).product_image, 'b'); assert.equal(find(p(16, '', 'Ganzjahresreifen')), null); assert.equal(find(p(16, '', 'Winterreifen', 'TR777')), null)
})
test('feed link and columns', () => {
  assert.match(checkFeedUrl('').error, /missing/); assert.match(checkFeedUrl('abc').error, /valid/); assert.match(checkFeedUrl('https://x.de/a.csv').error, /AWIN download/)
  const u = 'https://productdata.awin.com/datafeed/download/apikey/SECRET/language/de/fid/1,2/columns/ean%2Csearch_price/format/csv/delimiter/%2C/compression/gzip/'
  const c = checkFeedUrl(u); assert.deepEqual(c, { feeds: ['1', '2'], columns: ['ean', 'search_price'] })
  assert.match(checkFeedUrl(u.replace('format/csv', 'format/xml')).error, /xml/)
  assert.deepEqual(feedSettings(`A=1\nAWIN_CSV_URL="${u}"\n#AWIN_OLD=${u}\nAWIN_CSV_URL_NEW=${u}`), ['AWIN_CSV_URL', 'AWIN_CSV_URL_NEW'])
  assert.deepEqual(checkColumns([...REQUIRED]).missing, ['ean']); assert.deepEqual(checkColumns([...REQUIRED, 'product_GTIN']).missing, [])
})
test('stops when a shop or many tyres would vanish', () => {
  const t = Array.from({ length: 10 }, (_, i) => ({ ean: `0400000000${i}10`, vendors: ['A', 'B'] }))
  const keys = new Set(t.map((x) => x.ean.replace(/^0+/, '')))
  assert.deepEqual(compareCatalogue(t, keys, new Set(['a', 'B'])).stop, [])
  assert.equal(compareCatalogue(t, keys, new Set(['A'])).lost[0].offers, 10)
  assert.equal(compareCatalogue(t, new Set([...keys].slice(0, 8)), new Set(['A', 'B'])).stop.length, 1)
})
