// Saved answers and their pages, with KV and the network faked: node --test tests/*.test.mjs
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { HTMLRewriter } from "./rewriter.mjs";
import { onRequestPost } from "../functions/api/ask.js";
import { onRequestGet as getAnswer } from "../functions/api/answer.js";
import { onRequestGet as getPage } from "../functions/a/[id].js";
import { forgetVisitors } from "../functions/_lib/api.js";
import { preview, validId } from "../functions/_lib/share.js";

globalThis.HTMLRewriter = HTMLRewriter;
const PUB = new URL("../public/", import.meta.url);
const REPLY = {
  conversation: "conv-of-the-first-visitor", kind: "answer", text: "ASML reported **EUR 32.7 bn** in 2025.\n\nUp 15.6%.", seconds: 2.1,
  answers: [{ title: "ASML Holding N.V.: Revenue (EUR), 2021-2025", template: "metric_trend", tiles: [{ label: "Revenue, 2025", value: "EUR 32.7 bn" }] }],
  lanes: [0, 5, 0, 0], other_sources: [], follow_ups: ["What does this mean?", "ASML's net margin over time"],
};
let store, puts, env, reply;

beforeEach(() => {
  forgetVisitors();
  store = new Map(); puts = []; reply = structuredClone(REPLY);
  env = {
    FOLIO_API: "https://api.example", API_SECRET: "s", TURNSTILE_SECRET: "ts",
    ANSWERS: {
      async get(k, type) { const v = store.get(k) ?? null; return v && type === "json" ? JSON.parse(v) : v; },
      async put(k, v, o) { puts.push([k, o]); store.set(k, v); },
    },
    ASSETS: { async fetch(u) {
      const file = new URL(u).pathname === "/" ? "index.html" : "404.html";
      return new Response(await readFile(new URL(file, PUB), "utf8"), { headers: { "Content-Type": "text/html" } });
    } },
  };
  globalThis.fetch = async (url) => String(url).includes("turnstile") ? new Response('{"success":true}') : new Response(JSON.stringify(reply));
});
const ask = async (body) => (await onRequestPost({ env, request: new Request("https://site/api/ask", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "t", ...body }) }) })).json();
const answer = async (id) => { const r = await getAnswer({ env, request: new Request(`https://site/api/answer?id=${id}`) }); return { r, body: await r.json() }; };
const page = async (id) => { const r = await getPage({ env, params: { id }, request: new Request(`https://site/a/${id}`) }); return { r, html: await r.text() }; };

test("an answer is saved for 180 days and opens again without its conversation", async () => {
  const out = await ask({ question: "ASML revenue, last five years" });
  assert.ok(validId(out.share));
  assert.deepEqual(puts, [[`a:${out.share}`, { expirationTtl: 180 * 86400 }]]);
  const { r, body } = await answer(out.share);
  assert.equal(r.status, 200);
  assert.equal(body.asked, "ASML revenue, last five years");
  assert.deepEqual(body.answers, REPLY.answers);
  assert.match(body.saved, /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual(body.follow_ups, ["ASML's net margin over time"]);
  assert.ok(!store.get(`a:${out.share}`).includes("conv-of-the-first-visitor"));
});

test("the same answer keeps one address and is written once", async () => {
  const a = await ask({ question: "ASML revenue" }), b = await ask({ question: "ASML revenue" });
  assert.equal(a.share, b.share);
  assert.equal(puts.length, 1);
  reply.text = "Another summary.";
  assert.notEqual((await ask({ question: "ASML revenue" })).share, a.share);
});

test("an answer given again after a month is kept for 180 days more", async () => {
  const { share } = await ask({ question: "ASML revenue" }), key = `a:${share}`;
  store.set(key, JSON.stringify({ ...JSON.parse(store.get(key)), saved: new Date(Date.now() - 40 * 86400e3).toISOString().slice(0, 10) }));
  await ask({ question: "ASML revenue" });
  assert.equal(puts.length, 2);
});

test("only answers are saved, and a failed save offers no link", async () => {
  reply = { kind: "ask_back", text: "Which Alpha?", options: ["A", "B"], answers: [] };
  assert.equal((await ask({ question: "Alpha revenue" })).share, undefined);
  reply = { kind: "decline", text: "No company matches.", answers: [] };
  assert.equal((await ask({ question: "Tesla 1995" })).share, undefined);
  assert.equal(puts.length, 0);
  reply = structuredClone(REPLY);
  env.ANSWERS.put = async () => { throw new Error("daily limit"); };
  const out = await ask({ question: "ASML revenue" });
  assert.equal(out.share, undefined);
  assert.equal(out.text, REPLY.text);                      // the answer itself still arrives
});

test("links that are malformed, expired or unreadable", async () => {
  assert.equal((await answer("nope")).r.status, 400);
  assert.equal((await answer("abcdefghjk")).body.error.code, "gone");
  store.set("a:abcdefghjk", "{}");
  assert.equal((await answer("abcdefghjk")).r.status, 404);
  const bad = await page("../../etc");
  assert.equal(bad.r.status, 404);
  assert.match(bad.html, /Page not found/);
  const gone = await page("abcdefghjm");
  assert.equal(gone.r.status, 404);
  assert.match(gone.html, /id="ask-box"/);                 // the home page, which says the answer is gone
});

test("a store that cannot be read is not called an expired answer", async () => {
  env.ANSWERS.get = async () => { throw new Error("KV"); };
  const { r, body } = await answer("abcdefghjk");
  assert.equal(r.status, 503);
  assert.equal(body.error.code, "unreadable");
  assert.equal((await page("abcdefghjk")).r.status, 503);
});

test("the saved answer's page carries its question and figure in the preview tags", async () => {
  const { share } = await ask({ question: "ASML revenue, last five years" });
  const { r, html } = await page(share);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-robots-tag"), "noindex");
  assert.match(html, /<title>ASML revenue, last five years · Revenue, 2025: EUR 32\.7 bn · Folio<\/title>/);
  assert.match(html, /property="og:title" content="ASML revenue, last five years · Revenue, 2025: EUR 32\.7 bn"/);
  assert.match(html, /property="og:description" content="ASML reported EUR 32\.7 bn in 2025\. Up 15\.6%\."/);
  assert.match(html, new RegExp(`property="og:url" content="https://site/a/${share}"`));
  assert.match(html, /property="og:image" content="https:\/\/site\/assets\/share\/answer\.png"/);
});

test("a follow-up is previewed by its answer's title; long questions are cut", () => {
  const rec = { asked: "and its net margin?", follow_up: true, text: "x", answers: [{ title: "Net margin, 2021-2025", tiles: [] }] };
  assert.equal(preview(rec).title, "Net margin, 2021-2025");
  assert.ok(preview({ ...rec, follow_up: false, asked: "q".repeat(400) }).title.length <= 90);
});

test("markup in a question stays text on the saved page", async () => {
  const { share } = await ask({ question: '"><script>alert(1)</script>' });
  const { html } = await page(share);
  assert.ok(!html.includes('"><script>alert(1)'));                      // the quote cannot close the attribute
  assert.match(html, /<title>"&gt;&lt;script&gt;alert\(1\)/);
});
