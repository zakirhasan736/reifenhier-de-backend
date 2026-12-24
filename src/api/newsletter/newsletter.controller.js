import NewsletterSubscriber from "../../models/NewsletterSubscriber.js";
import ExcelJS from "exceljs";

import { readToken, readOldToken } from "../utils/newsletterToken.js";
import { resolveClientIp } from "../utils/affiliate.js";
import { sendNewsletterLead } from "../utils/gmailMailer.js";
import { upsertNewsletterLead } from "../utils/googleSheetLeads.js";
import { cleanSize, SIZES } from "./content.js";
import { buildCampaign } from "./render.js";
import { readerLinks, unsubscribeHeaders } from "./links.js";
import { mailService, sendMail } from "./mailer.js";
import { sendConfirmation } from "./issue.js";

function toCsv(rows, fields) {
    const escape = (value) => {
        if (value == null) return "";
        let s = value instanceof Date ? value.toISOString() : String(value);
        if (/^[=+\-@\t]/.test(s)) s = `'${s}`; // Excel must not read a cell as a formula
        if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
        return s;
    };
    const header = fields.join(",");
    const body = rows.map((row) => fields.map((field) => escape(row[field])).join(",")).join("\n");
    return `${header}\n${body}`;
}

/** Stored with every sign-up. Keep it the same as the text under the form (Footer.tsx). */
export const CONSENT_TEXT =
    "Mit „Abonnieren“ bestellen Sie unsere E-Mails mit Reifen- und Felgenangeboten (wöchentlich und monatlich). Abmelden geht jederzeit über den Link in jeder E-Mail.";
const PENDING_DAYS = 30;

/** Tell the owner and the Google Sheet. A problem there must never lose the reader. */
async function shareLead(reader, status) {
    try {
        await sendNewsletterLead({ email: reader.email, source: reader.source, ip: reader.ip, status });
    } catch (err) {
        console.error("[Newsletter LEAD MAIL]", err.message);
    }
    await shareSheet(reader);
}
async function shareSheet(reader) {
    try {
        await upsertNewsletterLead({
            email: reader.email, status: reader.status, source: reader.source, ip: reader.ip,
            subscribedAt: reader.subscribedAt, updatedAt: new Date(),
        });
    } catch (err) {
        console.error("[Newsletter SHEET]", err.message);
    }
}

/**
 * @desc Sign up: saves the address and sends the confirmation email (double opt-in).
 *       The answer is the same for known and new addresses, so nobody can find out who is a reader.
 * @route POST /api/newsletter/subscribe
 */
export const subscribeNewsletter = async (req, res) => {
    try {
        const email = String(req.body.email || "").trim().toLowerCase();
        const source = String(req.body.source || "footer_form").slice(0, 60);
        const ip = resolveClientIp(req);
        const now = new Date();

        let reader = await NewsletterSubscriber.findOne({ email });
        if (!(reader?.status === "subscribed" && reader.confirmedAt)) {
            const back = reader?.status === "unsubscribed";
            reader ||= new NewsletterSubscriber({ email, subscribedAt: now });
            if (back) { reader.reSubscribedAt = now; reader.confirmedAt = undefined; }
            Object.assign(reader, { status: "pending", source, ip, consentText: CONSENT_TEXT });
            await reader.save();

            let mail = "failed";
            try {
                mail = await sendConfirmation(reader);
            } catch (err) {
                console.error("[Newsletter CONFIRM]", err.response?.body || err.message);
            }
            if (mail === "sent") {
                await NewsletterSubscriber.updateOne({ _id: reader._id }, { $set: { expiresAt: new Date(now.getTime() + PENDING_DAYS * 86400000) } });
            } else if (mail !== "recent") {
                // no confirmation email possible: keep the address and tell the owner
                await NewsletterSubscriber.updateOne({ _id: reader._id }, { $unset: { expiresAt: 1 } });
                await shareLead(reader, back ? "resubscribed" : "new");
                return res.status(202).json({ success: true, confirm: false, message: "Danke! Die Bestätigungs-E-Mail kommt in Kürze." });
            }
        }
        res.status(202).json({ success: true, confirm: true, message: "Fast fertig: Bitte bestätigen Sie den Link in der E-Mail, die wir Ihnen geschickt haben." });
    } catch (err) {
        console.error("[Newsletter ERROR]", err.message);
        res.status(500).json({ success: false, message: "Das hat nicht geklappt. Bitte versuchen Sie es später noch einmal." });
    }
};

const settings = (reader) => ({ weekly: reader.weekly !== false, monthly: reader.monthly !== false, size: reader.size || "" });
const badLink = (res) => res.status(400).json({ success: false, message: "Der Link ist ungültig oder abgelaufen." });

/** @route POST /api/newsletter/confirm { token } */
export const confirmNewsletter = async (req, res) => {
    try {
        const id = readToken(req.body.token, "confirm");
        const reader = id && (await NewsletterSubscriber.findById(id));
        // an old confirmation link must not bring back somebody who unsubscribed
        if (!reader || reader.status === "unsubscribed") return badLink(res);
        if (!reader.confirmedAt) {
            Object.assign(reader, { status: "subscribed", confirmedAt: new Date(), confirmIp: resolveClientIp(req), expiresAt: undefined });
            await reader.save();
            shareLead(reader, reader.reSubscribedAt ? "resubscribed" : "new");
        }
        res.json({ success: true, token: new URL(readerLinks(id).manage).searchParams.get("token"), settings: settings(reader), sizes: SIZES });
    } catch (err) {
        console.error("[Newsletter CONFIRM]", err.message);
        res.status(500).json({ success: false, message: "Serverfehler. Bitte versuchen Sie es später noch einmal." });
    }
};

/** @route POST /api/newsletter/settings { token, weekly?, monthly?, size? }: without values it only reads */
export const newsletterSettings = async (req, res) => {
    try {
        const { token, weekly, monthly, size } = req.body;
        const id = readToken(token, "manage");
        const reader = id && (await NewsletterSubscriber.findById(id));
        if (!reader || reader.status !== "subscribed" || !reader.confirmedAt) return badLink(res);
        if (typeof weekly === "boolean") reader.weekly = weekly;
        if (typeof monthly === "boolean") reader.monthly = monthly;
        if (size !== undefined) reader.size = cleanSize(size) || undefined;
        if (reader.isModified()) await reader.save();
        res.json({ success: true, settings: settings(reader), sizes: SIZES });
    } catch (err) {
        console.error("[Newsletter SETTINGS]", err.message);
        res.status(500).json({ success: false, message: "Serverfehler. Bitte versuchen Sie es später noch einmal." });
    }
};

/**
 * @desc Unsubscribe. The page sends the token in the body, mail programs (one-click) in the address.
 * @route POST /api/newsletter/unsubscribe and POST /api/newsletter/one-click?token=
 */
export const unsubscribeNewsletter = async (req, res) => {
    try {
        const token = req.body?.token || req.query.token;
        const id = readToken(token, "manage");
        const email = id ? null : readOldToken(token);
        if (!id && !email) return badLink(res);

        const reader = await NewsletterSubscriber.findOneAndUpdate(
            id ? { _id: id } : { email },
            { $set: { status: "unsubscribed", unsubscribedAt: new Date() }, $unset: { expiresAt: 1 } },
            { new: true }
        );
        if (!reader) return badLink(res);
        shareSheet(reader);
        res.json({ success: true, message: "Sie sind abgemeldet und bekommen keine E-Mails mehr von uns." });
    } catch (err) {
        console.error("[Newsletter Unsubscribe ERROR]", err.message);
        res.status(500).json({ success: false, message: "Serverfehler beim Abmelden." });
    }
};

/**
 * @desc Get all subscribers (Admin)
 * @route GET /api/newsletter/subscribers
 */
export const getSubscribers = async (req, res) => {
    try {
        const { status, page = 1, limit = 50 } = req.query;
        const filter = {};
        if (status) filter.status = status;

        const subscribers = await NewsletterSubscriber.find(filter)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(Number(limit));

        const total = await NewsletterSubscriber.countDocuments(filter);

        res.json({
            success: true,
            total,
            page: Number(page),
            pages: Math.ceil(total / limit),
            data: subscribers,
        });
    } catch (err) {
        console.error("[Get Subscribers ERROR]", err.message);
        res.status(500).json({
            success: false,
            message: "Fehler beim Abrufen der Abonnentenliste.",
        });
    }
};

/**
 * @desc Export subscribers to CSV or Excel
 * @route GET /api/newsletter/export?format=csv|excel
 */
export const exportSubscribers = async (req, res) => {
    try {
        const { format = "csv" } = req.query;
        const subscribers = await NewsletterSubscriber.find().lean();

        if (subscribers.length === 0)
            return res
                .status(404)
                .json({ success: false, message: "Keine Abonnenten gefunden." });

        if (format === "excel") {
            const workbook = new ExcelJS.Workbook();
            const sheet = workbook.addWorksheet("Subscribers");

            sheet.columns = [
                { header: "Email", key: "email" },
                { header: "Status", key: "status" },
                { header: "Source", key: "source" },
                { header: "IP", key: "ip" },
                { header: "Subscribed At", key: "subscribedAt" },
                { header: "Unsubscribed At", key: "unsubscribedAt" },
                { header: "Confirmed At", key: "confirmedAt" },
            ];

            sheet.addRows(subscribers);
            res.setHeader(
                "Content-Type",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            );
            res.setHeader(
                "Content-Disposition",
                'attachment; filename="newsletter_subscribers.xlsx"'
            );
            await workbook.xlsx.write(res);
            res.end();
        } else {
            const fields = [
                "email",
                "status",
                "source",
                "ip",
                "subscribedAt",
                "unsubscribedAt",
                "confirmedAt",
            ];
            const csv = toCsv(subscribers, fields);
            res.header("Content-Type", "text/csv");
            res.attachment("newsletter_subscribers.csv");
            res.send(csv);
        }
    } catch (err) {
        console.error("[Export Subscribers ERROR]", err.message);
        res.status(500).json({
            success: false,
            message: "Fehler beim Exportieren der Abonnentenliste.",
        });
    }
};

/**
 * @desc Send an own text to all confirmed readers (Admin)
 * @route POST /api/newsletter/send-campaign
 */
export const sendCampaign = async (req, res) => {
    try {
        const subject = String(req.body.subject || "").replace(/[\r\n]+/g, " ").trim();
        const message = String(req.body.message || "").trim();
        if (!subject || !message) return res.status(400).json({ success: false, message: "Betreff und Nachricht sind erforderlich." });
        if (!mailService()) return res.status(503).json({ success: false, message: "Kein E-Mail-Dienst eingerichtet (NEWSLETTER_SMTP_URL oder SENDGRID_API_KEY)." });

        const readers = await NewsletterSubscriber.find({ status: "subscribed", confirmedAt: { $type: "date" } }).select("email").lean();
        if (!readers.length) return res.status(404).json({ success: false, message: "Noch keine bestätigten Abonnenten." });

        let sent = 0;
        for (const reader of readers) {
            const links = readerLinks(String(reader._id));
            try {
                await sendMail({ to: reader.email, ...buildCampaign({ subject, message, imageUrl: req.body.imageUrl, links }), headers: unsubscribeHeaders(links) });
                sent++;
            } catch (err) {
                console.error("[Send Campaign]", err.response?.body || err.message);
            }
        }
        res.status(sent ? 200 : 502).json({ success: sent > 0, message: `An ${sent} von ${readers.length} bestätigten Abonnenten gesendet.` });
    } catch (err) {
        console.error("[Send Campaign ERROR]", err.message);
        res.status(500).json({ success: false, message: "Fehler beim Senden der Kampagne." });
    }
};
