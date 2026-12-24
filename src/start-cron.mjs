// Sentry first (no-op without SENTRY_DSN) so cron job crashes are reported too
import "./instrument.js";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { connectDB } from "./config/db.js";
import "./api/utils/cron-job.js";
import { startPriceAlertCron } from "./api/utils/priceAlertCron.js";
import { startPushCampaignCron } from "./api/utils/pushCampaignCron.js";
import { startReviewScraperCron } from "./api/utils/reviewScraperCron.js";
import { startWheelImportCron } from "./api/wheels/import.js";
import { startNewsletterCron } from "./api/newsletter/issue.js";
import "./api/utils/cron-job-two.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function bootstrap() {
    try {
        console.log("[CRON] Starting standalone cron job...");
        await connectDB();
        console.log("[CRON] Connected to DB successfully.");
        startPriceAlertCron();
        startPushCampaignCron();
        startReviewScraperCron();
        startWheelImportCron();
        startNewsletterCron();
        // AWIN sale polling runs in the API process (src/server.js) only.
        console.log("[CRON] Cron jobs loaded (AWIN product import every 3 h, then shop prices for every product as the last step). Waiting for schedule...");
        setInterval(() => { }, 1 << 30);
    } catch (err) {
        console.error("[CRON ERROR]", err);
        process.exit(1);
    }
}

bootstrap();
