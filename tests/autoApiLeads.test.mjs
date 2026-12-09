import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createHash } from 'node:crypto'

const { Vehicle, Access, plans } = await import('../src/api/fitment/data.js')
const { router } = await import('../src/api/fitment/routes.js')
const { default: AutoApiEvent } = await import('../src/models/autoApiEvent.js')
const { default: AdminPush } = await import('../src/models/adminPushSubscription.js')
const { sendAdminPush } = await import('../src/api/adminAlerts/adminAlerts.service.js')

const app = express()
app.use(express.json())
app.use('/f', router)
const server = app.listen(0)
const base = `http://127.0.0.1:${server.address().port}/f`
test.after(() => server.close())

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
const golf = {
  _id: 'g', make: 'VW', model: 'Golf', key: 'vw:golf', rank: 3, reviewed: true,
  fitments: [
    { size: '205/55 R16', variant: 'Golf 7 (5G)', yearFrom: 2012, yearTo: 2020, axle: 'both', source: 'Geprüft', loadIndex: '91', speedIndex: 'V' },
    { size: '225/45 R17', variant: 'Golf 8 (CD)', yearFrom: 2019, yearTo: 2024, axle: 'both', source: 'KI-Vorschlag (x)', loadIndex: '94', speedIndex: 'W' },
  ],
}

test('push: auto-api alerts use their own device switch, sales/clicks unchanged', async (t) => {
  const filters = []
  t.mock.method(AdminPush, 'find', (f) => { filters.push(f); return { lean: async () => [] } })
  await sendAdminPush('autoapi', { title: 'x' })
  await sendAdminPush('sale', { title: 'x' })
  await sendAdminPush('click', { title: 'x' })
  assert.deepEqual(filters[0], { enabled: true, notifyAutoApi: { $ne: false } }) // old devices without the field get it
  assert.deepEqual(filters[1], { enabled: true, notifySales: true })
  assert.deepEqual(filters[2], { enabled: true, notifyClicks: true })
})

test('event: checkout view is stored and alerts the owner once per visitor', async (t) => {
  const created = []
  const pushed = []
  let seen = false
  t.mock.method(AutoApiEvent, 'create', async (d) => { created.push(d); return d })
  t.mock.method(AutoApiEvent, 'exists', async () => (seen ? { _id: 1 } : null))
  t.mock.method(AdminPush, 'find', (f) => { pushed.push(f); return { lean: async () => [] } })
  const post = (body, ua = UA) => fetch(`${base}/event`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': ua }, body: JSON.stringify(body) })

  let r = await post({ type: 'checkout_view', plan: 'pro', billing: 'yearly', sid: 'abc-1', utmSource: 'linkedin', email: 'not-stored@x.de' })
  assert.equal(r.status, 204)
  await new Promise((res) => setTimeout(res, 20))
  assert.equal(created[0].plan, 'pro')
  assert.equal(created[0].billing, 'yearly')
  assert.equal(created[0].email, undefined) // no personal data
  assert.equal(pushed.length, 1)

  seen = true // same visitor reloads the checkout
  await post({ type: 'checkout_view', plan: 'pro', sid: 'abc-1' })
  await new Promise((res) => setTimeout(res, 20))
  assert.equal(created.length, 2)
  assert.equal(pushed.length, 1)

  // bots, unknown types and fake "submit" events are not recorded
  assert.equal((await post({ type: 'checkout_view', sid: 'b' }, 'Googlebot/2.1 (+http://www.google.com/bot.html)')).status, 202)
  assert.equal((await post({ type: 'submit', plan: 'pro' })).status, 202)
  assert.equal((await post({ type: 'hack' })).status, 202)
  assert.equal(created.length, 2)
  // plan_select does not push
  seen = false
  await post({ type: 'plan_select', plan: 'advanced', sid: 'z' })
  await new Promise((res) => setTimeout(res, 20))
  assert.equal(pushed.length, 1)
})

test('catalog: public years per model without tyre sizes', async (t) => {
  t.mock.method(Vehicle, 'findOne', (q) => ({ lean: async () => (q.key === 'vw:golf' ? golf : null) }))
  const j = await (await fetch(`${base}/catalog/years?make=Volkswagen&model=Golf`)).json()
  assert.equal(j.years[0], 2024)
  assert.equal(j.years.at(-1), 2012)
  assert.equal(j.variants[0].variant, 'Golf 8 (CD)')
  assert.equal(JSON.stringify(j).includes('205/55'), false)
  const none = await (await fetch(`${base}/catalog/years?make=VW&model=Unbekannt`)).json()
  assert.deepEqual(none.years, [])
})

const key = `rfx_${'b'.repeat(64)}`
const hash = createHash('sha256').update(key).digest('hex')

test('v1 cascade: years and sizes respect plan, index fields and IP', async (t) => {
  const account = { _id: 'y', plan: 'free', status: 'active', requestedIps: ['8.8.8.8'], keyHash: hash }
  t.mock.method(Access, 'findOne', () => ({ lean: async () => account }))
  let counted = 0
  t.mock.method(Access, 'findOneAndUpdate', async () => ({ requests: ++counted }))
  t.mock.method(Vehicle, 'findOne', (q) => ({ lean: async () => (q.key === 'vw:golf' ? golf : null) }))
  process.env.FITMENT_TRUSTED_PROXY_IP = '127.0.0.1'
  const get = (path) => fetch(`${base}${path}`, { headers: { authorization: `Bearer ${key}`, 'x-fitment-client-ip': '8.8.8.8' } })

  let r = await get('/v1/sizes?make=VW&model=Golf&year=2016')
  assert.equal(r.status, 200)
  let j = await r.json()
  assert.deepEqual(j.sizes.map((s) => s.size), ['205/55 R16'])
  assert.equal(j.sizes[0].loadIndex, undefined) // free: no indexes
  assert.equal(r.headers.get('x-ratelimit-remaining'), String(plans.free.daily - 1))

  account.plan = 'pro'
  j = await (await get('/v1/sizes?make=VW&model=Golf&year=2020')).json()
  assert.deepEqual(j.sizes.map((s) => [s.size, s.loadIndex]), [['205/55 R16', '91'], ['225/45 R17', '94']])
  assert.equal(j.sizes[1].source, 'reifexa (KI, ungeprüft)')

  j = await (await get('/v1/years?make=VW&model=Golf')).json()
  assert.equal(j.generations.length, 2)

  golf.rank = 80 // outside free's top 50
  account.plan = 'free'
  assert.equal((await get('/v1/years?make=VW&model=Golf')).status, 404)
  golf.rank = 3

  assert.equal((await get('/v1/sizes?make=VW')).status, 400) // model missing, not counted
  account.requestedIps = ['1.1.1.1']
  assert.equal((await get('/v1/makes')).status, 403)
  assert.equal((await fetch(`${base}/v1/makes`)).status, 401)
})
