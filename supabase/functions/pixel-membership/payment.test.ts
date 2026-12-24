import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { paidAmount, REFERENCE, returnUrl, signedByPaystack } from "./payment.ts";

const HOME = "https://omerijavan-sys.github.io/PIXEL/premium";

test("only Paystack's own signature is accepted", async () => {
  const body = '{"event":"charge.success"}';
  const good = createHmac("sha512", "key").update(body).digest("hex");
  expect(await signedByPaystack("key", body, good)).toBe(true);
  expect(await signedByPaystack("key", body + " ", good)).toBe(false);
  expect(await signedByPaystack("other", body, good)).toBe(false);
  expect(await signedByPaystack("key", body, "")).toBe(false);
  expect(await signedByPaystack("key", body, "zz")).toBe(false);
});

test("people are only sent back to PIXEL", () => {
  expect(returnUrl(HOME + "?paid=1", HOME)).toBe(HOME + "?paid=1");
  expect(returnUrl("https://evil.example/PIXEL/premium", HOME)).toBe(HOME);
  expect(returnUrl("https://omerijavan-sys.github.io/other", HOME)).toBe(HOME);
  expect(returnUrl("javascript:alert(1)", HOME)).toBe(HOME);
  expect(returnUrl(undefined, HOME)).toBe(HOME);
});

test("only finished payments in shillings count", () => {
  const reference = "px_" + "a".repeat(32);
  const paid = { reference, status: "success", currency: "KES", amount: 15000 };
  expect(REFERENCE.test(reference)).toBe(true);
  expect(REFERENCE.test("pg_" + "a".repeat(32))).toBe(false);
  expect(paidAmount(reference, paid)).toBe(150);
  expect(paidAmount(reference, { ...paid, status: "abandoned" })).toBeNull();
  expect(paidAmount(reference, { ...paid, currency: "NGN" })).toBeNull();
  expect(paidAmount(reference, { ...paid, reference: "px_" + "b".repeat(32) })).toBeNull();
  expect(paidAmount(reference, null)).toBeNull();
});
