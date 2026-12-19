// GET /api/directory?part=companies|countries|latest: {rows: [...]} from the API (api._directory), or {rows: []} while it
// cannot give them; the page then uses the copy kept with the site. Held for an hour: it changes once a night.
import { apiBase, call, fail, json } from "../_lib/api.js";

const PARTS = ["companies", "countries", "latest"];

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url), part = url.searchParams.get("part") || "";
  if (!PARTS.includes(part)) return fail(400, "bad-part", "Unknown list.");
  const base = apiBase(env);
  if (!base || !env.API_SECRET) return json(200, { rows: [] });
  const cache = globalThis.caches?.default, key = new Request(`${url.origin}/api/directory?part=${part}`);
  const kept = await cache?.match(key);
  if (kept) return kept;
  try {
    const res = await call(`${base}/directory`, { headers: { "X-Folio-Key": env.API_SECRET } }, 2300);
    const rows = res.ok ? (await res.json())?.[part] : null;
    if (Array.isArray(rows) && rows.length) {
      const out = json(200, { rows }, { "Cache-Control": "public, max-age=3600" });
      if (cache) waitUntil(cache.put(key, out.clone()));
      return out;
    }
  } catch { /* asleep or starting */ }
  return json(200, { rows: [] });
}
