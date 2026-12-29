import { describe, expect, test } from "bun:test";
import { hasSavedSession, savedSessionKey } from "./saved-session";

const URL_ = "https://nrtvvddlnreqskzqksss.supabase.co";
const store = (values: Record<string, string>) => ({ getItem: (k: string) => values[k] ?? null });

describe("saved session", () => {
  test("uses Supabase's storage key for the project", () => {
    expect(savedSessionKey(URL_)).toBe("sb-nrtvvddlnreqskzqksss-auth-token");
    expect(savedSessionKey(undefined)).toBeNull();
    expect(savedSessionKey("not a url")).toBeNull();
  });
  test("finds a saved sign-in with a refresh token", () => {
    expect(hasSavedSession(store({ "sb-nrtvvddlnreqskzqksss-auth-token": JSON.stringify({ refresh_token: "abc" }) }), URL_)).toBe(true);
  });
  test("ignores missing, empty or broken entries", () => {
    expect(hasSavedSession(store({}), URL_)).toBe(false);
    expect(hasSavedSession(store({ "sb-nrtvvddlnreqskzqksss-auth-token": "{}" }), URL_)).toBe(false);
    expect(hasSavedSession(store({ "sb-nrtvvddlnreqskzqksss-auth-token": "not json" }), URL_)).toBe(false);
    expect(hasSavedSession(undefined, URL_)).toBe(false);
  });
});
