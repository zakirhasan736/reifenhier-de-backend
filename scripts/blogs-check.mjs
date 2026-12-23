#!/usr/bin/env node
/**
 * Lists sentences in the blog articles that may be out of date (prices, "aktuell", old dates).
 * Changes nothing: every fact has to be checked by a person, then the article is corrected.
 *
 *   npm run blogs:check      → table + tmp/blogs-to-check.csv (opens in Excel)
 */
import fs from "fs";
import dotenv from "dotenv";
import mongoose from "mongoose";
import Blog from "../src/models/Blog.js";
import { outdatedReasons, sentences } from "../src/api/utils/blogFacts.js";

dotenv.config();
await mongoose.connect(process.env.MONGODB_URI);
const blogs = await Blog.find({}, { title: 1, slug: 1, views: 1, updatedAt: 1, contentBlocks: 1 }).sort({ views: -1 }).lean();
await mongoose.disconnect();
const rows = [], table = [];
for (const b of blogs) {
    const hits = sentences(b.contentBlocks).map((s) => ({ s, why: outdatedReasons(s) })).filter((x) => x.why.length);
    for (const h of hits) rows.push([b.slug, h.why.join(", "), h.s]);
    if (hits.length) table.push({ Article: String(b.title || b.slug).slice(0, 60), Views: b.views || 0, "Last change": b.updatedAt ? new Date(b.updatedAt).toISOString().slice(0, 10) : "?", "To check": hits.length });
}
console.table(table);
fs.mkdirSync("tmp", { recursive: true });
const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
fs.writeFileSync("tmp/blogs-to-check.csv", "\uFEFF" + ["article;reason;sentence", ...rows.map((r) => r.map(esc).join(";"))].join("\n"));
console.log(`${rows.length} sentences in ${table.length} of ${blogs.length} articles. Most read articles first. List: tmp/blogs-to-check.csv`);
