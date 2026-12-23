import { describe, expect, test } from "bun:test";
import { needsTwoFactorCode } from "./two-factor";

const session = (aal: string, factors: object[]) => ({
  access_token: `x.${Buffer.from(JSON.stringify({ aal })).toString("base64url")}.x`,
  user: { factors },
}) as never;
const app = { id: "f1", factor_type: "totp", status: "verified" };

describe("two-factor sign-in", () => {
  test("a password-only session with an authenticator app still owes the code", () => {
    expect(needsTwoFactorCode(session("aal1", [app]))).toBe(true);
  });
  test("no code is asked for once entered, or when no app is set up", () => {
    expect(needsTwoFactorCode(session("aal2", [app]))).toBe(false);
    expect(needsTwoFactorCode(session("aal1", []))).toBe(false);
    expect(needsTwoFactorCode(session("aal1", [{ ...app, status: "unverified" }]))).toBe(false);
    expect(needsTwoFactorCode(null)).toBe(false);
  });
  test("an unreadable token is treated as password-only", () => {
    expect(needsTwoFactorCode({ access_token: "broken", user: { factors: [app] } } as never)).toBe(true);
  });
});
