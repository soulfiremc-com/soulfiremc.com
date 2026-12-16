import { fixtureTime } from "./support/defined";
import assert from "node:assert/strict";
import test from "node:test";
import { DateTime } from "effect";
import { isLimitedCouponActive, PROVIDERS } from "@/lib/proxies-data";

await test("limited coupon ends exactly at its expiry", () => {
  const expiry = Date.UTC(2026, 11, 2);
  const coupon = {
    code: "CODE",
    discount: "offers.tenPercentOff" as const,
    endsAt: DateTime.formatIso(fixtureTime(expiry)),
  };

  assert.equal(isLimitedCouponActive(coupon, expiry - 1), true);
  assert.equal(isLimitedCouponActive(coupon, expiry), false);
});

await test("Proxy-Seller Black Friday code runs through December 1 and keeps the regular code", () => {
  const provider = PROVIDERS.find(({ slug }) => slug === "proxy-seller");
  assert.ok(provider?.limitedCoupon);
  assert.equal(provider.limitedCoupon.code, "HTIT55");
  assert.equal(provider.couponCode, "SOULFIREMC");
  assert.equal(
    isLimitedCouponActive(
      provider.limitedCoupon,
      Date.UTC(2026, 11, 1, 23, 59),
    ),
    true,
  );
  assert.equal(
    isLimitedCouponActive(provider.limitedCoupon, Date.UTC(2026, 11, 2)),
    false,
  );
});
