// The site's Functions with the network faked: node --test tests/*.test.mjs
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/ask.js";
import { onRequestGet } from "../functions/api/status.js";
import { forgetVisitors, LIMIT } from "../functions/_lib/api.js";

const ENV = { FOLIO_API: "https://api.example/", API_SECRET: "s3cret-value", TURNSTILE_SECRET: "ts" };
const REPLY = { conversation: "abc123", kind: "answer", text: "ASML revenue…", answers: [{ template: "metric_trend" }] };
let calls;

// fake network: siteverify answers `bot`, the API answers `api` (a Response, or a function throwing)
function net({ bot = true, api = () => new Response(JSON.stringify(REPLY), { status: 200 }) } = {}) {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("turnstile")) return new Response(JSON.stringify({ success: bot }));
    return api(url, init);
  };
}
const req = (body, headers = { "content-type": "application/json", "cf-connecting-ip": "1.2.3.4" }) =>
  new Request("https://site/api/ask", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
const post = async (body, env = ENV, headers) => {
  const res = await onRequestPost({ request: req(body, headers), env });
  return { res, body: await res.json() };
};

beforeEach(() => { forgetVisitors(); net(); });

test("a question goes to the API with the secret, and its reply comes back", async () => {
  const { res, body } = await post({ question: "  ASML revenue  ", currency: "SEK", conversation: "abc_123-x", token: "t" });
  assert.equal(res.status, 200);
  assert.deepEqual(body, REPLY);
  const api = calls.find((c) => c.url.startsWith("https://api.example"));
  assert.equal(api.url, "https://api.example/ask");
  assert.equal(api.init.headers["X-Folio-Key"], "s3cret-value");
  assert.deepEqual(JSON.parse(api.init.body), { question: "ASML revenue", conversation: "abc_123-x", currency: "SEK" });
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("an unknown currency is EUR; a malformed conversation is none", async () => {
  await post({ question: "ASML revenue", currency: "BTC", conversation: "../../etc", token: "t" });
  const sent = JSON.parse(calls.find((c) => c.url.endsWith("/ask")).init.body);
  assert.equal(sent.currency, "EUR");
  assert.equal(sent.conversation, null);
});

test("bad requests are refused before the bot check or the API", async () => {
  assert.equal((await post("not json", ENV, { "content-type": "text/plain" })).res.status, 415);
  assert.equal((await post("{oops")).res.status, 400);
  assert.equal((await post({ question: " ", token: "t" })).body.error.code, "bad-question");
  assert.equal((await post({ question: "x".repeat(501), token: "t" })).body.error.code, "bad-question");
  assert.equal(calls.length, 0);
});

test("a failed bot check never reaches the API", async () => {
  net({ bot: false });
  const { res, body } = await post({ question: "ASML revenue", token: "t" });
  assert.equal(res.status, 403);
  assert.equal(body.error.code, "bot-check");
  assert.ok(!calls.some((c) => c.url.startsWith("https://api.example")));
  assert.equal((await post({ question: "ASML revenue" })).res.status, 403);      // no token at all
});

test("a bot check that does not answer is not called a failed one", async () => {
  const was = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (String(url).includes("turnstile")) throw new TypeError("down"); return was(url, init); };
  const { res, body } = await post({ question: "ASML revenue", token: "t" });
  globalThis.fetch = was;
  assert.equal(res.status, 503);
  assert.equal(body.error.code, "check-down");
});

test("one visitor is slowed down after the limit; another is not", async () => {
  for (let k = 0; k < LIMIT.questions; k++) assert.equal((await post({ question: `q ${k}`, token: "t" })).res.status, 200);
  const over = await post({ question: "one more", token: "t" });
  assert.equal(over.res.status, 429);
  assert.equal(over.body.error.code, "slow-down");
  const other = await post({ question: "one more", token: "t" }, ENV, { "content-type": "application/json", "cf-connecting-ip": "5.6.7.8" });
  assert.equal(other.res.status, 200);
});

test("a starting service is 'waking' with a retry hint", async () => {
  for (const status of [502, 503, 504]) {
    net({ api: () => new Response("<html>Service starting</html>", { status }) });
    forgetVisitors();
    const { res, body } = await post({ question: "ASML revenue", token: "t" });
    assert.equal(res.status, 503);
    assert.equal(body.error.code, "waking");
    assert.equal(res.headers.get("retry-after"), "8");
  }
});

test("no reply in time, or no answer at all, is said plainly", async () => {
  net({ api: () => { throw new DOMException("timed out", "TimeoutError"); } });
  assert.equal((await post({ question: "ASML revenue", token: "t" })).body.error.code, "slow");
  net({ api: () => { throw new TypeError("fetch failed"); } });
  assert.equal((await post({ question: "ASML revenue", token: "t" })).body.error.code, "unavailable");
  net({ api: () => new Response(JSON.stringify({ error: { code: "unauthorised" } }), { status: 401 }) });
  const { res, body } = await post({ question: "ASML revenue", token: "t" });
  assert.equal(res.status, 502);
  assert.equal(body.error.code, "unavailable");
});

test("a conversation the API no longer knows asks for the full question", async () => {
  net({ api: () => new Response(JSON.stringify({ error: { code: "bad_conversation", message: "Unknown conversation." } }), { status: 400 }) });
  const { res, body } = await post({ question: "and its margin?", conversation: "gone", token: "t" });
  assert.equal(res.status, 400);
  assert.equal(body.error.code, "lost-conversation");
});

test("without its settings the Function says unavailable, and never calls out", async () => {
  const { res, body } = await post({ question: "ASML revenue", token: "t" }, { TURNSTILE_SECRET: "ts" });
  assert.equal(res.status, 502);
  assert.equal(body.error.code, "unavailable");
  assert.equal(calls.length, 0);
});

test("the secret never reaches the visitor", async () => {
  for (const api of [() => new Response("{}", { status: 500 }), () => { throw new Error("s3cret-value"); }]) {
    net({ api });
    const { body } = await post({ question: "ASML revenue", token: "t" });
    assert.ok(!JSON.stringify(body).includes("s3cret-value"));
  }
});

test("status: ready when /health answers, not ready otherwise", async () => {
  net({ api: () => new Response(JSON.stringify({ ok: true, companies: 4304, filed: "2026-12-18" })) });
  let r = await (await onRequestGet({ env: ENV })).json();
  assert.deepEqual(r, { ready: true, companies: 4304, filed: "2026-12-18" });
  assert.equal(calls[0].url, "https://api.example/health");
  assert.equal(calls[0].init.headers, undefined);                       // no secret on the open health check
  net({ api: () => { throw new DOMException("timed out", "TimeoutError"); } });
  assert.deepEqual(await (await onRequestGet({ env: ENV })).json(), { ready: false });
  net({ api: () => new Response("bad gateway", { status: 502 }) });
  assert.deepEqual(await (await onRequestGet({ env: ENV })).json(), { ready: false });
  assert.deepEqual(await (await onRequestGet({ env: {} })).json(), { ready: false });
});
