import test from "node:test";
import assert from "node:assert/strict";
import express from "express";

process.env.JWT_SECRET ||= "test-secret";
const { default: Admin } = await import("../src/models/Admin.js");
const { signJwt } = await import("../src/config/jwt.js");
const mounts = {
    "/api/newsletter": "../src/api/newsletter/newsletter.route.js",
    "/api/vendors": "../src/api/vendors/vendor.routes.js",
    "/api/admin": "../src/api/admin/admin.routes.js",
    "/api/blogs": "../src/api/blogs/blog.routes.js",
    "/api/faq": "../src/api/faq/faq.routes.js",
    "/api/products": "../src/api/product/product.routes.js",
    "/api/ops": "../src/api/ops/ops.routes.js",
    "/api/auth": "../src/api/auth/auth.routes.js",
};
const app = express();
app.use(express.json());
for (const [at, file] of Object.entries(mounts)) app.use(at, (await import(file)).default);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

const locked = [
    ["GET", "/api/newsletter/subscribers"],
    ["GET", "/api/newsletter/export"],
    ["GET", "/api/ops/subscribers"],
    ["POST", "/api/newsletter/send-campaign"],
    ["DELETE", "/api/vendors/vendor/x"],
    ["DELETE", "/api/admin/product/x"],
    ["POST", "/api/admin/scrape-reviews"],
    ["POST", "/api/blogs/create"],
    ["PUT", "/api/blogs/update/x"],
    ["DELETE", "/api/blogs/delete/x"],
    ["POST", "/api/faq/add-faq"],
    ["PUT", "/api/faq/x"],
    ["DELETE", "/api/faq/delete/x"],
    ["POST", "/api/products/upload-csv"],
    ["PUT", "/api/products/sessions-settings"],
    ["POST", "/api/auth/admin/register"],
];

test("admin addresses answer 401 without a sign-in", async () => {
    Admin.exists = async () => ({ _id: "1" });
    for (const [method, url] of locked) {
        const none = await fetch(base + url, { method });
        assert.equal(none.status, 401, `${method} ${url}`);
        const fake = await fetch(base + url, { method, headers: { Authorization: "Bearer nope" } });
        assert.equal(fake.status, 401, `${method} ${url} (fake)`);
    }
});

test("a signed-in admin passes the lock", async () => {
    const headers = { Authorization: `Bearer ${signJwt({ role: "admin" })}`, "Content-Type": "application/json" };
    for (const url of ["/api/newsletter/send-campaign", "/api/auth/admin/register"]) {
        const res = await fetch(base + url, { method: "POST", headers, body: "{}" });
        assert.equal(res.status, 400, url); // reaches the handler: fields missing
    }
});

test("the first admin can be created, and a database problem does not open the door", async () => {
    Admin.exists = async () => null;
    const post = () => fetch(`${base}/api/auth/admin/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal((await post()).status, 400);
    Admin.exists = async () => { throw new Error("down"); };
    assert.equal((await post()).status, 503);
});
