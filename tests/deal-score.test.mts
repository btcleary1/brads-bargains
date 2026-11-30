// Regression tests for Cleary eTrading's deal filters and profit math (lib/deal-score.ts). Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { netProfitFrom, isJunk, isJunkTitle, modelYear, MAX_TECH_AGE_YEARS } from "../lib/deal-score";
import type { EbayItem } from "../lib/ebay";

const item = (over: Partial<EbayItem> = {}): EbayItem => ({
  itemId: "1", title: "Apple iPhone 15 128GB Unlocked", price: 400, currency: "USD", marketPrice: 600, discountPct: 33,
  condition: "Used", imageUrl: "https://example.com/a.jpg", additionalImages: [], itemUrl: "https://example.com", seller: "s",
  sellerFeedbackScore: 500, sellerFeedbackPercent: 99.5, location: "US", category: "Phones", shippingCost: 10,
  localPickupOnly: false, listingType: "FIXED_PRICE", listingDate: new Date().toISOString(), quantity: 1, ...over,
});

test("net profit takes off eBay's ~15% fee, the buy price and shipping", () => {
  assert.equal(netProfitFrom(100, 50), 35);
  assert.equal(netProfitFrom(100, 50, 10), 25);
  assert.ok(netProfitFrom(100, 90) < 0, "a thin deal must show as a loss");
});

test("a normal, good listing passes the filters", () => {
  assert.equal(isJunk(item()), false);
});

test("listings outside the safe price, shipping and seller limits are filtered out", () => {
  assert.equal(isJunk(item({ price: 10 })), true);
  assert.equal(isJunk(item({ price: 5000 })), true);
  assert.equal(isJunk(item({ shippingCost: 80 })), true);
  assert.equal(isJunk(item({ sellerFeedbackPercent: 80 })), true);
  assert.equal(isJunk(item({ imageUrl: "" })), true);
  assert.equal(isJunk(item({ localPickupOnly: true })), true);
  assert.equal(isJunk(item({ listingDate: "2020-01-01T00:00:00Z" })), true);
});

test("a person's own filter settings win over the defaults", () => {
  assert.equal(isJunk(item({ price: 3000 }), { maxPrice: 5000 } as never), false);
  assert.equal(isJunk(item({ localPickupOnly: true }), { showLocalPickup: true } as never), false);
});

test("refurbished, 'poor' and parts-only titles are junk", () => {
  assert.equal(isJunkTitle("Apple iPhone 14 Refurbished"), true);
  assert.equal(isJunkTitle("MacBook Pro poor condition"), true);
  assert.equal(isJunkTitle("Nintendo Switch OLED console"), false);
});

test("model year comes from the title, and the age limit still allows recent hardware", () => {
  assert.equal(modelYear("MacBook Air 2022 M2"), 2022);
  assert.ok(MAX_TECH_AGE_YEARS >= 5, "too low a limit filters out every device (see comment in deal-score.ts)");
});
