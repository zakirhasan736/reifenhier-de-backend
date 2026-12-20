// IndexNow: tells Bing (and through it Yahoo, DuckDuckGo, Ecosia, Copilot and
// ChatGPT search), Yandex, Seznam and Naver right away which URLs changed,
// instead of waiting for a crawl. Google does not use IndexNow (it reads the
// sitemaps). Runs after every AWIN import; safe to run by hand:
//   node src/api/utils/indexNowSubmit.js            (changed since last run)
//   node src/api/utils/indexNowSubmit.js --all      (every sitemap URL, max 10k)
//
// The key is public by design: https://www.reifexa.de/<key>.txt must contain it.
import dotenv from "dotenv";
import mongoose from "mongoose";
import Product from "../../models/product.js";

dotenv.config();

export const INDEXNOW_KEY = process.env.INDEXNOW_KEY || "b687c0013d6d5156aeb75f87a3711710";
const SITE = (process.env.INDEXNOW_SITE || "https://www.reifexa.de").replace(/\/$/, "");
const ENDPOINT = process.env.INDEXNOW_ENDPOINT || "https://api.indexnow.org/indexnow";
const MAX = 10000; // IndexNow limit per request

export const CORE_PATHS = ["/", "/produkte", "/reifenpreisvergleich", "/sommerreifen", "/winterreifen", "/ganzjahresreifen", "/reifen", "/marken", "/artikel", "/videos", "/felgen", "/felgenrechner", "/reifengroessen-rechner"];

export function buildPayload(urls) {
  const host = new URL(SITE).host;
  return { host, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList: [...new Set(urls)].filter((u) => u.startsWith(SITE)).slice(0, MAX) };
}

export async function submit(urls, { fetchImpl = fetch, log = console.log } = {}) {
  const payload = buildPayload(urls);
  if (!payload.urlList.length) return { sent: 0 };
  const res = await fetchImpl(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(payload) });
  // 200/202 = accepted; 403 = key file not found yet; 422 = URLs not on this host; 429 = too many
  log(`[INDEXNOW] ${payload.urlList.length} URLs → HTTP ${res.status}`);
  return { sent: payload.urlList.length, status: res.status };
}

async function main() {
  const all = process.argv.includes("--all");
  await mongoose.connect(process.env.MONGODB_URI);
  const state = mongoose.connection.db.collection("seo_state");
  const prev = await state.findOne({ _id: "indexnow" });
  const since = all || !prev?.lastRun ? new Date(0) : new Date(prev.lastRun);
  const startedAt = new Date();
  const products = await Product.find(
    { slug: { $nin: [null, ""] }, cheapest_offer: { $gt: 0 }, updatedAt: { $gt: since }, "offers.1": { $exists: true } },
    { slug: 1 }
  ).sort({ updatedAt: -1 }).limit(MAX).lean();
  const urls = [...CORE_PATHS.map((p) => SITE + p), ...products.map((p) => `${SITE}/produkte/${encodeURIComponent(p.slug)}`)];
  try {
    const r = await submit(urls);
    if (r.status && r.status < 300) await state.updateOne({ _id: "indexnow" }, { $set: { lastRun: startedAt, lastCount: r.sent, lastStatus: r.status } }, { upsert: true });
    else await state.updateOne({ _id: "indexnow" }, { $set: { lastStatus: r.status, lastErrorAt: new Date() } }, { upsert: true });
  } catch (err) {
    console.error("[INDEXNOW]", err?.message || err);
  }
  await mongoose.disconnect();
}

if (process.argv[1] && process.argv[1].endsWith("indexNowSubmit.js")) {
  main().catch(async (e) => { console.error("[INDEXNOW]", e?.message || e); await mongoose.disconnect().catch(() => {}); process.exit(1); });
}
