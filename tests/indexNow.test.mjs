import test from 'node:test'
import assert from 'node:assert/strict'
const { buildPayload, submit, INDEXNOW_KEY } = await import('../src/api/utils/indexNowSubmit.js')

test('IndexNow payload: own host only, deduped, key + key location', () => {
  const p = buildPayload(['https://www.reifexa.de/', 'https://www.reifexa.de/', 'https://evil.example/x', 'https://www.reifexa.de/produkte/a'])
  assert.equal(p.host, 'www.reifexa.de')
  assert.equal(p.key, INDEXNOW_KEY)
  assert.equal(p.keyLocation, `https://www.reifexa.de/${INDEXNOW_KEY}.txt`)
  assert.deepEqual(p.urlList, ['https://www.reifexa.de/', 'https://www.reifexa.de/produkte/a'])
})

test('submit posts JSON to the IndexNow endpoint', async () => {
  let call
  const r = await submit(['https://www.reifexa.de/'], { fetchImpl: async (url, init) => { call = { url, init }; return { status: 202 } }, log: () => {} })
  assert.equal(r.status, 202)
  assert.match(call.url, /indexnow/)
  assert.equal(JSON.parse(call.init.body).urlList.length, 1)
})
