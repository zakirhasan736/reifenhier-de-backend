import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createHash } from 'node:crypto'

const { Vehicle, Access } = await import('../src/api/fitment/data.js')
const { cleanVersions, generationsOf, saveGenerationVersions } = await import('../src/api/fitment/service.js')
const { router } = await import('../src/api/fitment/routes.js')

test('cleanVersions: valid sizes only, years inside the generation, shop check, no junk', () => {
  const market = new Set(['225/40 R18', '205/55 R16'])
  const out = cleanVersions([
    { name: ' 2.0  TSI GTI ', fuel: 'petrol', powerKw: 180, yearFrom: 2018, yearTo: null,
      sizes: [
        { width: '225', height: '40', diameter: '18', loadIndex: '92', speedIndex: 'y', standard: true },
        { width: '235', height: '35', diameter: '19', loadIndex: '999', speedIndex: 'X', standard: false },
        { width: 'abc', height: '40', diameter: '18' },
        { width: '225', height: '40', diameter: '18', standard: false }, // duplicate
      ] },
    { name: '2.0 TSI GTI', yearFrom: 2020, sizes: [{ width: '225', height: '40', diameter: '18' }] }, // duplicate version
    { name: 'e-Golf', fuel: 'rocket', powerKw: 99999, sizes: [{ width: '205', height: '55', diameter: '16', standard: false }] },
    { name: 'No sizes', sizes: [] },
    { name: '', sizes: [{ width: '205', height: '55', diameter: '16' }] },
  ], { generation: 'Golf 8 (CD)', yearFrom: 2019, yearTo: 2024, market, source: 'KI-Vorschlag (x) – bitte prüfen' })

  assert.equal(out.length, 2)
  const gti = out[0]
  assert.equal(gti.name, '2.0 TSI GTI')
  assert.equal(gti.yearFrom, 2019) // clipped to the generation
  assert.equal(gti.yearTo, 2024)
  assert.equal(gti.powerKw, 180)
  assert.deepEqual(gti.sizes.map((s) => [s.size, s.standard, s.market, s.loadIndex, s.speedIndex]), [
    ['225/40 R18', true, true, '92', 'Y'],
    ['235/35 R19', false, false, undefined, undefined], // implausible indexes dropped, not sold → flagged
  ])
  const ev = out[1]
  assert.equal(ev.fuel, undefined)
  assert.equal(ev.powerKw, undefined)
  assert.equal(ev.sizes[0].standard, true) // at least one standard size

  // a facelift with later years stays its own version
  const face = cleanVersions([
    { name: 'GTI', yearFrom: 2019, yearTo: 2023, sizes: [{ width: '225', height: '40', diameter: '18' }] },
    { name: 'GTI', yearFrom: 2024, yearTo: 2026, sizes: [{ width: '235', height: '35', diameter: '19' }] },
  ], { generation: 'Golf 8', yearFrom: 2019, yearTo: 2026, source: 's' })
  assert.equal(face.length, 2)
})

test('generationsOf: one entry per generation with its year span', () => {
  const g = generationsOf({ fitments: [
    { variant: 'Golf 7', yearFrom: 2012, yearTo: 2017, size: 'a' },
    { variant: 'Golf 7', yearFrom: 2014, yearTo: 2020, size: 'b' },
    { variant: 'Golf 8', yearFrom: 2019, yearTo: 2026, size: 'c' },
  ] })
  assert.deepEqual(g, [
    { generation: 'Golf 7', yearFrom: 2012, yearTo: 2020 },
    { generation: 'Golf 8', yearFrom: 2019, yearTo: 2026 },
  ])
})

test('saveGenerationVersions keeps reviewed versions and other generations', async (t) => {
  const stored = [
    { generation: 'Golf 8', name: 'GTI', reviewed: true, sizes: [] },
    { generation: 'Golf 8', name: 'Old AI', reviewed: false, sizes: [] },
    { generation: 'Golf 7', name: '1.4 TSI', reviewed: false, sizes: [] },
  ]
  t.mock.method(Vehicle, 'findById', () => ({ select: () => ({ lean: async () => ({ versions: stored }) }) }))
  let update = null
  t.mock.method(Vehicle, 'updateOne', async (_f, u) => { update = u; return {} })
  const n = await saveGenerationVersions('id', 'Golf 8', [
    { generation: 'Golf 8', name: 'gti', reviewed: false, sizes: [] }, // reviewed one wins
    { generation: 'Golf 8', name: '1.5 eTSI', reviewed: false, sizes: [] },
  ])
  assert.equal(n, 2)
  assert.deepEqual(update.$set.versions.map((v) => `${v.generation}/${v.name}`), ['Golf 8/GTI', 'Golf 7/1.4 TSI', 'Golf 8/1.5 eTSI'])
  assert.equal(update.$addToSet['versionsAi.done'], 'Golf 8')
})

const app = express()
app.use(express.json())
app.use('/f', router)
const server = app.listen(0)
const base = `http://127.0.0.1:${server.address().port}/f`
test.after(() => server.close())
const key = `rfx_${'c'.repeat(64)}`
const hash = createHash('sha256').update(key).digest('hex')
const golf = {
  make: 'VW', model: 'Golf', key: 'vw:golf', rank: 2, reviewed: false,
  fitments: [{ size: '225/40 R18', variant: 'Golf 8 (CD)', yearFrom: 2019, yearTo: 2026, axle: 'both', source: 'x' }],
  versions: [
    { generation: 'Golf 8 (CD)', name: '2.0 TSI GTI', fuel: 'petrol', powerKw: 180, yearFrom: 2020, yearTo: 2026, reviewed: false, source: 'x',
      sizes: [{ size: '225/40 R18', axle: 'both', standard: true, loadIndex: '92', speedIndex: 'Y', market: true }, { size: '235/35 R19', axle: 'both', standard: false, market: false }] },
    { generation: 'Golf 7 (5G)', name: '1.4 TSI', yearFrom: 2012, yearTo: 2017, reviewed: true, source: 'x', sizes: [{ size: '205/55 R16', axle: 'both', standard: true, market: true }] },
  ],
}

test('v1/versions: Pro+ only, filtered by year; /sizes?version= picks one version', async (t) => {
  const account = { _id: 'v', plan: 'free', status: 'active', requestedIps: ['8.8.8.8'], keyHash: hash }
  t.mock.method(Access, 'findOne', () => ({ lean: async () => account }))
  t.mock.method(Access, 'findOneAndUpdate', async () => ({ requests: 1 }))
  t.mock.method(Vehicle, 'findOne', (q) => ({ lean: async () => (q.key === 'vw:golf' ? golf : null) }))
  process.env.FITMENT_TRUSTED_PROXY_IP = '127.0.0.1'
  const get = (p) => fetch(`${base}${p}`, { headers: { authorization: `Bearer ${key}`, 'x-fitment-client-ip': '8.8.8.8' } })

  let r = await get('/v1/versions?make=VW&model=Golf')
  assert.equal(r.status, 403)
  assert.equal((await r.json()).error, 'plan_upgrade_required')
  assert.equal((await get('/v1/sizes?make=VW&model=Golf&version=GTI')).status, 403)

  account.plan = 'pro'
  let j = await (await get('/v1/versions?make=VW&model=Golf&year=2021')).json()
  assert.equal(j.count, 1)
  assert.equal(j.versions[0].name, '2.0 TSI GTI')
  assert.deepEqual(j.versions[0].sizes.map((s) => [s.size, s.standard, s.soldInGermany, s.loadIndex]), [['225/40 R18', true, true, '92'], ['235/35 R19', false, false, null]])
  j = await (await get('/v1/versions?make=VW&model=Golf')).json()
  assert.equal(j.count, 2)
  assert.equal(j.versions[1].verified, true)

  j = await (await get('/v1/sizes?make=VW&model=Golf&year=2015&version=1.4%20tsi')).json()
  assert.equal(j.version, '1.4 TSI')
  assert.equal(j.verified, true)
  assert.equal((await get('/v1/sizes?make=VW&model=Golf&version=V12')).status, 404)
  // without version: unchanged generation answer
  j = await (await get('/v1/sizes?make=VW&model=Golf&year=2021')).json()
  assert.deepEqual(j.sizes.map((s) => s.size), ['225/40 R18'])
})
