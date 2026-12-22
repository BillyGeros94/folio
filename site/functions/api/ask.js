// POST /api/ask {question, conversation, currency, token}: Folio's reply, as api.py writes it (see its docstring), or
// {error: {code, message}}:
//
//   400 bad-question   empty, too long, or not readable        403 bot-check   Turnstile did not pass
//                                                              503 check-down  Turnstile did not answer
//   429 slow-down      too many questions from one visitor      503 waking      the API is starting (try again shortly)
//   504 slow           no reply in time                         502 unavailable the API could not be reached
//
// The API keeps each conversation's last reply, so a follow-up ("and its net margin?") is understood; it also answers a
// repeated question from its own memory, at once and without the model. So no answer cache here: a reply replayed to
// a second visitor would carry the first visitor's conversation.
import { CURRENCIES, MAX_CHARS, allowed, apiBase, call, fail, json, verifyTurnstile, LIMIT } from "../_lib/api.js";
import { report } from "../_lib/report.js";
import { save } from "../_lib/share.js";

const WAKING = "Folio is starting up, which takes about half a minute. Trying again…";

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!(request.headers.get("content-type") || "").includes("application/json")) {
    return fail(415, "bad-question", "Send the question as JSON.");
  }
  let body;
  try { body = await request.json(); } catch { return fail(400, "bad-question", "That request could not be read."); }
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (question.length < 2) return fail(400, "bad-question", "Ask Folio about a company, a country or a sector.");
  if (question.length > MAX_CHARS) return fail(400, "bad-question", `Keep the question under ${MAX_CHARS} characters.`);
  const currency = CURRENCIES.includes(body.currency) ? body.currency : "EUR";
  const conversation = typeof body.conversation === "string" && /^[\w-]{1,40}$/.test(body.conversation)
    ? body.conversation : null;

  const base = apiBase(env);
  if (!base || !env.API_SECRET) {
    console.error("ask: FOLIO_API or API_SECRET is not set");
    return fail(502, "unavailable", "Folio is not available just now. Try again later.");
  }
  const ip = request.headers.get("cf-connecting-ip") || "local";
  const human = await verifyTurnstile(env, body.token, ip);
  if (human === null) return fail(503, "check-down", "The security check is not responding. Try again in a minute.");
  if (!human) {
    return fail(403, "bot-check", "The check that you are not a bot did not pass. Reload the page and try again.");
  }
  if (!allowed(ip)) {
    return fail(429, "slow-down", `That is ${LIMIT.questions} questions in ${LIMIT.minutes} minutes. Try again in a few minutes.`);
  }

  const t0 = Date.now();
  // after the reply is sent, so the visitor never waits for it
  const tell = (what) => { const sent = report(env, { ms: Date.now() - t0, question, ...what }); context.waitUntil?.(sent); };
  let res;
  try {
    res = await call(`${base}/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Folio-Key": env.API_SECRET },
      body: JSON.stringify({ question, conversation, currency }),
    });
  } catch (e) {
    const timeout = e?.name === "TimeoutError" || e?.name === "AbortError";
    console.error("ask: API", timeout ? "timed out" : "unreachable", String(e));
    tell({ name: timeout ? "slow" : "unavailable" });
    return timeout ? fail(504, "slow", "Folio took too long to answer. Try again.")
                   : fail(502, "unavailable", "Folio could not be reached. Try again in a minute.");
  }
  const whole = await res.json().catch(() => null);
  const { spent = null, ...rest } = whole && typeof whole === "object" ? whole : {};      // spent: for the analytics only
  const reply = whole && typeof whole === "object" ? rest : whole;
  if (res.ok && reply && typeof reply === "object") {
    tell({ reply, spent });
    console.log(JSON.stringify({ ms: Date.now() - t0, kind: reply.kind, follow_up: Boolean(conversation),
                                 template: reply.answers?.[0]?.template || null }));
    const share = await save(env, reply, { asked: question, followUp: conversation });      // its address, /a/<share>
    return json(200, share ? { ...reply, share } : reply);
  }
  // Render answers 502/503/504 while the service starts; api.py answers 503 while its data loads.
  if ([502, 503, 504].includes(res.status)) tell({ name: "waking" });
  if ([502, 503, 504].includes(res.status)) return fail(503, "waking", WAKING, { "Retry-After": "8" });
  if (res.status === 400 && reply?.error) {
    // an unknown conversation (the API restarted and forgot it): the reader asks again, without the follow-up's context
    return fail(400, reply.error.code === "bad_conversation" ? "lost-conversation" : "bad-question",
                reply.error.code === "bad_conversation"
                  ? "That conversation has expired. Ask the full question again."
                  : "Folio could not read that question. Try asking it another way.");
  }
  tell({ name: "unavailable" });
  console.error("ask: API answered", res.status, JSON.stringify(reply)?.slice(0, 300));
  return fail(502, "unavailable", "Folio could not answer just now. Try again in a minute.");
}
