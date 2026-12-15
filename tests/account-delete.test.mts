// Regression tests for "Delete My Account" (app/api/auth/account/route.ts): every file the app keeps for
// one person must be on its delete list, as the Privacy page promises. Reads the source only; no real
// storage or data. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROUTE = "app/api/auth/account/route.ts";
const route = readFileSync(ROUTE, "utf8");

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "node_modules" ? [] : sources(p);
    return /\.tsx?$/.test(n) ? [p] : [];
  });

// The delete list, with ${userId} written as <id>.
const deleteList = new Set(
  [...(route.match(/const USER_BLOBS[\s\S]*?\];/)?.[0] ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1].replace(/\$\{userId\}/g, "<id>"))
);

// Every per-person file the app writes: `${PREFIX}/${userId}/x.json` (PREFIX = 'deal-wiz') and deal-wiz/...${userId}...
function perPersonFiles(): Set<string> {
  const out = new Set<string>();
  for (const f of [...sources("lib"), ...sources("app")]) {
    if (f === ROUTE) continue;
    const src = readFileSync(f, "utf8");
    const prefix = src.match(/const PREFIX = '([^']+)'/)?.[1];
    for (const m of src.matchAll(/`([^`]*\$\{(?:session\.)?userId\}[^`]*\.json)`/g)) {
      let key = m[1];
      if (prefix && key.startsWith("${PREFIX}/")) key = key.replace("${PREFIX}", prefix);
      if (!key.startsWith("deal-wiz/")) continue; // other prefixes (users/, webauthn/) are removed by their own helpers below
      if (key.startsWith("deal-wiz/audit/") || key.startsWith("deal-wiz/webauthn/")) continue; // security log kept; passkeys removed below
      out.add(key.replace(/\$\{(?:session\.)?userId\}/g, "<id>"));
    }
  }
  return out;
}

test("the delete list has the person's deals, searches, settings, eBay link, feedback and digest", () => {
  for (const f of ["deal-wiz/<id>/deals.json", "deal-wiz/<id>/searches.json", "deal-wiz/<id>/prefs.json",
    "deal-wiz/<id>/ebay-tokens.json", "deal-wiz/<id>/deal-feedback.json", "deal-wiz/digest-user-<id>.json"])
    assert.ok(deleteList.has(f), `missing from Delete My Account: ${f}`);
});

test("every per-person file the app saves is on the delete list", () => {
  const files = perPersonFiles();
  assert.ok(files.size >= 5, `found only ${files.size} per-person files; the scan is broken`);
  for (const f of files) assert.ok(deleteList.has(f), `saved per person but never deleted: ${f}`);
});

test("Delete My Account also removes passkeys, the user record, and their bug reports from the shared file", () => {
  assert.match(route, /deleteCredentialsForUser\(userId\)/);
  assert.match(route, /deleteUser\(userId\)/);
  assert.match(route, /deal-wiz\/feedback\.json[\s\S]*filter\(f => f\.userId !== userId\)/);
});

test("Delete My Account needs a login", () => {
  assert.match(route, /if \(!session\) return NextResponse\.json\(\{ error: 'Unauthorized' \}, \{ status: 401 \}\)/);
});
