import { afterEach, expect, test } from "bun:test";
import worker from "./worker.js";

const OWNER = "00000000-0000-0000-0000-000000000002";
const KEY = `pixel/posts/${OWNER}/a.jpg`;
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

async function send(method: string, { userId, allowed = null, status = 200, signedIn = true }: { userId: string | null; allowed?: string | null; status?: number; signedIn?: boolean }) {
  const files = new Map([[KEY, "photo"]]);
  const asked: unknown[] = [];
  const rules: string[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (url.endsWith("/auth/v1/user")) return userId ? Response.json({ id: userId }) : new Response(null, { status: 401 });
    rules.push(url.split("/").pop()!);
    asked.push(JSON.parse(String(init?.body)));
    return Response.json(allowed, { status });
  }) as typeof fetch;
  const MEDIA = {
    get: async (key: string) => (files.has(key) ? { body: files.get(key), httpMetadata: {} } : null),
    put: async (key: string, body: string) => void files.set(key, body),
    delete: async (key: string) => void files.delete(key),
  };
  const req = new Request(`https://w.dev/m/posts/${OWNER}/a.jpg`, { method, headers: signedIn ? { Authorization: "Bearer t" } : {}, body: method === "PUT" ? "x" : undefined });
  const res = await worker.fetch(req, { MEDIA, SUPABASE_URL: "https://s.dev", SUPABASE_KEY: "k" });
  return { status: res.status, files: [...files.keys()], asked, ...(signedIn ? {} : { rules }) };
}

test("owners delete their own files without asking the database", async () => {
  expect(await send("DELETE", { userId: OWNER })).toEqual({ status: 200, files: [], asked: [] });
});
test("signed-out and unapproved people can't delete", async () => {
  expect((await send("DELETE", { userId: null })).status).toBe(401);
  for (const answer of [{ allowed: null }, { allowed: "delete", status: 403 }]) {
    const result = await send("DELETE", { userId: "someone", ...answer });
    expect(result.status).toBe(403);
    expect(result.files).toEqual([KEY]);
  }
});
test("a moderator removes exactly the approved file", async () => {
  expect(await send("DELETE", { userId: "mod", allowed: "delete" })).toEqual({ status: 200, files: [], asked: [{ _bucket: "posts", _path: `${OWNER}/a.jpg` }] });
});
test("child-safety files go offline but are kept under an unguessable name", async () => {
  const { files } = await send("DELETE", { userId: "mod", allowed: "hold" });
  expect(files).toHaveLength(1);
  expect(files[0]).toMatch(/^pixel-held\/[0-9a-f-]{36}\/posts\//);
});
test("a moderator can't write into someone's folder", async () => {
  expect((await send("PUT", { userId: "mod", allowed: "delete" })).status).toBe(403);
});

test("the database can send for a file that is due to go, and nothing else goes that way", async () => {
  expect(await send("DELETE", { userId: null, signedIn: false, allowed: "delete" })).toEqual({ status: 200, files: [], asked: [{ _bucket: "posts", _path: `${OWNER}/a.jpg` }], rules: ["file_expired"] });
  const refused = await send("DELETE", { userId: null, signedIn: false });
  expect(refused.status).toBe(403);
  expect(refused.files).toEqual([KEY]);
  expect((await send("PUT", { userId: null, signedIn: false, allowed: "delete" })).status).toBe(401);
});
test("a document downloads under its own name", async () => {
  const MEDIA = { get: async () => ({ body: "x", size: 1, httpEtag: "e", writeHttpMetadata: () => {} }) };
  const header = async (query: string) => (await worker.fetch(new Request(`https://w.dev/m/posts/a.pdf${query}`), { MEDIA })).headers.get("Content-Disposition");
  expect(await header("")).toBeNull();
  expect(await header(`?name=${encodeURIComponent('Ratiba "2027" (1).pdf')}`)).toBe("attachment; filename*=UTF-8''Ratiba%20%222027%22%20%281%29.pdf");
});
