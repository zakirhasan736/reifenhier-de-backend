import mongoose from 'mongoose'

/**
 * Auto-API sales funnel (no personal data): someone looked at the prices,
 * picked a plan, opened the checkout, started filling it, sent it.
 * `sid` is a random id per browser session, so steps can be counted per
 * visitor. Kept one year.
 */
export const AUTO_API_EVENTS = ['pricing_view', 'plan_select', 'checkout_view', 'form_start', 'submit']

const autoApiEventSchema = new mongoose.Schema(
  {
    type: { type: String, enum: AUTO_API_EVENTS, required: true },
    plan: { type: String, default: '' },
    billing: { type: String, default: '' },
    sid: { type: String, default: '' },
    path: { type: String, default: '' },
    referrer: { type: String, default: '' },
    utmSource: { type: String, default: '' },
    utmCampaign: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
)
autoApiEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 864e2 })
autoApiEventSchema.index({ type: 1, createdAt: -1 })
autoApiEventSchema.index({ sid: 1, type: 1, createdAt: -1 })

export default mongoose.models.AutoApiEvent || mongoose.model('AutoApiEvent', autoApiEventSchema, 'auto_api_events')
