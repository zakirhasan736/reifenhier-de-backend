/**
 * Click → sale funnel for /ops ("Why 100+ clicks but < 5 sales?").
 *
 * Answers, for the last N days (default 30, max 90 = click TTL):
 *  - how many clicks are real German shoppers (unique visitors, DE/AT/CH share,
 *    repeat clicks on several shops by the same visitor)
 *  - clicks vs sales per shop (a shop with many clicks and 0 sales usually
 *    means: programme paused/declined, broken landing, or price mismatch)
 *  - clicks per device and per page/tool, sales per page/tool (from clickref)
 */
import Click from '../../models/click.js';
import AwinTransaction from '../../models/awinTransaction.js';
import { slugTrack } from '../utils/awinTracking.js';

const DACH = ['DE', 'AT', 'CH'];

/** clickref = rx-<productId>-<source>; productId is [\w]+ so source = rest. */
export function sourceFromClickRef(ref) {
    const m = /^rx-[a-z0-9_]+-(.+)$/i.exec(String(ref || ''));
    return m ? m[1].toLowerCase() : 'unknown';
}

const rate = (sales, clicks) => (clicks ? Math.round((sales / clicks) * 1000) / 10 : 0);

export async function conversionReport(req, res) {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 90);
    const since = new Date(Date.now() - days * 86400000);
    const clickMatch = { clicked_at: { $gte: since }, suspect: { $ne: true } };
    const txMatch = { transactionDate: { $gte: since } };

    const [totals, byCountry, byDevice, bySource, byVendor, txs, suspectClicks] = await Promise.all([
        Click.aggregate([
            { $match: clickMatch },
            {
                $group: {
                    _id: null,
                    clicks: { $sum: 1 },
                    visitors: { $addToSet: { $ifNull: ['$uuid', '$ip'] } },
                    visitorProduct: { $addToSet: { v: { $ifNull: ['$uuid', '$ip'] }, p: '$product_id' } },
                },
            },
            {
                $project: {
                    clicks: 1,
                    visitors: { $size: '$visitors' },
                    visitorProducts: { $size: '$visitorProduct' },
                },
            },
        ]),
        Click.aggregate([
            { $match: clickMatch },
            { $group: { _id: { $toUpper: { $ifNull: ['$country', 'unknown'] } }, clicks: { $sum: 1 } } },
            { $sort: { clicks: -1 } },
            { $limit: 12 },
        ]),
        Click.aggregate([
            { $match: clickMatch },
            { $group: { _id: { $ifNull: ['$device_type', 'unknown'] }, clicks: { $sum: 1 } } },
            { $sort: { clicks: -1 } },
        ]),
        Click.aggregate([
            { $match: clickMatch },
            { $group: { _id: { $toLower: { $ifNull: ['$source', 'unknown'] } }, clicks: { $sum: 1 } } },
            { $sort: { clicks: -1 } },
            { $limit: 15 },
        ]),
        Click.aggregate([
            { $match: clickMatch },
            {
                $group: {
                    _id: { $ifNull: ['$awin_merchant_id', '$vendor_id'] },
                    vendor: { $last: '$vendor' },
                    clicks: { $sum: 1 },
                    awinLinks: {
                        $sum: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$awin_affiliate_id', ''] } }, 0] }, 1, 0] },
                    },
                },
            },
            { $sort: { clicks: -1 } },
            { $limit: 40 },
        ]),
        AwinTransaction.find(txMatch).select('merchantId merchantName status saleAmount commission clickRef').lean(),
        Click.countDocuments({ clicked_at: { $gte: since }, suspect: true }),
    ]);

    const t = totals[0] || { clicks: 0, visitors: 0, visitorProducts: 0 };
    const dachClicks = byCountry.filter(r => DACH.includes(r._id)).reduce((s, r) => s + r.clicks, 0);

    const saleByMerchant = new Map();
    const saleBySource = new Map();
    let approved = 0;
    let declined = 0;
    let commission = 0;
    for (const tx of txs) {
        const key = String(tx.merchantId || tx.merchantName || '');
        const m = saleByMerchant.get(key) || { sales: 0, commission: 0, declined: 0, name: tx.merchantName };
        m.sales += 1;
        m.commission += Number(tx.commission) || 0;
        if (/declined/i.test(tx.status || '')) m.declined += 1;
        saleByMerchant.set(key, m);
        const src = sourceFromClickRef(tx.clickRef);
        saleBySource.set(src, (saleBySource.get(src) || 0) + 1);
        if (/approved/i.test(tx.status || '')) approved += 1;
        if (/declined/i.test(tx.status || '')) declined += 1;
        commission += Number(tx.commission) || 0;
    }

    const vendors = byVendor.map(row => {
        const id = String(row._id || '');
        const s = saleByMerchant.get(id) || { sales: 0, commission: 0, declined: 0 };
        return {
            vendor: row.vendor || s.name || 'Unknown',
            merchantId: id,
            clicks: row.clicks,
            nonAwinClicks: row.clicks - row.awinLinks,
            sales: s.sales,
            declined: s.declined,
            commission: Math.round(s.commission * 100) / 100,
            rate: rate(s.sales, row.clicks),
            flag:
                row.clicks - row.awinLinks > 0
                    ? 'untracked_links'
                    : row.clicks >= 20 && s.sales === 0
                      ? 'no_sales'
                      : '',
        };
    });
    // Sales from shops that got no logged click in the window (late reports, cookie returns)
    const clickedIds = new Set(vendors.map(v => v.merchantId));
    const salesWithoutClicks = [...saleByMerchant.entries()]
        .filter(([id]) => !clickedIds.has(id))
        .map(([id, s]) => ({ merchantId: id, vendor: s.name || id, sales: s.sales }));

    res.json({
        days,
        since,
        clicks: t.clicks,
        // bot bursts: redirected to AWIN but not counted above
        suspectClicks,
        uniqueVisitors: t.visitors,
        uniqueVisitorProducts: t.visitorProducts,
        clicksPerVisitor: t.visitors ? Math.round((t.clicks / t.visitors) * 10) / 10 : 0,
        dachClicks,
        dachShare: rate(dachClicks, t.clicks),
        sales: txs.length,
        approved,
        declined,
        commission: Math.round(commission * 100) / 100,
        rateVsClicks: rate(txs.length, t.clicks),
        rateVsVisitors: rate(txs.length, t.visitors),
        byCountry: byCountry.map(r => ({ country: r._id, clicks: r.clicks })),
        byDevice: byDevice.map(r => ({ device: r._id, clicks: r.clicks, share: rate(r.clicks, t.clicks) })),
        // clickref carries slugTrack(from, 16) — group click sources the same way
        bySource: Object.values(
            bySource.reduce((acc, r) => {
                const key = slugTrack(r._id, 16) || 'unknown';
                acc[key] = acc[key] || { source: key, clicks: 0 };
                acc[key].clicks += r.clicks;
                return acc;
            }, {}),
        ).map(r => ({
            ...r,
            sales: saleBySource.get(r.source) || 0,
            rate: rate(saleBySource.get(r.source) || 0, r.clicks),
        })),
        vendors,
        salesWithoutClicks,
    });
}
