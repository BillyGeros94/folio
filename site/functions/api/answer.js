// GET /api/answer?id=<id>: a saved answer, for its page (/a/<id>).
import { fail, json } from "../_lib/api.js";
import { load, validId } from "../_lib/share.js";

export async function onRequestGet({ request, env }) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!validId(id)) return fail(400, "bad-id", "That link is not valid.");
  let record;
  try { record = await load(env, id); }
  catch (e) {
    console.error("answer: not read", String(e));
    return fail(503, "unreadable", "The answer could not be opened just now. Try again in a minute.");
  }
  if (!record) return fail(404, "gone", "This answer is no longer saved. Ask the question again for current figures.");
  return json(200, { ...record, share: id }, { "Cache-Control": "public, max-age=300" });
}
