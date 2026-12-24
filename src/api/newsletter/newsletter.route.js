import express from "express";
import rateLimit from "express-rate-limit";
import { resolveClientIp } from '../utils/affiliate.js';
import { requireAdmin } from '../../middleware/adminAuth.js';
import {
    subscribeNewsletter,
    unsubscribeNewsletter,
    confirmNewsletter,
    newsletterSettings,
    getSubscribers,
    exportSubscribers,
    sendCampaign,
} from "./newsletter.controller.js";

const router = express.Router();

/**
 * 🧱 Rate limiter — protects from spam or bots
 * - Allows 5 requests per IP per minute
 * - Returns 429 error if exceeded
 */
const newsletterLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 5,
    // behind the proxy every visitor has the same address: count per visitor
    keyGenerator: (req) => resolveClientIp(req),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Zu viele Anfragen. Bitte versuchen Sie es in einer Minute erneut.",
    },
});

const linkLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    keyGenerator: (req) => resolveClientIp(req),
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Zu viele Anfragen. Bitte versuchen Sie es in einer Minute erneut." },
});

/**
 * ✉️ Input validator middleware
 */
const validateEmail = (req, res, next) => {
    const { email } = req.body;
    const valid = typeof email === "string" && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

    if (!valid) {
        return res
            .status(400)
            .json({ success: false, message: "Ungültige E-Mail-Adresse." });
    }
    next();
};

// -----------------------------------------------------------
// ✅ ROUTES
// -----------------------------------------------------------

// Subscribe to newsletter
router.post("/subscribe", newsletterLimiter, validateEmail, subscribeNewsletter);

// ✅ Secure Unsubscribe — no email validation required
router.post("/unsubscribe", linkLimiter, unsubscribeNewsletter);
// Mail programs (Gmail, Yahoo) call this one from their own servers: no limit per address
router.post("/one-click", unsubscribeNewsletter);
router.post("/confirm", linkLimiter, confirmNewsletter);
router.post("/settings", linkLimiter, newsletterSettings);

// Admin only: personal data and sending mail
router.get("/subscribers", requireAdmin, getSubscribers);
router.get("/export", requireAdmin, exportSubscribers);
router.post("/send-campaign", requireAdmin, sendCampaign);
export default router;
