/**
 * Sends the weekly (Thursday) and monthly (first Tuesday) newsletter.
 * Nothing goes out by itself until NEWSLETTER_AUTO=true is set in .env.
 *
 *  - only confirmed readers who want that email
 *  - the issue is written to the reader's record BEFORE sending: a restart or a second
 *    run never sends one twice. After a failed send the record is put back.
 *  - too little content → no email that week
 *  - at most NEWSLETTER_DAILY_MAX a day (default 250); the rest follows on the next two days
 */
import cron from "node-cron";
import NewsletterSubscriber from "../../models/NewsletterSubscriber.js";
import NewsletterIssue from "../../models/NewsletterIssue.js";
import { berlinDay } from "../utils/priceHistory.js";
import { currentSeason } from "../utils/priceDrops.js";
import { weeklyContent, monthlyContent, sizeCards } from "./content.js";
import { buildIssue, buildConfirmation } from "./render.js";
import { confirmUrl, readerLinks, unsubscribeHeaders } from "./links.js";
import { mailService, sendMail } from "./mailer.js";

const FIELD = { weekly: "lastWeekly", monthly: "lastMonthly" };
const OPEN_DAYS = 3; // the sending day and two more
const STOP_AFTER = 5; // failures in a row: the mail service has a problem
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shift = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** Which newsletters are due on this day → [{ kind, key }] */
export function dueIssues(today = berlinDay()) {
    const due = [];
    for (let i = 0; i < OPEN_DAYS; i++) {
        const day = shift(today, -i);
        if (weekday(day) === 4) due.push({ kind: "weekly", key: `weekly-${day}` });
        if (weekday(day) === 2 && Number(day.slice(8)) <= 7) due.push({ kind: "monthly", key: `monthly-${day}` });
    }
    return due;
}

export const dailyMax = () => { const n = Number(process.env.NEWSLETTER_DAILY_MAX); return Number.isInteger(n) && n > 0 ? n : 250; };

/** Everyone who may get this issue and has not got it yet. */
export const readersOf = (kind, key) => ({
    status: "subscribed",
    confirmedAt: { $type: "date" },
    [kind]: { $ne: false },
    ...(key ? { [FIELD[kind]]: { $ne: key } } : {}),
});

export const contentOf = (kind) => (kind === "monthly" ? monthlyContent() : weeklyContent());

export function mailFor(content, { key, reader, own }) {
    const links = readerLinks(String(reader._id));
    const mail = buildIssue(content, { issue: key, day: berlinDay(), own, links });
    return { to: reader.email, ...mail, headers: unsubscribeHeaders(links) };
}

export async function sendIssue({ kind, key, max = dailyMax(), pause = 120, content, send = sendMail }) {
    const readers = await NewsletterSubscriber.find(readersOf(kind, key)).sort({ _id: 1 }).limit(max).select(`email size ${FIELD[kind]}`).lean();
    const result = { key, sent: 0, failed: 0, skipped: null };
    if (!readers.length) return { ...result, skipped: "nobody left" };
    const data = content || (await contentOf(kind));
    if (!data.enough) return { ...result, skipped: "not enough content" };

    const sizes = new Map();
    const field = FIELD[kind];
    let inRow = 0;
    for (const reader of readers) {
        const claimed = await NewsletterSubscriber.updateOne({ _id: reader._id, ...readersOf(kind, key) }, { $set: { [field]: key } });
        if (!claimed.modifiedCount) continue; // unsubscribed meanwhile, or another run was faster
        try {
            if (reader.size && !sizes.has(reader.size)) sizes.set(reader.size, { size: reader.size, cards: await sizeCards(reader.size, currentSeason()) });
            const mail = mailFor(data, { key, reader, own: sizes.get(reader.size) });
            result.subject ||= mail.subject;
            await send(mail);
            result.sent++;
            inRow = 0;
        } catch (err) {
            await NewsletterSubscriber.updateOne({ _id: reader._id }, reader[field] ? { $set: { [field]: reader[field] } } : { $unset: { [field]: 1 } });
            result.failed++;
            console.error(`[NEWSLETTER] ${key}: one email failed:`, err.response?.body?.errors?.[0]?.message || err.message);
            if (++inRow >= STOP_AFTER) { result.skipped = "stopped: the mail service refuses the emails"; break; }
        }
        if (pause) await wait(pause);
    }
    const now = new Date();
    await NewsletterIssue.updateOne(
        { _id: key },
        { $set: { kind, last_at: now, ...(result.subject ? { subject: result.subject } : {}) }, $inc: { sent: result.sent, failed: result.failed }, $setOnInsert: { first_at: now } },
        { upsert: true }
    );
    return result;
}

let running = false;
export async function runDueIssues(today = berlinDay()) {
    if (running) return [];
    if (!mailService()) { console.warn("[NEWSLETTER] no mail service set up, nothing sent"); return []; }
    running = true;
    try {
        const results = [];
        let left = dailyMax();
        for (const { kind, key } of dueIssues(today)) {
            if (left <= 0) break;
            const r = await sendIssue({ kind, key, max: left });
            left -= r.sent;
            results.push(r);
            console.log(`[NEWSLETTER] ${key}: ${r.sent} sent, ${r.failed} failed${r.skipped ? ` (${r.skipped})` : ""}`);
        }
        return results;
    } finally {
        running = false;
    }
}

/** The "please confirm" email. Not more than one in ten minutes per address. */
export async function sendConfirmation(reader, { send = sendMail, now = new Date() } = {}) {
    if (reader.confirmSentAt && now - new Date(reader.confirmSentAt) < 10 * 60000) return "recent";
    if (!mailService({ confirmation: true }) && send === sendMail) return "not_configured";
    const mail = buildConfirmation(confirmUrl(String(reader._id)));
    await send({ to: reader.email, ...mail }, { confirmation: true });
    await NewsletterSubscriber.updateOne({ _id: reader._id }, { $set: { confirmSentAt: now } });
    return "sent";
}

export function startNewsletterCron() {
    if (process.env.NEWSLETTER_AUTO !== "true") {
        console.log("[NEWSLETTER] automatic sending is off (NEWSLETTER_AUTO=true turns it on)");
        return;
    }
    cron.schedule("30 8 * * *", () => runDueIssues().catch((err) => console.error("[NEWSLETTER] run failed:", err)), { timezone: "Europe/Berlin" });
    console.log("[NEWSLETTER] weekly on Thursday, monthly on the first Tuesday, 08:30");
}
