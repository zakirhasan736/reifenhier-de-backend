import express from 'express';
import rateLimit from 'express-rate-limit';
import Admin from '../../models/Admin.js';
import { requireAdmin } from '../../middleware/adminAuth.js';
import { resolveClientIp } from '../utils/affiliate.js';
import { registerAdmin, loginAdmin } from './auth.controller.js';

const router = express.Router();

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    // The API sits behind a proxy: count per visitor and account, not per proxy.
    keyGenerator: (req) => `${resolveClientIp(req)}|${String(req.body?.email || '').toLowerCase()}`,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many attempts. Please try again later.' },
});

/** Only a signed-in admin can add another one. The very first account is free. */
export async function requireAdminUnlessFirst(req, res, next) {
    try {
        if (!(await Admin.exists({}))) return next();
    } catch {
        return res.status(503).json({ error: 'unavailable' });
    }
    return requireAdmin(req, res, next);
}

router.post('/admin/register', requireAdminUnlessFirst, registerAdmin);
router.post('/admin/login', loginLimiter, loginAdmin);

export default router;
