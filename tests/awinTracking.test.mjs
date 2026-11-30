import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareAwinExitUrl } from '../src/api/utils/awinTracking.js'

test('prepareAwinExitUrl overwrites a wrong publisher id with ours', () => {
  const url = prepareAwinExitUrl(
    'https://www.awin1.com/pclick.php?a=1111111&m=9352&p=abc',
    {
      affiliateId: '2985775',
      vendorId: '9352',
      productId: '507f1f77bcf86cd799439011',
      from: 'product-details-page',
      vendor: 'giga',
    }
  )
  const parsed = new URL(url)
  assert.equal(parsed.searchParams.get('a'), '2985775')
  assert.equal(parsed.searchParams.get('m'), '9352')
  assert.match(parsed.searchParams.get('clickref') || '', /^rx-/)
})

test('prepareAwinExitUrl fills missing publisher and merchant ids', () => {
  const url = prepareAwinExitUrl('https://www.awin1.com/pclick.php?p=abc', {
    affiliateId: '2985775',
    vendorId: '1234',
    productId: 'abc123',
    from: 'product-card',
  })
  const parsed = new URL(url)
  assert.equal(parsed.searchParams.get('a'), '2985775')
  assert.equal(parsed.searchParams.get('m'), '1234')
  assert.equal(parsed.searchParams.get('utm_source'), null)
})
