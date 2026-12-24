// Newsletter by hand.
//   npm run newsletter                                  how many readers, last issues, is everything set up?
//   npm run newsletter -- --test weekly you@mail.de     send this week's email to yourself only
//   npm run newsletter -- --test monthly you@mail.de
//   npm run newsletter -- --ask-old                     how many old readers never confirmed
//   npm run newsletter -- --ask-old --go                ask each of them ONCE to confirm (no advertising)
//   npm run newsletter -- --send weekly --go            send the current issue to all confirmed readers now
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../.env"), quiet: true });
if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI is missing");
    process.exit(1);
}
// after dotenv: these modules read .env when they load
const { default: mongoose } = await import("mongoose");
const { default: Reader } = await import("../src/models/NewsletterSubscriber.js");
const { default: Issue } = await import("../src/models/NewsletterIssue.js");
const { mailService, sendMail } = await import("../src/api/newsletter/mailer.js");
const n = await import("../src/api/newsletter/issue.js");
const { berlinDay } = await import("../src/api/utils/priceHistory.js");

const args = process.argv.slice(2);
const go = args.includes("--go");
const after = (flag, i = 1) => args[args.indexOf(flag) + i];
const kindOf = (v) => { if (!["weekly", "monthly"].includes(v)) throw new Error("weekly or monthly?"); return v; };
const old = { status: { $in: ["subscribed", "pending"] }, confirmedAt: { $exists: false }, confirmSentAt: { $exists: false } };

await mongoose.connect(process.env.MONGODB_URI);
try {
    if (args.includes("--test")) {
        const kind = kindOf(after("--test"));
        const to = after("--test", 2);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to || "")) throw new Error("Your address? --test weekly you@mail.de");
        const content = await n.contentOf(kind);
        console.log(`fallen prices: ${content.drops.length}, popular: ${content.favourite.cards.length} (${content.favourite.basis})${content.enough ? "" : "  → too little, a real issue would be skipped"}`);
        // links of a test email belong to nobody
        const mail = n.mailFor(content, { key: `${kind}-test`, reader: { _id: "0".repeat(24), email: to } });
        const service = await sendMail({ ...mail, subject: `[Test] ${mail.subject}` });
        console.log(`Sent to ${to} with ${service}: ${mail.subject}`);
    } else if (args.includes("--ask-old")) {
        const list = await Reader.find(old).lean();
        console.log(`${list.length} reader(s) without a confirmation`);
        if (!go) console.log("Nothing sent. Add --go to ask them once.");
        else {
            let sent = 0;
            for (const r of list) {
                try {
                    const state = await n.sendConfirmation(r);
                    if (state === "not_configured") throw new Error("No mail service set up");
                    if (state === "sent") sent++;
                } catch (err) {
                    console.error("failed:", err.response?.body?.errors?.[0]?.message || err.message);
                    if (!sent) break;
                }
                await new Promise((r2) => setTimeout(r2, 300));
            }
            console.log(`${sent} confirmation email(s) sent`);
        }
    } else if (args.includes("--send")) {
        const kind = kindOf(after("--send"));
        const key = n.dueIssues().find((d) => d.kind === kind)?.key || `${kind}-${berlinDay()}`;
        const count = await Reader.countDocuments(n.readersOf(kind, key));
        console.log(`${key}: ${count} reader(s) have not got it, at most ${n.dailyMax()} a day`);
        if (!go) console.log("Nothing sent. Add --go to send.");
        else if (!mailService()) throw new Error("No mail service set up");
        else console.log(await n.sendIssue({ kind, key }));
    } else {
        const confirmed = { status: "subscribed", confirmedAt: { $exists: true } };
        console.log(`Confirmed readers:      ${await Reader.countDocuments(confirmed)}`);
        console.log(`Never asked to confirm: ${await Reader.countDocuments(old)}`);
        console.log(`Waiting for their click: ${await Reader.countDocuments({ status: { $in: ["subscribed", "pending"] }, confirmedAt: { $exists: false }, confirmSentAt: { $exists: true } })}`);
        console.log(`Unsubscribed:           ${await Reader.countDocuments({ status: "unsubscribed" })}`);
        console.log(`Mail service:           ${mailService()?.name || "NOT set up"} (confirmation: ${mailService({ confirmation: true })?.name || "NOT set up"})`);
        console.log(`Automatic sending:      ${process.env.NEWSLETTER_AUTO === "true" ? "on" : "off"}`);
        for (const i of await Issue.find().sort({ last_at: -1 }).limit(8).lean()) console.log(`  ${i._id}: ${i.sent} sent, ${i.failed} failed  "${i.subject || ""}"`);
    }
} catch (err) {
    console.error(err.response?.body?.errors?.[0]?.message || err.message);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
