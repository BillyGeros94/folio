// Folio's API (api.py on Render), as the site's Functions call it.
//
// Env (Pages project settings): FOLIO_API, the API's address (https://folio-api-2nx7.onrender.com); API_SECRET, the
// shared secret the API checks (X-Folio-Key), never sent to the browser; TURNSTILE_SECRET, the bot check's secret;
// ANALYTICS_TOKEN (optional), the private analytics' key (report.js).

export const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "SEK", "DKK", "NOK", "PLN", "JPY"];   // as api.py accepts
export const MAX_CHARS = 500;

export function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
               "X-Content-Type-Options": "nosniff", ...headers },
  });
}

export const fail = (status, code, message, headers) => json(status, { error: { code, message } }, headers);

// The API's address without a trailing slash, or "" when the project is not set up.
export const apiBase = (env) => String(env.FOLIO_API || "").replace(/\/+$/, "");

// fetch with a time limit: a sleeping Render service takes about 30 s to start, and a question can wait on the model's
// per-minute limit for as long again.
export async function call(url, init = {}, ms = 100_000) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
}

// true or false as Turnstile says; null when Turnstile itself gave no answer, which is not the visitor's doing.
export async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return false;
  if (!token || typeof token !== "string" || token.length > 2048) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form, signal: AbortSignal.timeout(8000) });
    return Boolean((await res.json()).success);
  } catch (e) {
    console.error("bot check: no answer", String(e));
    return null;
  }
}

// Per-isolate memory: a light brake on one visitor, on top of the bot check (as the Laws of the Game site).
export const LIMIT = { questions: 10, minutes: 10 };
const recent = new Map();
export function allowed(ip, now = Date.now()) {
  const since = now - LIMIT.minutes * 60_000;
  const times = (recent.get(ip) || []).filter((t) => t > since);
  if (times.length >= LIMIT.questions) { recent.set(ip, times); return false; }
  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) recent.delete(recent.keys().next().value);
  return true;
}
export const forgetVisitors = () => recent.clear();      // tests
