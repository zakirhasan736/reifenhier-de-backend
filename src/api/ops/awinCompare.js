/**
 * Our shop clicks next to AWIN's own click count, per day.
 *
 * Why the numbers differ: we log every request to /to (bots and link
 * checkers included). AWIN counts a click only when a browser actually
 * arrives at awin1.com and passes AWIN's own bot / duplicate filtering, and
 * its dashboard updates with a delay. "Human" = not a bot burst and sent by a
 * real browser (js=1, set by the site's script when someone clicks).
 *
 * Source: AWIN Publisher API, advertiser performance report (needs
 * AWIN_API_TOKEN + AWIN_PUBLISHER_ID, same as the sales poller).
 */
import Click from '../../models/click.js';

const API = 'https://api.awin.com';
const TZ = 'Europe/Berlin';
const cache = new Map(); // key -> { at, data }
const CACHE_MS = 20 * 60000;

/** YYYY-MM-DD in Berlin for a Date */
export function berlinDate(d) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Last n Berlin dates, oldest first */
export function lastBerlinDays(n, now = new Date()) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) out.push(berlinDate(new Date(now.getTime() - i * 86400000)));
    return [...new Set(out)];
}

async function awinAdvertiserReport({ token, publisherId, day }) {
    const key = `${publisherId}:${day}`;
    const hit = cache.get(key);
    const today = berlinDate(new Date());
    if (hit && (day !== today ? true : Date.now() - hit.at < CACHE_MS)) return hit.data;
    const url = new URL(`${API}/publishers/${publisherId}/reports/advertiser`);
    url.searchParams.set('startDate', day);
    url.searchParams.set('endDate', day);
    url.searchParams.set('region', process.env.AWIN_REPORT_REGION || 'DE');
    url.searchParams.set('timezone', TZ);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (res.status === 429) throw new Error('AWIN rate limited (429) — try again in a minute');
    if (!res.ok) throw new Error(`AWIN report ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`);
    const rows = await res.json();
    const data = (Array.isArray(rows) ? rows : []).map((r) => ({
        advertiserId: String(r.advertiserId ?? ''),
        advertiserName: r.advertiserName || '',
        clicks: Number(r.clicks) || 0,
        sales: Number(r.totalNo) || 0,
        commission: Number(r.totalComm) || 0,
    }));
    cache.set(key, { at: Date.now(), data });
    return data;
}

/** Our clicks per Berlin day: all, bot bursts / no-JS, human */
async function ourClicks(from) {
    const rows = await Click.aggregate([
        { $match: { clicked_at: { $gte: from }, behavior: { $in: [null, 'vendor_exit'] } } },
        {
            $group: {
                _id: {
                    d: { $dateToString: { format: '%Y-%m-%d', date: '$clicked_at', timezone: TZ } },
                    m: { $ifNull: ['$awin_merchant_id', { $ifNull: ['$vendor_id', ''] }] },
                    v: { $ifNull: ['$vendor', ''] },
                },
                all: { $sum: 1 },
                suspect: { $sum: { $cond: [{ $eq: ['$suspect', true] }, 1, 0] } },
                noJs: { $sum: { $cond: [{ $eq: ['$suspect_reason', 'no_js'] }, 1, 0] } },
            },
        },
    ]);
    return rows.map((r) => ({ day: r._id.d, merchantId: String(r._id.m), vendor: r._id.v, all: r.all, suspect: r.suspect, noJs: r.noJs }));
}

export async function awinClickCompare(req, res) {
    const token = process.env.AWIN_API_TOKEN;
    const publisherId = process.env.AWIN_PUBLISHER_ID || process.env.AWIN_AFFILIATE_ID;
    const days = lastBerlinDays(Math.min(Math.max(Number(req.query.days) || 7, 1), 14));
    const from = new Date(Date.now() - (days.length + 1) * 86400000);
    try {
        const ours = await ourClicks(from);
        const byDay = Object.fromEntries(days.map((d) => [d, { day: d, ourClicks: 0, botClicks: 0, noJsClicks: 0, humanClicks: 0, awinClicks: null, awinSales: null }]));
        const byShop = new Map();
        for (const r of ours) {
            const day = byDay[r.day];
            if (!day) continue;
            day.ourClicks += r.all;
            day.botClicks += r.suspect;
            day.noJsClicks += r.noJs;
            day.humanClicks += r.all - r.suspect;
            const s = byShop.get(r.merchantId) || { merchantId: r.merchantId, vendor: r.vendor, ourClicks: 0, humanClicks: 0, awinClicks: 0, awinSales: 0 };
            s.ourClicks += r.all;
            s.humanClicks += r.all - r.suspect;
            if (!s.vendor && r.vendor) s.vendor = r.vendor;
            byShop.set(r.merchantId, s);
        }

        let awinError = '';
        if (token && publisherId) {
            for (const d of days) {
                try {
                    const rows = await awinAdvertiserReport({ token, publisherId, day: d });
                    byDay[d].awinClicks = rows.reduce((a, r) => a + r.clicks, 0);
                    byDay[d].awinSales = rows.reduce((a, r) => a + r.sales, 0);
                    for (const r of rows) {
                        if (!r.clicks && !r.sales) continue;
                        const s = byShop.get(r.advertiserId) || { merchantId: r.advertiserId, vendor: r.advertiserName, ourClicks: 0, humanClicks: 0, awinClicks: 0, awinSales: 0 };
                        s.awinClicks += r.clicks;
                        s.awinSales += r.sales;
                        if (r.advertiserName) s.vendor = r.advertiserName;
                        byShop.set(r.advertiserId, s);
                    }
                } catch (err) {
                    awinError = String(err?.message || err);
                    break;
                }
            }
        }

        const list = days.map((d) => byDay[d]);
        const sum = (k) => list.reduce((a, r) => a + (r[k] || 0), 0);
        res.json({
            configured: Boolean(token && publisherId),
            awinError,
            note: 'AWIN counts a click only when a real browser reaches awin1.com and passes its bot/duplicate filter; its numbers can lag a few hours.',
            totals: {
                ourClicks: sum('ourClicks'),
                botClicks: sum('botClicks'),
                humanClicks: sum('humanClicks'),
                awinClicks: list.every((r) => r.awinClicks === null) ? null : sum('awinClicks'),
                awinSales: list.every((r) => r.awinSales === null) ? null : sum('awinSales'),
            },
            days: list,
            shops: [...byShop.values()].filter((s) => s.ourClicks || s.awinClicks).sort((a, b) => b.ourClicks - a.ourClicks),
        });
    } catch (err) {
        res.status(500).json({ error: String(err?.message || err) });
    }
}
