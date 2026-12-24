import mongoose from "mongoose";

/** One line per sent newsletter: "weekly-2026-12-31" → how many got it. */
const schema = new mongoose.Schema(
    {
        _id: String,
        kind: String,
        subject: String,
        sent: { type: Number, default: 0 },
        failed: { type: Number, default: 0 },
        first_at: Date,
        last_at: Date,
    },
    { versionKey: false }
);

export default mongoose.models.NewsletterIssue || mongoose.model("NewsletterIssue", schema, "newsletter_issues");
