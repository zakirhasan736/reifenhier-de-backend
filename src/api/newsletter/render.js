/** Newsletter HTML: tables and inline styles, because mail programs know little else. */
import { SITE, pageUrl, imageUrl } from "./links.js";

const INK = "#16171A", GREY = "#5B6270", LINE = "#E6E9F0", BLUE = "#2443C9", NAVY = "#0B1437", GREEN = "#15803D";
const FONT = "font-family:Arial,Helvetica,sans-serif;";
const IMPRINT = process.env.NEWSLETTER_IMPRINT || "Reifexa.de, Sebastian Shahvandi, 4709 Lookout Mountain Cv., Austin, Texas 78731, USA, E-Mail: info@nextcreave.com";

export const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const euro = (n) => `${Number(n).toFixed(2).replace(".", ",")} €`;
const signed = (n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1).replace(".", ",")} %`;
const dayText = (day) => day.split("-").reverse().join(".");
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
/** The issue in January looks back at December. */
export const lastMonth = (day) => MONTHS[(Number(day.slice(5, 7)) + 10) % 12];

const button = (href, text, { full = false } = {}) =>
    `<a href="${esc(href)}" style="${FONT}display:${full ? "block" : "inline-block"};background:${BLUE};color:#ffffff;text-decoration:none;font-size:15px;font-weight:bold;line-height:20px;padding:12px 20px;border-radius:10px;text-align:center;">${esc(text)}</a>`;

const heading = (title, note) => `
<tr><td class="pad" style="padding:30px 28px 4px;">
<h2 style="${FONT}margin:0;font-size:20px;line-height:26px;color:${INK};">${esc(title)}</h2>
${note ? `<p style="${FONT}margin:4px 0 0;font-size:14px;line-height:20px;color:${GREY};">${esc(note)}</p>` : ""}
</td></tr>`;

function card(c, issue, part) {
    const href = pageUrl(c.path, issue, part);
    const img = imageUrl(c.image);
    const set = c.set ? `4 Stück: <strong style="color:${INK};">${euro(c.set.total)}</strong> inkl. Versand${c.set.vendor === c.vendor ? "" : ` bei ${esc(c.set.vendor)}`}` : "";
    const others = c.others?.length ? `Auch bei: ${c.others.map((o) => `${esc(o.vendor)} ${euro(o.price)}`).join(" · ")}` : "";
    return `
<tr><td class="pad" style="padding:12px 28px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:14px;"><tr>
<td width="112" valign="top" class="pic" style="padding:16px 0 16px 14px;width:112px;">${img ? `<a href="${esc(href)}"><img src="${esc(img)}" width="100" alt="${esc(c.name)}" style="display:block;width:100px;max-width:100%;height:auto;border:0;"></a>` : ""}</td>
<td valign="top" style="padding:16px 16px 16px 14px;">
<a href="${esc(href)}" style="${FONT}font-size:16px;line-height:21px;font-weight:bold;color:${INK};text-decoration:none;">${esc(c.name)}</a>
<div style="${FONT}font-size:13px;line-height:19px;color:${GREY};">${esc([c.size, c.category].filter(Boolean).join(" · "))}</div>
<div style="${FONT}margin-top:8px;font-size:22px;line-height:27px;font-weight:bold;color:${INK};">${euro(c.price)}
${c.percent ? `<span style="font-size:13px;line-height:20px;color:${GREEN};white-space:nowrap;">&nbsp;${c.percent} % günstiger</span>` : ""}</div>
<div style="${FONT}font-size:13px;line-height:19px;color:${GREY};">${c.before ? `vor 30 Tagen ${euro(c.before)}, jetzt ` : ""}bei ${esc(c.vendor)}</div>
${set ? `<div style="${FONT}margin-top:4px;font-size:13px;line-height:19px;color:${GREY};">${set}</div>` : ""}
${others ? `<div style="${FONT}margin-top:4px;font-size:12px;line-height:18px;color:${GREY};">${others}</div>` : ""}
<div style="margin-top:12px;">${button(href, "Preise vergleichen")}</div>
</td></tr></table>
</td></tr>`;
}

const cards = (list, issue, part) => list.map((c) => card(c, issue, part)).join("");

function sizeTable(list, issue) {
    const rows = list.map((c) => `
<tr><td style="${FONT}padding:11px 0;border-top:1px solid ${LINE};font-size:15px;line-height:20px;color:${INK};"><a href="${esc(pageUrl(c.path, issue, "groessen"))}" style="color:${BLUE};text-decoration:none;font-weight:bold;">${esc(c.size)}</a><br><span style="font-size:13px;color:${GREY};">${esc(c.name)}</span></td>
<td align="right" style="${FONT}padding:11px 0;border-top:1px solid ${LINE};font-size:15px;line-height:20px;color:${INK};white-space:nowrap;"><strong>${euro(c.price)}</strong><br><span style="font-size:13px;color:${GREY};">${esc(c.vendor)}</span></td></tr>`).join("");
    return `<tr><td class="pad" style="padding:10px 28px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr>`;
}

function indexBox(list, issue) {
    const cells = list.map((c) => `
<td class="half" width="${list.length > 1 ? 49 : 100}%" valign="top" style="padding:16px 18px;background:#F1F4FE;border-radius:12px;">
<div style="${FONT}font-size:13px;line-height:18px;color:${GREY};">${esc(c.season)}</div>
<div style="${FONT}font-size:26px;line-height:32px;font-weight:bold;color:${INK};">${signed(c.percent)}</div>
<div style="${FONT}font-size:12px;line-height:17px;color:${GREY};">${dayText(c.from)} bis ${dayText(c.to)}</div></td>`).join(`<td width="2%" style="font-size:0;">&nbsp;</td>`);
    return `<tr><td class="pad" style="padding:14px 28px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table>
<p style="${FONT}margin:12px 0 0;font-size:14px;line-height:20px;"><a href="${esc(pageUrl("/reifen-preisindex", issue, "index"))}" style="color:${BLUE};">Zum ganzen Preisindex</a></p></td></tr>`;
}

const favouriteTitle = (f) => f.basis === "sales"
    ? ["Bestseller", `Über Reifexa in den letzten ${f.days} Tagen am häufigsten gekauft.`]
    : ["Beliebt bei unseren Besuchern", `In den letzten ${f.days} Tagen am häufigsten angeklickt.`];

/** Everything the reader sees, in order; the text version uses the same list. */
export function buildIssue(content, { issue, day, own = null, links }) {
    const c = content;
    const season = c.category;
    const sections = [];
    const add = (title, note, list, part, html) => list?.length && sections.push({ title, note, list, html: html || cards(list, issue, part) });

    if (own?.cards?.length) add(`Ihre Größe ${own.size}`, `Die günstigsten ${season} von drei Marken.`, own.cards, "eigene-groesse");
    if (c.kind === "weekly") {
        add("Jetzt günstiger als vor 30 Tagen", "Tiefster Preis der letzten 30 Tage, in gängigen Größen.", c.drops, "preis-gefallen");
        add(...favouriteTitle(c.favourite), c.favourite.cards, "beliebt");
        add(`${season}: der günstigste je Größe`, null, c.cheapest, "groessen", sizeTable(c.cheapest, issue));
    } else {
        if (c.index?.length) sections.push({ title: "So haben sich die Preise bewegt", note: "Vergleich über vier Wochen, immer dieselben Reifen.", index: c.index, html: indexBox(c.index, issue) });
        add(...favouriteTitle(c.favourite), c.favourite.cards, "beliebt");
        add("Jetzt günstiger als vor 30 Tagen", "Tiefster Preis der letzten 30 Tage.", c.drops, "preis-gefallen");
        add("Beliebte Felgen", "In den letzten 30 Tagen am häufigsten angeklickt.", c.wheels, "felgen");
        if (c.blogs?.length) sections.push({
            title: "Neu im Ratgeber", blogs: c.blogs,
            html: `<tr><td class="pad" style="padding:6px 28px 0;">${c.blogs.map((b) => `<p style="${FONT}margin:10px 0 0;font-size:15px;line-height:21px;"><a href="${esc(pageUrl(b.path, issue, "ratgeber"))}" style="color:${BLUE};font-weight:bold;text-decoration:none;">${esc(b.title)}</a></p>`).join("")}</td></tr>`,
        });
    }

    const low = c.drops.length ? Math.min(...c.drops.map((d) => d.price)) : 0;
    const month = lastMonth(day);
    let subject, title, intro;
    if (c.kind === "weekly") {
        subject = c.drops.length >= 3 ? `${c.drops.length} ${season} sind günstiger geworden, ab ${euro(low)}` : `${season}: das haben andere diese Woche verglichen`;
        title = c.drops.length >= 3 ? `${season}, die gerade günstiger sind` : `${season} der Woche`;
        intro = "Die Preise kommen direkt von den Shops. Auf Reifexa sehen Sie alle Angebote nebeneinander.";
    } else {
        const main = c.index?.find((i) => i.season === season);
        subject = main ? `Reifenpreise im ${month}: ${season} ${signed(main.percent)}` : `Ihr Reifen-Überblick für ${month}`;
        title = `Reifen-Überblick ${month}`;
        intro = "Was sich bei den Preisen getan hat und welche Reifen gerade gefragt sind.";
    }
    const allLink = pageUrl(`/produkte?kategorie=${encodeURIComponent(season)}`, issue, "alle");
    const stand = `Preisstand ${dayText(day)}. Preise können sich ändern, es gilt der Preis im Shop.`;
    const why = `Sie bekommen diese E-Mail, weil Sie den Newsletter von Reifexa.de bestellt und bestätigt haben.`;
    const ad = "Reifexa.de ist ein Preisvergleich. Wenn Sie über unsere Links bei einem Shop kaufen, bekommen wir vom Shop eine Provision. Ihr Preis bleibt gleich, und die Provision ändert die Reihenfolge nicht.";

    const html = shell({
        title, preheader: intro, body: `
<tr><td class="pad" style="padding:28px 28px 0;">
<h1 style="${FONT}margin:0;font-size:26px;line-height:32px;color:${INK};">${esc(title)}</h1>
<p style="${FONT}margin:10px 0 0;font-size:15px;line-height:22px;color:${GREY};">${esc(intro)}</p></td></tr>
${sections.map((s) => heading(s.title, s.note) + s.html).join("")}
<tr><td class="pad" style="padding:28px 28px 0;">${button(allLink, `Alle ${season} ansehen`, { full: true })}</td></tr>
${own?.cards?.length ? "" : `<tr><td class="pad" style="padding:20px 28px 0;"><p style="${FONT}margin:0;padding:14px 16px;background:#F1F4FE;border-radius:12px;font-size:14px;line-height:21px;color:${INK};">Andere Größe? <a href="${esc(links.manage)}" style="color:${BLUE};font-weight:bold;">Reifengröße speichern</a>, dann stehen Ihre Reifen beim nächsten Mal ganz oben.</p></td></tr>`}`,
        footer: `<p style="margin:0 0 10px;">${esc(stand)}</p><p style="margin:0 0 10px;">${esc(ad)}</p><p style="margin:0 0 10px;">${esc(why)}</p>
<p style="margin:0 0 10px;"><a href="${esc(links.manage)}" style="color:${GREY};">Häufigkeit und Größe ändern</a> &nbsp;|&nbsp; <a href="${esc(links.unsubscribe)}" style="color:${GREY};">Abmelden</a></p>`,
    });

    const line = (x) => `- ${x.name} (${x.size}): ${euro(x.price)} bei ${x.vendor}${x.before ? `, vor 30 Tagen ${euro(x.before)}` : ""}\n  ${pageUrl(x.path, issue, "text")}`;
    const text = [
        title, intro,
        ...sections.map((s) => [s.title, s.note, ...(s.index ? s.index.map((i) => `- ${i.season}: ${signed(i.percent)}`) : s.blogs ? s.blogs.map((b) => `- ${b.title}\n  ${pageUrl(b.path, issue, "text")}`) : s.list.map(line))].filter(Boolean).join("\n")),
        `Alle ${season}: ${allLink}`, stand, ad, why,
        `Einstellungen: ${links.manage}\nAbmelden: ${links.unsubscribe}`, IMPRINT,
    ].join("\n\n");
    return { subject, html, text };
}

/** Confirmation email: by law without any advertising. */
export function buildConfirmation(url) {
    const why = "Sie haben sich nicht angemeldet? Dann ignorieren Sie diese E-Mail. Ohne Bestätigung bekommen Sie keinen Newsletter.";
    return {
        subject: "Bitte bestätigen Sie Ihre Anmeldung bei Reifexa.de",
        html: shell({
            title: "Anmeldung bestätigen", preheader: "Ein Klick fehlt noch.", body: `
<tr><td class="pad" style="padding:28px 28px 0;">
<h1 style="${FONT}margin:0;font-size:24px;line-height:30px;color:${INK};">Ein Klick fehlt noch</h1>
<p style="${FONT}margin:12px 0 20px;font-size:15px;line-height:23px;color:${INK};">Für diese E-Mail-Adresse wurde der Newsletter von Reifexa.de bestellt. Bitte bestätigen Sie, dass Sie ihn bekommen möchten. Der Link gilt 30 Tage.</p>
${button(url, "Anmeldung bestätigen")}
<p style="${FONT}margin:20px 0 0;font-size:13px;line-height:20px;color:${GREY};">${why}</p></td></tr>`,
            footer: "",
        }),
        text: `Ein Klick fehlt noch\n\nFür diese E-Mail-Adresse wurde der Newsletter von Reifexa.de bestellt. Bitte bestätigen Sie die Anmeldung (Link gilt 30 Tage):\n${url}\n\n${why}\n\n${IMPRINT}`,
    };
}

/** Own text from the admin panel, with the same frame. */
export function buildCampaign({ subject, message, imageUrl: img, links }) {
    const picture = /^https:\/\//i.test(img || "") ? `<img src="${esc(img)}" alt="" style="display:block;width:100%;height:auto;border:0;border-radius:12px;margin-top:16px;">` : "";
    return {
        subject,
        html: shell({
            title: subject, preheader: "", body: `<tr><td class="pad" style="padding:28px 28px 0;"><h1 style="${FONT}margin:0;font-size:24px;line-height:30px;color:${INK};">${esc(subject)}</h1>
<p style="${FONT}margin:12px 0 0;font-size:15px;line-height:23px;color:${INK};">${esc(message).replace(/\r?\n/g, "<br>")}</p>${picture}</td></tr>`,
            footer: `<p style="margin:0 0 10px;">Sie bekommen diese E-Mail, weil Sie den Newsletter von Reifexa.de bestellt und bestätigt haben. <a href="${esc(links.manage)}" style="color:${GREY};">Einstellungen</a> &nbsp;|&nbsp; <a href="${esc(links.unsubscribe)}" style="color:${GREY};">Abmelden</a></p>`,
        }),
        text: `${subject}\n\n${message}\n\nAbmelden: ${links.unsubscribe}\n\n${IMPRINT}`,
    };
}

function shell({ title, preheader, body, footer }) {
    return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(title)}</title>
<style>@media (max-width:480px){.pad{padding-left:16px!important;padding-right:16px!important}.pic{width:84px!important;padding-left:10px!important}.wrap{padding:0!important}.box{border-radius:0!important}}</style></head>
<body style="margin:0;padding:0;background:#F3F5F9;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F5F9;"><tr><td class="wrap" align="center" style="padding:24px 12px;">
<table role="presentation" class="box" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">
<tr><td class="pad" style="background:${NAVY};padding:16px 28px;"><a href="${SITE}"><img src="${SITE}/images/reifexa_de_logo_sm.png" width="126" alt="Reifexa.de" style="display:block;width:126px;height:auto;border:0;background:#ffffff;border-radius:8px;color:${NAVY};${FONT}font-weight:bold;"></a></td></tr>
${body}
<tr><td class="pad" style="padding:28px 28px 26px;"><div style="${FONT}border-top:1px solid ${LINE};padding-top:18px;font-size:12px;line-height:18px;color:${GREY};">${footer}<p style="margin:0;">${esc(IMPRINT)}<br><a href="${SITE}/impressum-datenschutz" style="color:${GREY};">Impressum und Datenschutz</a></p></div></td></tr>
</table></td></tr></table></body></html>`;
}
