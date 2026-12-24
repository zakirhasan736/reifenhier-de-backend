import NewsletterSubscriber from '../../models/NewsletterSubscriber.js';
import { mailService } from '../newsletter/mailer.js';

const PAGE = 10;
const NOT_CONFIRMED = { status: { $in: ['subscribed', 'pending'] }, confirmedAt: null };
/** What the owner wants to see: gets emails / has not confirmed yet / left. */
export const FILTERS = {
    all: {},
    confirmed: { status: 'subscribed', confirmedAt: { $ne: null } },
    waiting: NOT_CONFIRMED,
    unsubscribed: { status: 'unsubscribed' },
};

export const stateOf = (r) => (r.status === 'unsubscribed' ? 'unsubscribed' : r.status === 'subscribed' && r.confirmedAt ? 'confirmed' : 'waiting');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** GET /api/ops/subscribers?filter=confirmed&q=gmail&page=1 */
export async function subscribers(req, res) {
    try {
        const filter = Object.hasOwn(FILTERS, String(req.query.filter)) ? String(req.query.filter) : 'all';
        const q = String(req.query.q || '').trim().toLowerCase().slice(0, 100);
        const page = Math.max(1, Math.trunc(Number(req.query.page)) || 1);
        const where = { ...FILTERS[filter], ...(q ? { email: { $regex: escapeRegex(q) } } : {}) };
        const names = Object.keys(FILTERS);
        const [rows, total, week, ...counts] = await Promise.all([
            NewsletterSubscriber.find(where).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * PAGE).limit(PAGE)
                .select('email status source subscribedAt reSubscribedAt createdAt confirmedAt unsubscribedAt weekly monthly size lastWeekly lastMonthly').lean(),
            NewsletterSubscriber.countDocuments(where),
            NewsletterSubscriber.countDocuments({ createdAt: { $gte: new Date(Date.now() - 7 * 86400000) } }),
            ...names.map((n) => NewsletterSubscriber.countDocuments(FILTERS[n])),
        ]);
        res.set('Cache-Control', 'no-store');
        res.json({
            page, pages: Math.max(1, Math.ceil(total / PAGE)), total, newThisWeek: week,
            counts: Object.fromEntries(names.map((n, i) => [n, counts[i]])),
            mail: { ready: Boolean(mailService()), automatic: process.env.NEWSLETTER_AUTO === 'true' },
            rows: rows.map((r) => ({
                id: String(r._id), email: r.email, state: stateOf(r), source: r.source || '',
                signedUp: r.reSubscribedAt || r.subscribedAt || r.createdAt || null,
                confirmed: r.confirmedAt || null, left: r.status === 'unsubscribed' ? r.unsubscribedAt || null : null,
                weekly: r.weekly !== false, monthly: r.monthly !== false, size: r.size || '',
                lastWeekly: r.lastWeekly || '', lastMonthly: r.lastMonthly || '',
            })),
        });
    } catch (err) {
        console.error('[OPS subscribers]', err.message);
        res.status(500).json({ error: 'Could not load the subscribers.' });
    }
}
