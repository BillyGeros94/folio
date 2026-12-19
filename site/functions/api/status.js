// GET /api/status: {ready: true, companies, filed} when the API answers at once, {ready: false} while it starts.
// The page calls it on load, so a sleeping API starts while the visitor is still reading or typing.
import { apiBase, call, json } from "../_lib/api.js";

export async function onRequestGet({ env }) {
  const base = apiBase(env);
  if (!base) return json(200, { ready: false });
  try {
    const res = await call(`${base}/health`, {}, 4000);
    const h = await res.json().catch(() => null);
    if (res.ok && h?.ok) return json(200, { ready: true, companies: h.companies, filed: h.filed });
  } catch { /* asleep or starting: the call itself wakes it */ }
  return json(200, { ready: false });
}
