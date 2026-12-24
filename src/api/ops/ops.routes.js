import express from 'express';
import { requireAdmin } from '../../middleware/adminAuth.js';
import {
    overview,
    series,
    transactions,
    jobs,
    rerunImport,
    runFeedPrices,
    runShopPrices,
    subscribePush,
    unsubscribePush,
    testPush,
    pushStatus,
    pushPrefs,
    homepageSession,
    updateHomepageSession,
    stream,
    trackingHealth,
    refreshSales,
} from './ops.controller.js';
import { autoApiOverview } from './autoApi.js';
import { conversionReport } from './conversion.js';
import { subscribers } from './subscribers.js';
import { awinClickCompare } from './awinCompare.js';

const router = express.Router();

router.use(requireAdmin);
router.get('/stream', stream);
router.get('/auto-api', autoApiOverview);
router.get('/overview', overview);
router.get('/subscribers', subscribers);
router.get('/series', series);
router.get('/transactions', transactions);
router.get('/homepage', homepageSession);
router.put('/homepage', updateHomepageSession);
router.get('/tracking', trackingHealth);
router.get('/conversion', conversionReport);
router.get('/awin-compare', awinClickCompare);
router.post('/tracking/refresh-sales', refreshSales);
router.get('/jobs', jobs);
router.post('/jobs/import', rerunImport);
router.post('/jobs/feed-prices', runFeedPrices);
router.post('/jobs/shop-prices', runShopPrices);
router.get('/push/status', pushStatus);
router.post('/push/subscribe', subscribePush);
router.post('/push/unsubscribe', unsubscribePush);
router.post('/push/test', testPush);
router.post('/push/prefs', pushPrefs);

export default router;
