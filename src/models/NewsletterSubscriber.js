import mongoose from "mongoose";

const newsletterSubscriberSchema = new mongoose.Schema(
    {
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },
        // pending = signed up, link in the confirmation email not clicked yet.
        // Marketing emails only go to "subscribed" WITH confirmedAt.
        status: {
            type: String,
            enum: ["pending", "subscribed", "unsubscribed"],
            default: "pending",
        },
        subscribedAt: { type: Date, default: Date.now },
        unsubscribedAt: { type: Date },
        reSubscribedAt: { type: Date },
        source: { type: String }, // e.g. footer_form, popup, etc.
        ip: { type: String },

        // proof of consent (double opt-in)
        consentText: String,
        confirmSentAt: Date,
        confirmedAt: Date,
        confirmIp: String,
        // a sign-up nobody confirms is deleted by the database
        expiresAt: { type: Date, expires: 0 },

        // what the reader wants
        weekly: { type: Boolean, default: true },
        monthly: { type: Boolean, default: true },
        size: String, // "205/55 R16": own size first in the email

        // last issue sent, e.g. "weekly-2026-12-31": nobody gets one twice
        lastWeekly: String,
        lastMonthly: String,
    },
    { timestamps: true }
);

export default mongoose.model(
    "NewsletterSubscriber",
    newsletterSubscriberSchema
);
