// Every account that can sign in as admin. Use it to spot one you do not know.
//   npm run admins:list
//   npm run admins:list -- --remove someone@example.com
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import Admin from "../src/models/Admin.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../.env"), quiet: true });
if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI is missing");
    process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI);
try {
    const at = process.argv.indexOf("--remove");
    if (at > -1) {
        const email = String(process.argv[at + 1] || "").trim().toLowerCase();
        if (!email) throw new Error("Which one? --remove someone@example.com");
        if ((await Admin.countDocuments()) < 2) throw new Error("This is the only admin account. Not removed.");
        const { deletedCount } = await Admin.deleteOne({ email });
        console.log(deletedCount
            ? `Removed ${email}. Change JWT_SECRET in .env and restart the API, so an old sign-in stops working too.`
            : `No admin account ${email}.`);
    }
    const admins = await Admin.find().sort({ createdAt: 1 }).lean();
    console.log(`${admins.length} admin account(s):`);
    for (const a of admins) {
        console.log(`  ${a.createdAt ? new Date(a.createdAt).toISOString().slice(0, 10) : "?"}  ${a.email}  ${a.firstName} ${a.lastName}`);
    }
} catch (err) {
    console.error(err.message);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
