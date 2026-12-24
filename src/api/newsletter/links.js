import { makeToken } from "../utils/newsletterToken.js";

export const SITE = (process.env.FRONTEND_URL || "https://www.reifexa.de").replace(/\/$/, "");
const API = (process.env.PUBLIC_API_URL || "https://api.reifexa.de").replace(/\/$/, "");

/** Links go to our own pages (never straight to a shop) and are counted by campaign. */
export function pageUrl(path, issue, part) {
    const url = new URL(path, SITE);
    if (issue) {
        url.searchParams.set("utm_source", "newsletter");
        url.searchParams.set("utm_medium", "email");
        url.searchParams.set("utm_campaign", issue);
        if (part) url.searchParams.set("utm_content", part);
    }
    return url.href;
}

/** JPEG copy for mail programs that cannot show WebP: the site's image service converts it. */
export function imageUrl(path) {
    const p = Array.isArray(path) ? path[0] : path;
    if (!p) return null;
    const src = p.startsWith(SITE) ? p.slice(SITE.length) : p;
    return `${SITE}/_next/image?url=${encodeURIComponent(src)}&w=256&q=75`;
}

export const confirmUrl = (id) => `${SITE}/newsletter?confirm=${makeToken(id, "confirm")}`;

export function readerLinks(id) {
    const token = makeToken(id, "manage");
    return {
        manage: `${SITE}/newsletter?token=${token}`,
        unsubscribe: `${SITE}/unsubscribe?token=${token}`,
        oneClick: `${API}/api/newsletter/one-click?token=${token}`,
    };
}

/** The "Unsubscribe" button that Gmail, Yahoo and Apple Mail show next to the sender. */
export const unsubscribeHeaders = (links) => ({
    "List-Unsubscribe": `<${links.oneClick}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});
