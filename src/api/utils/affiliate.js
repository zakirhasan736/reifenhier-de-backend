import express from 'express'
import affiliateCloak from './affiliateCloak.js'
import {
  prepareAwinExitUrl,
  extractAwinAffiliateId,
  extractAwinMerchantId,
  isNonHumanExitRequest,
} from './awinTracking.js'
import {
  GIGA_MERCHANT_ID,
  germanGigaUrl,
  gigaGermanClickUrl,
  isGigaVendor,
} from './gigaShop.js'
import Product from '../../models/product.js'
import Wheel from '../../models/wheel.js'
import Click from '../../models/click.js'
import ProductInterest from '../../models/productInterest.js'
import geoip from 'geoip-lite'
import { notifyVendorClick } from '../adminAlerts/adminAlerts.service.js'

const router = express.Router()

// Exits per visitor before a click counts as a bot burst (env-tunable).
const BURST_10MIN = Math.max(3, Number(process.env.CLICK_BURST_10MIN || 8))
const BURST_DAY = Math.max(10, Number(process.env.CLICK_BURST_DAY || 25))
// Clicks without the site's js=1 marker count as bots (CLICK_REQUIRE_JS=0 turns it off)
const REQUIRE_JS = process.env.CLICK_REQUIRE_JS !== '0'

/**
 * The exact URL a shopper is sent to for a decoded offer link (AWIN deep link
 * with publisher id, merchant id and clickrefs). Shared with the audit script.
 */
export async function buildVendorExitTarget(decodedUrl, { productId, uuid, from, vendor, vendorId, campaignId } = {}) {
  let url = decodedUrl
  // Giga's feed is often the Swiss shop (.ch / CHF). Reifexa is DE — land on .de
  // while keeping merchant 9352 attribution.
  const gigaOffer = isGigaVendor({ vendor, vendor_id: vendorId }) || String(vendorId) === GIGA_MERCHANT_ID
  if (gigaOffer) {
    try {
      const parsed = new URL(decodedUrl)
      const ued = parsed.searchParams.get('ued') || ''
      const deDest = germanGigaUrl(ued)
      if (deDest && process.env.AWIN_AFFILIATE_ID) {
        url = gigaGermanClickUrl(process.env.AWIN_AFFILIATE_ID, deDest)
      }
    } catch {
      // keep original deep link
    }
  }
  return prepareAwinExitUrl(url, {
    productId,
    uuid,
    from,
    vendor,
    vendorId: vendorId || (gigaOffer ? GIGA_MERCHANT_ID : ''),
    campaignId: campaignId || process.env.AWIN_CAMPAIGN_ID || '566',
    affiliateId: process.env.AWIN_AFFILIATE_ID,
  })
}

function anonymizeIp(ip) {
  if (!ip || ip === 'unknown') return 'unknown'
  if (ip.includes('.')) {
    return ip.split('.').slice(0, 3).join('.') + '.0'
  }
  return ip
}

const PRIVATE_IP_RE = /^(10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|::1$|fc|fd|fe80:|::ffff:(10|127|192\.168)\.)/i

function publicIp(value) {
  const ip = String(value || '').trim().replace(/^\[|\]$/g, '')
  if (!ip || ip === 'unknown' || PRIVATE_IP_RE.test(ip)) return ''
  return ip
}

/**
 * The shopper's IP. Shop exits arrive via the site's /to route: the Next.js
 * server calls this API, so x-real-ip / the socket hold OUR server's address
 * (every click looked like the same US visitor). /to passes the visitor's IP
 * in x-client-ip; behind nginx the leftmost public x-forwarded-for entry is
 * the visitor too. Used for geo, bot bursts and de-duplication only — AWIN
 * attribution happens in the shopper's browser, not here.
 */
export function resolveClientIp(req) {
  const h = req.headers || {}
  const candidates = [
    h['cf-connecting-ip'],
    h['x-client-ip'],
    ...String(h['x-forwarded-for'] || '').split(','),
    h['x-real-ip'],
    req.socket?.remoteAddress,
  ]
  for (const c of candidates) {
    const ip = publicIp(c)
    if (ip) return ip
  }
  return 'unknown'
}

function clientContext(req) {
  const rawIp = resolveClientIp(req)

  const ip = anonymizeIp(rawIp)

  let country =
    req.headers['cf-ipcountry'] || req.headers['x-vercel-ip-country'] || null
  let city =
    req.headers['cf-ipcity'] || req.headers['x-vercel-ip-city'] || null

  if (!country && rawIp !== 'unknown') {
    const geo = geoip.lookup(rawIp)
    country = geo?.country || 'unknown'
    city = geo?.city || null
  }

  const ua = req.headers['user-agent'] || 'unknown'
  const device_type = /mobile/i.test(ua)
    ? 'mobile'
    : /tablet|ipad/i.test(ua)
      ? 'tablet'
      : 'desktop'
  const browser = /edg/i.test(ua)
    ? 'Edge'
    : /chrome|crios/i.test(ua)
      ? 'Chrome'
      : /safari/i.test(ua)
        ? 'Safari'
        : /firefox|fxios/i.test(ua)
          ? 'Firefox'
          : 'Unknown'
  const os = /windows/i.test(ua)
    ? 'Windows'
    : /mac os|macintosh/i.test(ua)
      ? 'macOS'
      : /android/i.test(ua)
        ? 'Android'
        : /iphone|ipad|ios/i.test(ua)
          ? 'iOS'
          : 'Unknown'

  return { ip, country, city, ua, device_type, browser, os }
}

async function logVendorClick(req, {
  productId,
  uuid = 'guest',
  from = 'unknown',
  vendor = '',
  vendorId = '',
  brandName = '',
  instruction = '',
  behavior = 'vendor_exit',
  clickref = '',
  campaignId = '',
  awinAffiliateId = '',
  awinMerchantId = '',
  isAwinLink = false,
  trafficSource = '',
  trafficChannel = '',
  jsConfirmed = false,
}) {
  if (!productId) return

  const ctx = clientContext(req)
  if (!/^[a-f0-9]{24}$/i.test(String(productId))) return
  // Tyre product, or a wheel (Felge) — wheel clicks are logged the same way,
  // so they show up in stats, /ops and the click push.
  let product = await Product.findById(productId).lean()
  let productType = 'tyre'
  if (!product) {
    productType = 'wheel'
    const wheel = await Wheel.findById(productId).lean()
    if (!wheel) return
    product = {
      _id: wheel._id,
      product_name: wheel.name,
      brand_name: wheel.brand,
      offers: wheel.offers,
      search_price: wheel.minPrice,
      cheapest_vendor: wheel.offers?.[0] ? { vendor: wheel.offers[0].vendor, vendor_id: wheel.offers[0].vendor_id } : undefined,
    }
  }

  const resolvedVendor =
    vendor ||
    product.vendor ||
    product.cheapest_vendor?.vendor ||
    ''
  const resolvedVendorId =
    vendorId ||
    product.vendor_id ||
    product.cheapest_vendor?.vendor_id ||
    ''

  // De-dupe double clicks / refreshes. 'guest' is shared by every visitor
  // without a uuid, so fall back to anonymised IP + user agent for them.
  const dedupeWho =
    uuid && uuid !== 'guest' ? { uuid } : { ip: ctx.ip, user_agent: ctx.ua }
  const recent = await Click.findOne({
    ...dedupeWho,
    product_id: productId,
    ...(resolvedVendorId ? { vendor_id: resolvedVendorId } : {}),
    clicked_at: { $gte: new Date(Date.now() - 30000) },
  }).lean()

  if (recent) return

  // Burst: one visitor leaving for shops many times in a few minutes is a
  // script/bot (real shoppers compare 1-4 offers). Still logged and still
  // redirected, but marked so stats and conversion use real shoppers only.
  let suspect
  let suspectReason
  if (REQUIRE_JS && !jsConfirmed) {
    suspect = true
    suspectReason = 'no_js'
  }
  try {
    const burstWho = uuid && uuid !== 'guest' ? { uuid } : ctx.ip !== 'unknown' ? { ip: ctx.ip } : null
    if (!suspect && burstWho) {
      const [last10min, lastDay] = await Promise.all([
        Click.countDocuments({ ...burstWho, clicked_at: { $gte: new Date(Date.now() - 10 * 60000) } }),
        Click.countDocuments({ ...burstWho, clicked_at: { $gte: new Date(Date.now() - 24 * 3600000) } }),
      ])
      if (last10min >= BURST_10MIN) {
        suspect = true
        suspectReason = `burst_${last10min + 1}_in_10min`
      } else if (lastDay >= BURST_DAY) {
        suspect = true
        suspectReason = `burst_${lastDay + 1}_in_24h`
      }
    }
  } catch {
    // stats only — never block the click
  }

  await Click.create({
    suspect,
    suspect_reason: suspectReason,
    product_id: product._id,
    product_name: product.product_name,
    product_type: productType,
    brand_name: brandName || product.brand_name || '',
    brand_id: product.brand_id || '',
    vendor: resolvedVendor,
    vendor_id: resolvedVendorId,
    uuid,
    source: from,
    instruction: instruction || from,
    behavior,
    referrer: req.headers.referer || req.headers.referrer || '',
    ip: ctx.ip,
    country: ctx.country,
    city: ctx.city,
    user_agent: ctx.ua,
    device_type: ctx.device_type,
    browser: ctx.browser,
    os: ctx.os,
    clickref,
    traffic_source: trafficSource,
    traffic_channel: trafficChannel,
    campaign_id: campaignId,
    awin_affiliate_id: awinAffiliateId,
    awin_merchant_id: awinMerchantId || resolvedVendorId,
    clicked_at: new Date(),
  })

  // Owner push: someone just left for a shop (fire-and-forget; not for bot bursts)
  if (!suspect) {
    const offers = Array.isArray(product.offers) ? product.offers : []
    const offer = offers.find(
      o =>
        (resolvedVendorId && String(o?.vendor_id) === String(resolvedVendorId)) ||
        (resolvedVendor && o?.vendor === resolvedVendor)
    )
    notifyVendorClick({
      productName: product.product_name,
      vendor: resolvedVendor,
      price: Number(offer?.price) || Number(product.search_price) || null,
      source: from,
      isAwinLink,
      merchantId: awinMerchantId || resolvedVendorId,
    }).catch(err => console.error('[ADMIN PUSH] click alert failed:', err?.message))
  }

  // Price-alert interest (vendor click ≈ purchase intent for affiliate site)
  if (uuid && uuid !== 'guest') {
    try {
      const offers = Array.isArray(product.offers) ? product.offers : []
      const prices = [
        Number(product.search_price),
        Number(product.cheapest_offer),
        ...offers.map(o => Number(o?.price)),
      ].filter(n => Number.isFinite(n) && n > 0)
      const cheapest = prices.length ? Math.min(...prices) : null
      const vendorOffer = offers.find(
        o =>
          (resolvedVendorId && o.vendor_id === resolvedVendorId) ||
          (resolvedVendor && o.vendor === resolvedVendor)
      )
      const vendorPrice = vendorOffer ? Number(vendorOffer.price) : null
      const isPurchaseCta = /angebot|kaufen|shop|purchase/i.test(
        instruction || from || ''
      )

      await ProductInterest.findOneAndUpdate(
        { uuid, productId: product._id },
        {
          $set: {
            slug: product.slug,
            productName: product.product_name,
            brandName: product.brand_name,
            dimensions: product.dimensions,
            lastPrice: cheapest,
            lastOfferCount: offers.length,
            preferredVendor: resolvedVendor,
            preferredVendorId: resolvedVendorId,
            ...(Number.isFinite(vendorPrice)
              ? { preferredVendorLastPrice: vendorPrice }
              : {}),
            clickedAt: new Date(),
            ...(isPurchaseCta ? { purchaseIntentAt: new Date() } : {}),
          },
          $setOnInsert: { notifyEnabled: false },
          $addToSet: {
            sources: isPurchaseCta ? 'purchase_intent' : 'vendor_click',
          },
        },
        { upsert: true }
      )
    } catch (interestErr) {
      console.error('ProductInterest upsert failed:', interestErr)
    }
  }
}

function setExitHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  res.setHeader('Pragma', 'no-cache')
  // Let AWIN see reifexa.de as the referring site (origin only, no path/query).
  // A blank referrer makes clicks look like untraceable/incentivised traffic.
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
}

/**
 * Neutral vendor exit (adblock-resistant path name).
 * Prefer this over /out/ which EasyList often blocks.
 */
/**
 * A token that no longer decodes (cloak secret rotated, cached page from before a
 * re-import, truncated URL) must not end at an error page: that shopper was on
 * the way to buy. Rebuild the link from the product's current offer for the same
 * vendor (or its cheapest offer).
 */
async function recoverOfferUrl(productId, vendorId, vendor) {
  if (!productId || !/^[a-f0-9]{24}$/i.test(String(productId))) return null
  try {
    const product = await Product.findById(productId)
      .select('offers affiliate_product_cloak_url product_affiliate_url cheapest_vendor')
      .lean()
    if (!product) return null
    const offers = Array.isArray(product.offers) ? product.offers : []
    const match =
      offers.find(o => vendorId && String(o?.vendor_id) === String(vendorId)) ||
      offers.find(o => vendor && o?.vendor === vendor) ||
      (!vendorId && !vendor ? offers.find(o => o?.vendor_id === product.cheapest_vendor?.vendor_id) : null)
    const candidates = match
      ? [match.affiliate_product_cloak_url, match.original_affiliate_url]
      : [product.affiliate_product_cloak_url, product.product_affiliate_url]
    for (const c of candidates) {
      if (!c) continue
      const url = /^https?:\/\//i.test(c) ? c : affiliateCloak.decodeAffiliateUrl(c)
      if (url && /^https?:\/\/(www\.)?awin1\.com\//i.test(url)) return url
    }
  } catch (err) {
    console.error('[vendor exit] offer recovery failed:', err?.message || err)
  }
  return null
}

async function handleVendorExit(req, res, token) {
  const q = { ...req.query, ...req.body }
  let decodedUrl = affiliateCloak.decodeAffiliateUrl(token)
  if (!decodedUrl) {
    decodedUrl = await recoverOfferUrl(q.product, q.vendorId, q.vendor)
    if (decodedUrl) {
      console.warn(`[vendor exit] undecodable token recovered from offer (product ${q.product}, vendor ${q.vendorId || q.vendor || '?'})`)
    } else {
      // Never a dead end: back to the product (or the list) so the shopper can try again.
      const frontend = (process.env.FRONTEND_URL || 'https://www.reifexa.de').replace(/\/$/, '')
      console.warn(`[vendor exit] undecodable token, no offer to recover (product ${q.product || '?'})`)
      setExitHeaders(res)
      try {
        const product = q.product && /^[a-f0-9]{24}$/i.test(String(q.product))
          ? await Product.findById(q.product).select('slug').lean()
          : null
        return res.redirect(302, product?.slug ? `${frontend}/produkte/${product.slug}` : `${frontend}/produkte`)
      } catch {
        return res.redirect(302, `${frontend}/produkte`)
      }
    }
  }

  const {
    product: productId,
    uuid = 'guest',
    from = 'unknown',
    vendor = '',
    vendorId = '',
    brand = '',
    instruction = '',
    behavior = 'vendor_exit',
  } = q

  const frontend = (process.env.FRONTEND_URL || 'https://www.reifexa.de').replace(
    /\/$/,
    ''
  )
  // Bots, link previews, prefetches and HEAD probes must not fire AWIN clicks
  // (they inflate clicks and drag conversion rate / EPC towards zero).
  if (isNonHumanExitRequest(req)) {
    setExitHeaders(res)
    if (productId) {
      try {
        const product = await Product.findById(productId).select('slug').lean()
        if (product?.slug) {
          return res.redirect(302, `${frontend}/produkte/${product.slug}`)
        }
      } catch {
        // fall through
      }
    }
    return res.redirect(302, `${frontend}/produkte`)
  }

  // No js=1 marker: nobody clicked this in a browser. Send it to the site's /to
  // page instead of AWIN: a real browser continues to the shop by itself there, a
  // bot that only follows links never gets the AWIN address.
  // Requests that already come from /to (x-client-ip) are never sent back: no loop.
  if (REQUIRE_JS && q.js !== '1' && req.headers['x-client-ip'] === undefined) {
    const back = new URLSearchParams()
    back.set('t', String(token))
    for (const [k, v] of Object.entries(q)) {
      if (typeof v === 'string' && k !== 't' && k !== 'token') back.set(k, v)
    }
    setExitHeaders(res)
    return res.redirect(302, `${frontend}/to?${back.toString()}`)
  }

  const campaignId = process.env.AWIN_CAMPAIGN_ID || '566'
  const exitUrl = await buildVendorExitTarget(decodedUrl, { productId, uuid, from, vendor, vendorId, campaignId })

  // Log the click in the background: the shopper is redirected immediately and a slow,
  // full or unreachable database can never block the way to the shop (lost sale).
  logVendorClick(req, {
    productId,
    uuid,
    from,
    vendor,
    vendorId,
    brandName: brand,
    instruction,
    behavior,
    clickref: (() => {
      try {
        return new URL(exitUrl).searchParams.get('clickref') || ''
      } catch {
        return ''
      }
    })(),
    campaignId,
    // set by the site from the visitor's session (see TrafficSource on the frontend)
    trafficSource: String(req.query.src || '').slice(0, 60),
    // js=1 is added by the site's script at the moment a person clicks; a bot
    // that only reads the HTML and requests the link does not have it.
    jsConfirmed: q.js === '1',
    trafficChannel: String(req.query.ch || '').slice(0, 20),
    awinAffiliateId: extractAwinAffiliateId(exitUrl) || '',
    awinMerchantId: extractAwinMerchantId(exitUrl) || vendorId || '',
    isAwinLink: (() => {
      try {
        return /(^|\.)awin1\.com$/i.test(new URL(exitUrl).hostname)
      } catch {
        return false
      }
    })(),
  }).catch(err => {
    if (err?.code === 8000 || /space quota/i.test(String(err?.message || ''))) {
      console.error('[vendor exit] click not logged – MongoDB storage quota reached')
      return
    }
    console.error('Click logging failed:', err?.message || err)
  })

  setExitHeaders(res)
  return res.redirect(302, exitUrl)
}

/** Primary adblock-safe GET exit */
router.get('/r/:token', async (req, res) => {
  return handleVendorExit(req, res, req.params.token)
})

/**
 * POST exit — form submits are less often list-blocked than GET /out/...
 * Body: { t|token, product, uuid, from, vendor, vendorId, brand, instruction }
 */
router.post('/r', express.urlencoded({ extended: true }), async (req, res) => {
  const token = req.body.t || req.body.token
  if (!token) return res.status(400).send('Missing token')
  return handleVendorExit(req, res, token)
})

/** Legacy alias — keep working but prefer /r */
router.get('/out/:cloaked', async (req, res) => {
  return handleVendorExit(req, res, req.params.cloaked)
})

export default router
