/**
 * Polls the AWIN Publisher API for transactions and pushes new sales /
 * status changes to the owner's devices.
 *
 * Env:
 *   AWIN_API_TOKEN          OAuth token from https://ui.awin.com/awin-api
 *   AWIN_PUBLISHER_ID       (falls back to AWIN_AFFILIATE_ID) e.g. 2985775
 *   AWIN_POLL_MINUTES       default 10
 *   AWIN_POLL_LOOKBACK_DAYS default 3
 *   AWIN_DEEP_SWEEP_DAYS    default 30 (daily catch-up, AWIN max window 31)
 *
 * Why the daily deep sweep: the 10-minute poll only asks for sales dated in
 * the last 3 days. Shops that upload orders late (batch/offline tracking,
 * weekend backlogs, manual adds) report sales with their ORIGINAL purchase
 * date — older than 3 days at the moment they appear — so the short poll
 * never saw them and they were missing from /ops, push and the stats.
 */
import cron from 'node-cron'
import { recordAwinTransaction, normaliseApiTx } from './adminAlerts.service.js'
import AwinTransaction from '../../models/awinTransaction.js'

const API = 'https://api.awin.com'

function fmt(d) {
  // AWIN wants yyyy-MM-ddThh:mm:ss (no ms, no Z) with timezone param
  return d.toISOString().slice(0, 19)
}

async function fetchTransactions({ publisherId, token, start, end, dateType }) {
  const url = new URL(`${API}/publishers/${publisherId}/transactions/`)
  url.searchParams.set('startDate', fmt(start))
  url.searchParams.set('endDate', fmt(end))
  url.searchParams.set('timezone', 'UTC')
  url.searchParams.set('dateType', dateType)

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  if (res.status === 429) throw new Error('AWIN rate limited (429)')
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`AWIN API ${res.status}: ${text.slice(0, 200)}`)
  }
  const data = await res.json()
  return Array.isArray(data) ? data : []
}

let running = false

/** Last poll result, shown on /ops so a missing or rejected token is visible. */
const lastPoll = { at: null, ok: null, error: '', seen: 0, fresh: 0 }
export function getAwinPollStatus() {
  const configured = Boolean(process.env.AWIN_API_TOKEN && (process.env.AWIN_PUBLISHER_ID || process.env.AWIN_AFFILIATE_ID))
  return { configured, ...lastPoll }
}

export async function pollAwinTransactionsOnce({ lookbackDays: lookbackOverride } = {}) {
  const token = process.env.AWIN_API_TOKEN
  const publisherId = process.env.AWIN_PUBLISHER_ID || process.env.AWIN_AFFILIATE_ID
  if (!token || !publisherId) return { skipped: 'not_configured' }
  if (running) return { skipped: 'already_running' }
  running = true

  const lookbackDays = Math.min(Number(lookbackOverride || process.env.AWIN_POLL_LOOKBACK_DAYS || 3), 31)
  const end = new Date()
  const start = new Date(end.getTime() - lookbackDays * 86400000)
  let seen = 0
  let fresh = 0
  try {
    // Very first run: import history silently so you don't get 30 pushes at once.
    const silent = (await AwinTransaction.estimatedDocumentCount()) === 0
    // 'transaction' finds new sales; 'validation' finds approvals/declines.
    for (const dateType of ['transaction', 'validation']) {
      const list = await fetchTransactions({ publisherId, token, start, end, dateType })
      for (const t of list) {
        const tx = normaliseApiTx(t)
        if (!tx.transactionId) continue
        seen += 1
        const r = await recordAwinTransaction(tx, 'api', { silent })
        if (r.isNew) fresh += 1
      }
    }
    if (fresh) console.log(`[AWIN poll] ${fresh} new transaction(s) (${seen} seen)`)
    Object.assign(lastPoll, { at: new Date(), ok: true, error: '', seen, fresh })
    return { seen, fresh }
  } catch (err) {
    console.error('[AWIN poll] failed:', err?.message || err)
    Object.assign(lastPoll, { at: new Date(), ok: false, error: String(err?.message || err).slice(0, 200), seen, fresh })
    return { error: err?.message }
  } finally {
    running = false
  }
}

/**
 * Start in ONE process only (the API, src/server.js): the ops live feed is
 * in-memory there, and two pollers could both see a new sale at once.
 */
export function startAwinTransactionPoller() {
  if (!process.env.AWIN_API_TOKEN) {
    console.warn('[AWIN poll] AWIN_API_TOKEN missing — sale polling disabled (webhook still works)')
    return
  }
  const minutes = Math.max(5, Number(process.env.AWIN_POLL_MINUTES || 10))
  cron.schedule(`*/${minutes} * * * *`, () => {
    pollAwinTransactionsOnce().catch(() => {})
  })
  // Daily deep sweep for late-reported sales (04:23 Berlin, outside the
  // import/price jobs). Also once ~2 min after boot so a restart catches up.
  const deepDays = Math.min(Math.max(Number(process.env.AWIN_DEEP_SWEEP_DAYS || 30), 4), 31)
  cron.schedule('23 4 * * *', () => {
    pollAwinTransactionsOnce({ lookbackDays: deepDays }).catch(() => {})
  }, { timezone: 'Europe/Berlin' })
  setTimeout(() => pollAwinTransactionsOnce({ lookbackDays: deepDays }).catch(() => {}), 120000)
  // First run shortly after boot
  setTimeout(() => pollAwinTransactionsOnce().catch(() => {}), 15000)
  console.log(`[AWIN poll] every ${minutes} min`)
}
