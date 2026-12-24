/**
 * Sends newsletter emails. First one that is set up in .env:
 *   NEWSLETTER_SMTP_URL   any mail service, e.g. smtps://user:pass@smtp-relay.brevo.com:465
 *   SENDGRID_API_KEY      SendGrid
 * Sender: NEWSLETTER_FROM (or SENDGRID_FROM), e.g. "Reifexa.de <newsletter@reifexa.de>".
 * The confirmation email may also go through the Gmail account of the lead emails; the
 * newsletter itself never does (Gmail blocks accounts that send in bulk).
 * Open and click tracking stay off: they would need their own consent.
 */
import nodemailer from "nodemailer";
import sgMail from "@sendgrid/mail";
import { getTransporter as gmail } from "../utils/gmailMailer.js";

let smtp;

export function mailService({ confirmation = false } = {}) {
    const from = process.env.NEWSLETTER_FROM || process.env.SENDGRID_FROM;
    if (process.env.NEWSLETTER_SMTP_URL && from) return { name: "smtp", from };
    if (process.env.SENDGRID_API_KEY && from) return { name: "sendgrid", from };
    if (confirmation && process.env.EMAIL_USER && process.env.EMAIL_PASS) return { name: "gmail", from: `Reifexa.de <${process.env.EMAIL_USER}>` };
    return null;
}

/** @param mail { to, subject, html, text, headers } */
export async function sendMail(mail, options) {
    const service = mailService(options);
    if (!service) throw new Error("No mail service set up (NEWSLETTER_SMTP_URL or SENDGRID_API_KEY, and NEWSLETTER_FROM)");
    const message = { ...mail, from: service.from };
    if (service.name === "sendgrid") {
        sgMail.setApiKey(process.env.SENDGRID_API_KEY);
        await sgMail.send({
            ...message,
            trackingSettings: { clickTracking: { enable: false, enableText: false }, openTracking: { enable: false } },
        });
    } else if (service.name === "smtp") {
        smtp ||= nodemailer.createTransport(process.env.NEWSLETTER_SMTP_URL);
        await smtp.sendMail(message);
    } else {
        await gmail().sendMail(message);
    }
    return service.name;
}
