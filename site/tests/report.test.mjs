// What the private analytics is told, and that it never reaches the visitor or disturbs the reply
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/ask.js";
import { forgetVisitors } from "../functions/_lib/api.js";

const ENV = { FOLIO_API: "https://api.example/", API_SECRET: "s", TURNSTILE_SECRET: "ts", ANALYTICS_TOKEN: "key" };
const SPENT = { "Plan · gpt-oss-120b": { ms: 1800, tokens: 2400 }, "Write · gpt-oss-20b": { ms: 900, tokens: 700 } };
const REPLY = { conversation: "abc", kind: "answer", text: "x", answers: [{ template: "metric_trend" }], spent: SPENT };
let sent;

async function ask(api, { env = ENV, analytics = () => new Response(null, { status: 204 }) } = {}) {
  sent = [];
  const waiting = [];
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes("turnstile")) return Response.json({ success: true });
    if (String(url).includes("site-analytics")) { sent.push({ headers: init.headers, body: JSON.parse(init.body) }); return analytics(); }
    return api();
  };
  const request = new Request("https://site/api/ask", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "1.2.3.4", "user-agent": "A phone" },
    body: JSON.stringify({ question: "ASML revenue", token: "t" }) });
  const res = await onRequestPost({ request, env, waitUntil: (p) => waiting.push(p) });
  const text = await res.text();
  await Promise.all(waiting);
  return { status: res.status, text };
}
beforeEach(forgetVisitors);

test("an answer: the result, the kind of analysis, each model's time and tokens", async () => {
  await ask(() => Response.json(REPLY));
  assert.equal(sent.length, 1);
  const { body, headers } = sent[0];
  assert.equal(headers.Authorization, "Bearer key");
  assert.deepEqual([body.app, body.kind, body.name, body.ok, body.n, body.text], ["folio", "ask", "answered", true, 3100, "ASML revenue"]);
  assert.deepEqual(body.data, { topic: "Metric trend", models: SPENT });
  assert.ok(!/1\.2\.3\.4|phone/i.test(JSON.stringify(sent)));
});

test("what the models took never reaches the visitor", async () => {
  const { text } = await ask(() => Response.json(REPLY));
  assert.ok(!/spent|gpt-oss/.test(text));
  assert.equal(JSON.parse(text).conversation, "abc");
});

test("asked back, refused, busy, waking and slow each say so", async () => {
  const name = async (api) => { await ask(api); return [sent[0].body.name, sent[0].body.ok]; };
  assert.deepEqual(await name(() => Response.json({ kind: "ask_back", options: [] })), ["asked back", true]);
  assert.deepEqual(await name(() => Response.json({ kind: "decline" })), ["refused", true]);
  assert.deepEqual(await name(() => Response.json({ kind: "busy" })), ["busy", false]);
  assert.deepEqual(await name(() => new Response("", { status: 503 })), ["waking", false]);
  assert.deepEqual(await name(() => { const e = new Error("t"); e.name = "TimeoutError"; throw e; }), ["slow", false]);
});

test("no key sends nothing; analytics down changes nothing", async () => {
  assert.equal((await ask(() => Response.json(REPLY), { env: { ...ENV, ANALYTICS_TOKEN: "" } })).status, 200);
  assert.equal(sent.length, 0);
  const quiet = console.error; console.error = () => {};
  const { status, text } = await ask(() => Response.json(REPLY), { analytics: () => { throw new TypeError("down"); } });
  console.error = quiet;
  assert.equal(status, 200); assert.equal(JSON.parse(text).kind, "answer");
});
