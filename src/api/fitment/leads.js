import AutoApiEvent, { AUTO_API_EVENTS } from '../../models/autoApiEvent.js'
import { plans } from './data.js'
import { sendAdminPush } from '../adminAlerts/adminAlerts.service.js'
import { publishOpsEvent } from '../ops/liveFeed.js'
import { isTrackingBot } from '../utils/awinTracking.js'

const str = (v, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const planName = id => plans[id]?.name || id || '–'
const billingText = b => (b === 'yearly' ? 'jährlich' : 'monatlich')
const OPS_URL = `${(process.env.FRONTEND_URL || 'https://www.reifexa.de').replace(/\/$/, '')}/ops`

/**
 * POST /api/fitment/event – one funnel step from the Auto-API pages.
 * Owner push only for "checkout opened" (once per visitor per 30 min); the
 * order itself is announced by notifyAutoApiOrder() after it is saved.
 */
export async function recordAutoApiEvent(req) {
  const b = req.body || {}
  const type = str(b.type, 30)
  if (!AUTO_API_EVENTS.includes(type) || type === 'submit') return { ok: false, reason: 'type' }
  if (isTrackingBot(req.headers['user-agent'])) return { ok: false, reason: 'bot' }
  const doc = {
    type,
    plan: Object.hasOwn(plans, b.plan) ? b.plan : '',
    billing: b.billing === 'yearly' ? 'yearly' : b.billing === 'monthly' ? 'monthly' : '',
    sid: str(b.sid, 64).replace(/[^\w-]/g, ''),
    path: str(b.path, 200),
    referrer: str(b.referrer, 300),
    utmSource: str(b.utmSource, 80),
    utmCampaign: str(b.utmCampaign, 120),
  }
  // the same visitor reloading the checkout is one lead, not five
  const recent = doc.sid
    ? await AutoApiEvent.exists({ sid: doc.sid, type, createdAt: { $gte: new Date(Date.now() - 30 * 60000) } })
    : null
  await AutoApiEvent.create(doc)
  if (type === 'checkout_view' && !recent) {
    const where = doc.utmSource || (doc.referrer ? safeHost(doc.referrer) : '')
    publishOpsEvent({ type: 'autoapi', kind: 'admin_autoapi', step: type, plan: doc.plan, title: `Auto-API Checkout: ${planName(doc.plan)}`, body: billingText(doc.billing) })
    sendAdminPush('autoapi', {
      kind: 'admin_autoapi',
      title: `🛒 Auto-API: jemand ist im Checkout (${planName(doc.plan)})`,
      body: `Tarif ${planName(doc.plan)}, ${billingText(doc.billing)}${where ? ` · über ${where}` : ''}`,
      tag: `autoapi-checkout-${doc.sid || Date.now()}`,
      url: OPS_URL,
    }).catch(err => console.error('[AUTO-API PUSH]', err?.message || err))
  }
  return { ok: true }
}

/** After an order (POST /access) was stored. */
export async function notifyAutoApiOrder({ plan, billing, company, name, email, sid }) {
  await AutoApiEvent.create({ type: 'submit', plan, billing, sid: str(sid, 64).replace(/[^\w-]/g, '') }).catch(() => {})
  const price = plans[plan]?.price ? (billing === 'yearly' ? `${plans[plan].priceYearly} €/Jahr` : `${plans[plan].price} €/Monat`) : 'kostenlos'
  publishOpsEvent({ type: 'autoapi', kind: 'admin_autoapi', step: 'submit', plan, title: `Neue Auto-API Bestellung: ${planName(plan)}`, body: company || name || email })
  return sendAdminPush('autoapi', {
    kind: 'admin_autoapi',
    title: `✅ Neue Auto-API Bestellung: ${planName(plan)} (${price})`,
    body: `${company || name || ''}${company || name ? ' · ' : ''}${email} – jetzt prüfen und Rechnung senden`,
    tag: `autoapi-order-${Date.now()}`,
    url: OPS_URL,
    requireInteraction: true,
  }).catch(err => console.error('[AUTO-API PUSH]', err?.message || err))
}

function safeHost(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}
