// PIXEL media worker: stores PIXEL files in Primegram's R2 bucket (under the "pixel/" prefix).
// GET  /m/<bucket>/<path>  public read (names are unguessable UUIDs), supports Range
// PUT  /m/<bucket>/<path>  upload, needs a Primegram X session; path must start with the user's id
// DELETE same as PUT
const BUCKETS = new Set(["posts", "reels", "avatars"]);
const MAX_BYTES = 300 * 1024 * 1024;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, range",
  "Access-Control-Expose-Headers": "content-length, content-range, accept-ranges, etag",
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function sessionUser(req, env) {
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: auth, apikey: env.SUPABASE_KEY },
  });
  if (!res.ok) return null;
  const user = await res.json();
  return typeof user?.id === "string" ? user.id : null;
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    const m = url.pathname.match(/^\/m\/([a-z]+)\/(.+)$/);
    if (!m || !BUCKETS.has(m[1])) return json({ error: "Not found" }, 404);
    const bucket = m[1];
    let path;
    try { path = decodeURIComponent(m[2]); } catch { return json({ error: "Bad path" }, 400); }
    if (path.includes("..") || path.startsWith("/")) return json({ error: "Bad path" }, 400);
    const key = `pixel/${bucket}/${path}`;

    if (req.method === "GET" || req.method === "HEAD") {
      const range = req.headers.get("Range");
      const obj = await env.MEDIA.get(key, range ? { range: req.headers } : undefined);
      if (!obj) return json({ error: "Not found" }, 404);
      const h = new Headers(CORS);
      obj.writeHttpMetadata(h);
      h.set("ETag", obj.httpEtag);
      h.set("Accept-Ranges", "bytes");
      h.set("Cache-Control", "public, max-age=31536000, immutable");
      let status = 200;
      if (range && obj.range) {
        const { offset = 0, length = obj.size - offset } = obj.range;
        h.set("Content-Range", `bytes ${offset}-${offset + length - 1}/${obj.size}`);
        h.set("Content-Length", String(length));
        status = 206;
      } else {
        h.set("Content-Length", String(obj.size));
      }
      return new Response(req.method === "HEAD" ? null : obj.body, { status, headers: h });
    }

    if (req.method === "PUT" || req.method === "DELETE") {
      const uid = await sessionUser(req, env);
      if (!uid) return json({ error: "Sign in first" }, 401);
      if (!path.startsWith(`${uid}/`)) return json({ error: "Not your folder" }, 403);
      if (req.method === "DELETE") {
        await env.MEDIA.delete(key);
        return json({ ok: true });
      }
      const len = Number(req.headers.get("Content-Length") || 0);
      if (len > MAX_BYTES) return json({ error: "File too large" }, 413);
      await env.MEDIA.put(key, req.body, {
        httpMetadata: { contentType: req.headers.get("Content-Type") || "application/octet-stream" },
      });
      return json({ ok: true, url: `${url.origin}/m/${bucket}/${path}` });
    }
    return json({ error: "Method not allowed" }, 405);
  },
};
