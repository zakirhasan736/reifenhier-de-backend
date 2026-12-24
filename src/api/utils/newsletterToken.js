/**
 * Links in newsletter emails. A token holds the subscriber id and what it may do, signed.
 * It never contains the email address, so an address cannot end up in logs or analytics.
 * "confirm" tokens expire; "manage" tokens (settings, unsubscribe) must work in old emails too.
 */
import crypto from "crypto";

const derive = () => process.env.JWT_SECRET && crypto.createHmac("sha256", process.env.JWT_SECRET).update("newsletter").digest("hex");
// The last one only lives until the next restart: links then stop working, but nobody can forge one.
const RANDOM = crypto.randomBytes(32).toString("hex");
const secret = () => process.env.NEWSLETTER_SECRET || derive() || RANDOM;

const CONFIRM_DAYS = 30;
const PURPOSES = { confirm: "c", manage: "m" };

const sign = (body) => crypto.createHmac("sha256", secret()).update(body).digest("base64url");
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export function makeToken(id, purpose, now = Date.now()) {
    if (!PURPOSES[purpose]) throw new Error(`unknown token purpose ${purpose}`);
    const body = `${id}.${PURPOSES[purpose]}.${Math.floor(now / 1000).toString(36)}`;
    return `${body}.${sign(body)}`;
}

/** → subscriber id, or null when the link is wrong, for something else, or too old */
export function readToken(token, purpose, now = Date.now()) {
    const [id, kind, at, sig, ...more] = String(token || "").split(".");
    if (!sig || more.length || kind !== PURPOSES[purpose] || !/^[0-9a-f]{24}$/.test(id)) return null;
    if (!same(sig, sign(`${id}.${kind}.${at}`))) return null;
    if (purpose === "confirm" && now / 1000 - parseInt(at, 36) > CONFIRM_DAYS * 86400) return null;
    return id;
}

/** Links in emails sent before December 2026: base64(email:timestamp:signature), valid for 7 days. */
export function readOldToken(token, now = Date.now()) {
    try {
        if (!process.env.NEWSLETTER_SECRET) return null;
        const [email, at, sig] = Buffer.from(String(token), "base64url").toString("utf8").split(":");
        if (!email || !at || !sig) return null;
        const good = crypto.createHmac("sha256", process.env.NEWSLETTER_SECRET).update(`${email}:${at}`).digest("hex");
        return same(sig, good) && now - Number(at) < 7 * 86400000 ? email : null;
    } catch {
        return null;
    }
}
