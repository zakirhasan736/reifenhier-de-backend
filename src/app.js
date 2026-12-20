// src/app.js
// Load env before any other local imports that may read process.env
import './loadEnv.js'
import { Sentry, sentryEnabled } from './instrument.js'
// import "./api/utils/cron-job.js";
import express from 'express';
import cors from 'cors';
import path from "path";
import { imageRoots } from "./api/utils/imageRoots.js";
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import { isMongoReady } from './config/db.js';

// Route imports
import adminRoutes from './api/admin/admin.routes.js';
import authRoutes from './api/auth/auth.routes.js';
import productRoutes from './api/product/product.routes.js';
import vendorRoutes from './api/vendors/vendor.routes.js';
import faqRoutes from './api/faq/faq.routes.js';
import favoriteRoutes from './api/favorite/favorite.routes.js';
import wishlistRoutes from './api/wishlist/wishlist.route.js';
import blogRoutes from './api/blogs/blog.routes.js';
import affiliateRouter from './api/utils/affiliate.js'; 
import newsletterRoutes from './api/newsletter/newsletter.route.js';
import analyticsRoutes from './api/analytics/analytics.routes.js';
import pushRoutes from './api/push/push.routes.js';
import searchlightRoutes from './api/searchlight/searchlight.routes.js';
import { liveTraffic } from './api/traffic/liveTraffic.js';
import trafficRoutes from './api/traffic/traffic.routes.js';
import adminAlertsRoutes from './api/adminAlerts/adminAlerts.routes.js';
import opsRoutes from './api/ops/ops.routes.js';

import { router as fitmentRoutes, adminRouter as fitmentAdminRoutes } from './api/fitment/routes.js';
import { router as wheelRoutes, adminRouter as wheelAdminRoutes } from './api/wheels/routes.js';
import { router as mcpRouter } from './api/mcp/server.js';
import { router as carPhotoRoutes, adminRouter as carPhotoAdminRoutes } from './api/wheels/carPhotos.js';

import { reviewRoutes, reviewAdminRoutes } from './api/reviews/reviews.routes.js';

const app = express();

// api.reifexa.de is data, not pages: keep every response out of Google's index
// ("Not found (404)" listed https://api.reifexa.de/). A header, not a robots.txt
// block, because Googlebot still has to fetch the API while rendering
// www.reifexa.de pages. Product images under /images stay indexable.
app.use((req, res, next) => {
    if (!req.path.startsWith('/images/')) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    next();
});
app.get('/', (_req, res) => {
    res.json({ ok: true, service: 'reifexa-api', site: 'https://www.reifexa.de' });
});

app.get('/health', (_req, res) => {
    res.json({
        ok: true,
        mongo: isMongoReady(),
        uptime: process.uptime(),
    })
})
app.get('/api/health', (_req, res) => {
    res.json({
        ok: true,
        mongo: isMongoReady(),
        uptime: process.uptime(),
    })
})

// Middleware

// --- CORS CONFIG START --- //
const allowedOrigins = [
    process.env.FRONTEND_URL || 'http://localhost:3000',
    process.env.ADMIN_DASHBOARD_URL || 'http://localhost:3001',
    'https://www.reifexa.de',
    'https://reifexa.de',
    'https://admin.reifexa.de',
    'https://wp.reifencheck.de',
].filter(Boolean);

// Deduplicate while preserving order
const uniqueOrigins = [...new Set(allowedOrigins)];

app.use(cors({
    origin: function (origin, callback) {
        if (process.env.NODE_ENV !== 'production') {
            console.log('🌐 Incoming Origin:', origin);
        }

        // Allow requests with no origin (mobile apps, curl, server-to-server)
        if (!origin) return callback(null, true);
        if (uniqueOrigins.includes(origin)) {
            return callback(null, true);
        }
        console.warn(`CORS blocked origin: ${origin}`)
        return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
}));
console.log('✅ Allowed CORS Origins:', uniqueOrigins);

// --- CORS CONFIG END --- //
app.use(cookieParser());
// Searchlight accepts tyre photos (≤ 4 MB JSON) – mounted before the global 100 kB JSON parser
app.use('/api/searchlight', express.json({ limit: '4mb' }), searchlightRoutes);
app.use(express.json());
app.use(morgan('dev'));

// Routes
app.use('/', affiliateRouter);
app.use('/api/v1', analyticsRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/admin-alerts', adminAlertsRoutes);
app.use('/api/ops', opsRoutes);
app.get('/api/live-traffic', liveTraffic);
app.use('/api/traffic', trafficRoutes);
app.use('/api/fitment', fitmentRoutes);
// MCP connector for Claude / ChatGPT / other AI assistants (read-only public data)
app.use('/mcp', mcpRouter);
app.use('/api/wheels', carPhotoRoutes);
app.use('/api/wheels', wheelRoutes);
app.use('/api/admin/wheels', wheelAdminRoutes);
app.use('/api/admin/wheels', express.json(), carPhotoAdminRoutes);
app.use('/api/admin/fitment', fitmentAdminRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/admin/reviews', reviewAdminRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/vendors', vendorRoutes);
app.use('/api/faq', faqRoutes);
app.use('/api/favorites', favoriteRoutes);
app.use('/api/wishlist', wishlistRoutes)
app.use('/api/blogs', blogRoutes);
app.use('/api/newsletter', newsletterRoutes);
// Downloaded AWIN product images. They live in the frontend's public/images,
// but Next.js only serves files that existed at build time, so new images
// 404'd until the next deploy. The frontend forwards misses here
// (next.config rewrites → fallback), and this serves them straight from disk.
// All candidate folders, even ones the image job creates after start-up.
for (const root of imageRoots({ onlyExisting: false })) {
    app.use('/images/product-image', express.static(path.join(root, 'product-image'), {
        maxAge: '30d',
        index: false,
    }));
}
app.use('/images', express.static(path.join(process.cwd(), 'src', 'images')));

// Report route errors to Sentry (no-op without SENTRY_DSN), then answer with a
// plain 500 instead of Express's HTML stack trace.
if (sentryEnabled) Sentry.setupExpressErrorHandler(app);
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    console.error('[api error]', req.method, req.originalUrl, err?.message || err);
    if (res.headersSent) return;
    res.status(err?.status || err?.statusCode || 500).json({ message: 'Interner Fehler' });
});


export default app;
