// Smoke test against a running copy of the app (no login, no real data, no brokers).
// Checks: public pages load with the legal footer, private pages send you to login,
// private API routes refuse without a login, and security headers are on.
// Run: BASE_URL=http://localhost:3000 node tests/smoke.mjs
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const BASE = (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
// API routes check their own login (middleware.ts skips /api/). These may answer without one: sign-in steps and eBay callbacks.
const PUBLIC_API = ["/api/auth/login", "/api/auth/register", "/api/auth/forgot-password", "/api/auth/reset-password", "/api/auth/google", "/api/auth/legacy-salt", "/api/auth/logout", "/api/auth/webauthn/auth-options", "/api/auth/webauthn/auth-verify", "/api/auth/ebay/callback", "/api/ebay-deletion",
  // Says only "no passkey" to a logged-out visitor; signed links from deal emails; push-send needs VAPID keys (absent in tests) before its login check.
  "/api/auth/webauthn/status", "/api/deal-feedback", "/api/push-send"];
const PUBLIC_PAGES = ["/login", "/register", "/forgot-password", "/privacy", "/terms"];
const PRIVATE_PAGES = ["/", "/deals", "/tracker", "/settings", "/ebay-orders"];
const HEADERS = ["strict-transport-security", "content-security-policy", "x-frame-options", "x-content-type-options", "referrer-policy"];

const apiRoutes = (dir = "app/api", base = "/api") =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (!statSync(p).isDirectory()) return n === "route.ts" ? [base] : [];
    return apiRoutes(p, `${base}/${n.replace(/^\[.*\]$/, "TEST")}`);
  });

let fails = 0;
const check = (ok, msg) => { if (!ok) fails++; console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); };
const get = (path, method = "GET") => fetch(BASE + path, { method, redirect: "manual" });

for (const p of PUBLIC_PAGES) {
  const r = await get(p);
  const html = r.status === 200 ? (await r.text()).replace(/<!-- -->/g, "") : "";
  check(r.status === 200, `${p} loads (${r.status})`);
  check(/©.*Bradley Cleary\. All rights reserved\./s.test(html), `${p} shows the copyright line`);
  for (const h of HEADERS) check(r.headers.has(h), `${p} has ${h}`);
}

for (const p of PRIVATE_PAGES) {
  const r = await get(p);
  const loc = r.headers.get("location") || "";
  check([307, 308, 302].includes(r.status) && loc.includes("/login"), `${p} sends a logged-out visitor to login (${r.status})`);
}

const priv = apiRoutes().filter((p) => !PUBLIC_API.some((x) => p === x || p.startsWith(x)));
for (const p of priv) {
  for (const m of ["GET", "POST"]) {
    const r = await get(p, m);
    // 405 = the route has no such method, which is also a refusal.
    check([401, 403, 405].includes(r.status), `${m} ${p} refuses without login (${r.status})`);
  }
}

console.log(`\n${fails ? `${fails} check(s) failed` : "all checks passed"} (${priv.length} private API routes)`);
process.exit(fails ? 1 : 0);
