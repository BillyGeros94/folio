// Folio's home page: the stage (ask box, starting points, the example it plays), the conversation, saved answers
// (/a/<id>), the worked example, the "how it answers" flow and the analyses. The header, the theme and the reveals are
// shared with the other pages.
import { $, $$, fresh, freshCounts, reveal, still, store } from "./shell.js";
import { render, inCurrency, pathOf, swapOut, NO_OTHER, NO_REPLY } from "./answer.js";
import { demo } from "./demo.js";
import { directory, savedAnswer, sound } from "./directory.js";
import { shapeOf } from "./morph.js";
import { day, esc, lanesHtml, reportName, settle } from "./parts.js";
import { showcase } from "./showcase.js";
import { suggest } from "./suggest.js";
import { closeTrace } from "./trace.js";
import { worldmap } from "./worldmap.js";

// ---- currency ----
const cur = $("#currency");
const saved = store.get("folio-currency");
if (saved && [...cur.options].some((o) => o.value === saved)) cur.value = saved;
const showCur = () => {
  $("#cur-note").textContent = cur.value;
  const other = !["EUR", "USD"].includes(cur.value);
  $$("[data-cur]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cur === cur.value)));
  $("#cur-shown").textContent = other || innerWidth < 900 ? cur.value : "More";
  $(".more-cur").classList.toggle("on", other);
};
cur.addEventListener("change", () => { store.set("folio-currency", cur.value); showCur(); example.swap(); convertSoon(); });
$$("[data-cur]").forEach((b) => b.addEventListener("click", () => { if (cur.value !== b.dataset.cur) { cur.value = b.dataset.cur; cur.dispatchEvent(new Event("change")); } }));
addEventListener("resize", showCur, { passive: true });
const example = showcase($("#answer"), () => cur.value);
showCur();

// ---- the ask box ----
const stage = $("#stage"), box = $("#ask-box"), send = $("#send"), count = $("#count"), phase = $("#phase");
const player = demo({ stage, box, phase, currency: () => cur.value });
function fit() {
  box.style.height = "auto"; box.style.height = Math.min(160, box.scrollHeight) + "px";
  const n = box.value.trim().length;
  send.disabled = busy ? !stopper : n === 0;
  send.classList.toggle("stop", Boolean(busy && stopper)); send.setAttribute("aria-label", busy && stopper ? "Stop" : "Ask");
  count.textContent = box.value.length > 400 ? `${box.value.length}/500` : "";
  const typing = n > 0 && stage.dataset.state === "idle";
  stage.toggleAttribute("data-typing", typing); player.say(typing ? "listening" : "");
}
const names = suggest({ form: $("#ask"), box, onChange: fit });      // before the keys below: a chosen name takes Enter first
box.addEventListener("input", fit);
box.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#ask").requestSubmit(); }
});
// The conversation: each question and its reply are a turn in the stage; the server keeps the last reply under
// `conversation`, so a follow-up ("and its net margin?") is understood.
const thread = $("#thread");
let conversation = null, busy = false;
let stopper = null, asked = 0;            // ends the question being answered (the send button, while it waits)
let chosen = false;        // the last reply asked which one was meant: the next question completes it
let latest = null;         // the newest answer {q, currency, follows, out}: the one a currency change converts
const WAIT_LINES = ["reading filings", "matching companies and years", "verifying figures"];
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ---- the bot check (Turnstile, invisible): one token per question, since a token is good for one check ----
let tsWidget = null, tsWaiting = null;
async function turnstileLoaded(ms = 10000) {
  for (let waited = 0; !window.turnstile && waited < ms; waited += 100) await sleep(100);
  return Boolean(window.turnstile);
}
async function botToken() {
  const sitekey = document.querySelector('meta[name="turnstile-sitekey"]')?.content;
  if (!sitekey || !(await turnstileLoaded())) return "";
  return new Promise((resolve) => {
    const timer = setTimeout(() => { tsWaiting = null; resolve(""); }, 20000);
    tsWaiting = (t) => { clearTimeout(timer); tsWaiting = null; resolve(t || ""); };
    try {
      if (tsWidget === null) {
        tsWidget = window.turnstile.render("#ts", {
          sitekey, execution: "execute", appearance: "interaction-only",
          callback: (t) => tsWaiting && tsWaiting(t),
          "error-callback": () => { tsWaiting && tsWaiting(""); return true; },
          "expired-callback": () => window.turnstile.reset(tsWidget),
        });
      } else {
        window.turnstile.reset(tsWidget);
      }
      window.turnstile.execute(tsWidget);
    } catch { tsWaiting && tsWaiting(""); }
  });
}

// ---- is the service awake? Asked on load, so a sleeping one starts while the visitor reads or types ----
let awake = false;
async function wake() {
  for (let k = 0; !awake; k++) {                             // every 5 seconds for about 90, then every 30 and only while looked at
    if (k >= 18) { if (stage.dataset.state === "idle") phase.textContent = "not responding, still trying"; await sleep(30000); if (document.hidden) continue; }
    try {
      const s = await (await fetch("/api/status", { cache: "no-store" })).json();
      awake = Boolean(s.ready);
      if (awake) { fresh(s); freshCounts(); }
    } catch { /* offline: try again */ }
    if (!awake) {
      if (stage.dataset.state === "idle") { stage.dataset.waking = "1"; if (k < 18) phase.textContent = "starting up"; }
      if (k < 18) await sleep(5000);
    }
  }
  if (awake && stage.dataset.waking) { delete stage.dataset.waking; if (stage.dataset.state === "idle") phase.textContent = "ready"; }
}
wake();

async function post(body, stop = null) {
  for (let k = 0; k < 8 && !stop?.aborted; k++) {           // "waking" is retried for about a minute
    const limit = new AbortController(), end = () => limit.abort();
    let timer = 0;
    try {
      const token = await botToken();
      if (stop?.aborted) break;
      stop?.addEventListener("abort", end);
      timer = setTimeout(end, 110000);                     // the server itself gives up at 100 seconds
      const r = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, signal: limit.signal,
                                          body: JSON.stringify({ ...body, token }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        awake = true;
        return sound(j) ? j : { error: { code: "broken", message: "The answer did not arrive complete. Try again." } };
      }
      if (j.error?.code === "bot-check" && !token) return { error: { code: "bot-check", message: "The security check could not load. A content blocker may be stopping challenges.cloudflare.com: allow it and reload the page." } };
      if (j.error?.code === "waking") { phase.textContent = "starting up, about half a minute"; await sleep(8000); continue; }
      return { error: j.error || { code: String(r.status), message: "Folio could not answer just now. Try again in a minute." } };
    } catch {
      if (stop?.aborted) break;
      if (limit.signal.aborted) return { error: { code: "slow", message: "Folio took too long to answer. Try again." } };
      if (k >= 1) return { error: { code: "offline", message: "Folio could not be reached. Check the connection and try again." } };
      await sleep(2000);
    } finally { clearTimeout(timer); stop?.removeEventListener("abort", end); }
  }
  if (stop?.aborted) return { stopped: true };
  return { error: { code: "waking", message: "Folio is taking longer than usual to start. Try again in a minute." } };
}
function addTurn(q) {
  const turn = document.createElement("div");
  thread.querySelector(".turn.live")?.classList.remove("live");
  turn.className = "turn live";
  turn.innerHTML = `<p class="you"></p><div class="reply" aria-live="polite"></div>`;
  turn.querySelector(".you").textContent = q;
  thread.append(turn);
  return turn;
}
// while Folio reads, the lanes fill the reply's place; before the answer opens, the ones it was read from light up
const reading = (out) => { out.innerHTML = lanesHtml(); return performance.now(); };
async function opened(out, reply, t0) {
  const lanes = out.querySelector(".lanes");
  if (!lanes || still()) return;
  await sleep(Math.max(0, 900 - (performance.now() - t0)));         // an instant reply still shows where it came from
  if (reply.lanes?.some((n) => n > 0)) { settle(lanes, reply.lanes); await sleep(650); }
  lanes.classList.add("gone");
  await sleep(260);
}

// Draws a reply; false when something in it could not be drawn, so the page says so instead of waiting for ever.
function shown(out, reply, options) {
  try { render(out, reply, options); return true; }
  catch (e) { console.error("answer not drawn", e); return false; }
}

// ---- a saved answer (/a/<id>): shown as it was given; a question asked from there starts a new conversation ----
const savedId = /^\/a\/([a-km-np-z2-9]{10})\/?$/.exec(location.pathname)?.[1];
function leaveSaved() {
  if (!location.pathname.startsWith("/a/")) return;
  history.replaceState(null, "", "/");
  document.title = "Folio · Companies and economies, analysed at the source";
}
async function openSaved(id) {
  busy = true;
  stage.dataset.state = "reading"; phase.textContent = "opening the answer";
  const turn = addTurn(""), hall = turn.querySelector(".reply"), t0 = reading(hall);
  turn.querySelector(".you").hidden = true;
  const rec = await savedAnswer(id);
  if (!rec.error) await opened(hall, rec, t0);
  busy = false;
  if (!rec.error) {
    turn.querySelector(".you").textContent = rec.asked; turn.querySelector(".you").hidden = false;
    if (!shown(hall, rec, { onAsk: (next) => ask(next), onPath: showPath })) rec.error = { code: "broken", message: "This answer could not be shown.", again: true };
  }
  if (rec.error) {
    turn.remove();
    const out = document.createElement("div");
    out.className = "notice";
    out.innerHTML = `<span></span><button class="retry" type="button"></button>`;
    out.querySelector("span").textContent = rec.error.message;
    const b = out.querySelector(".retry"), again = rec.error.again;
    b.textContent = again ? "Try again" : "Ask a question";
    b.addEventListener("click", () => { if (again) location.reload(); else $("#again").click(); });
    thread.append(out);
    phase.textContent = again ? "not opened" : "no longer saved";
  } else {
    ownPath(rec, rec.asked);
    phase.textContent = "saved answer";
  }
  stage.dataset.state = "answered";
  fit();
}

// ---- another currency: the newest answer is asked again in it, and its figures swap in place ----
const NAMES_CURRENCY = /[€$£¥]|\b(EUR|USD|GBP|CHF|SEK|DKK|NOK|PLN|JPY|KRW|euros?|dollars?|pounds?|sterling|francs?|kron(or|er)|zloty|yen|won)\b/i;
let convertTimer = 0;
function convertSoon() { clearTimeout(convertTimer); convertTimer = setTimeout(convert, 500); }
async function convert() {
  const a = latest, want = cur.value;
  if (busy || !a || a.currency === want || NAMES_CURRENCY.test(a.q) || !inCurrency(a.out, a.currency)) return;
  busy = true; fit();
  a.out.classList.add("converting"); a.out.setAttribute("aria-busy", "true");
  phase.textContent = `converting to ${want}`;
  const reply = await post({ question: a.q, conversation: a.follows ? conversation : null, currency: want });
  a.out.classList.remove("converting"); a.out.removeAttribute("aria-busy");
  busy = false;
  if (reply.error || reply.kind !== "answer") {
    if (reply.error?.code === "lost-conversation") conversation = null;
    phase.textContent = `still in ${a.currency}`;                // the answer stays, and says so; the next one uses the new currency
    keptIn(a, want, reply.error?.message);
  } else {
    if (reply.conversation) conversation = reply.conversation;
    a.currency = want;
    await swapOut(a.out);
    shown(a.out, reply, { onAsk: (next) => ask(next), onPath: showPath, swap: true });
    phase.textContent = `shown in ${want}`;
    if (cur.value !== want) convertSoon();                      // changed again meanwhile
  }
  fit();
}

function keptIn(a, want, why) {
  a.out.querySelector(".kept")?.remove();
  const p = document.createElement("p");
  p.className = "notice kept";
  p.innerHTML = `<span></span><button class="retry" type="button"></button>`;
  p.querySelector("span").textContent = `This answer is still in ${a.currency}. ${why || `It could not be converted to ${want}.`}`;
  p.querySelector("button").textContent = `Convert to ${want}`;
  p.querySelector("button").addEventListener("click", () => { if (cur.value === a.currency) p.remove(); else convert(); });
  a.out.querySelector(".proof")?.after(p);
}

async function ask(q) {
  q = q.trim();
  if (!q || busy) return;
  busy = true;
  player.stop(); names.close(); closeTrace();
  const before = conversation ? shapeOf(thread.lastElementChild?.querySelector(".reply")) : null;     // the chart a follow-up grows out of
  const currency = cur.value, follows = Boolean(conversation);
  const last = latest;                                              // given back if the question is stopped
  latest = null;
  stopper = new AbortController(); asked = performance.now();
  const halt = new Promise((ok) => stopper.signal.addEventListener("abort", () => ok({ stopped: true })));
  leaveSaved();
  const turn = addTurn(q);
  stage.dataset.state = "reading";
  box.value = ""; fit();
  if (matchMedia("(pointer: coarse)").matches) box.blur();          // the phone's keyboard makes room for the answer
  // while the service starts, the line says so (wake() is still asking and flips `awake` when it answers)
  const line = (k) => (awake ? WAIT_LINES[k] : "starting up, about half a minute");
  let w = 0; phase.textContent = line(0);
  const waiting = setInterval(() => { w = (w + 1) % WAIT_LINES.length; phase.textContent = line(w); }, 1800);
  const out = turn.querySelector(".reply"), t0 = reading(out);
  thread.querySelectorAll(".chips").forEach((c) => c.remove());       // earlier suggestions give way to the new turn
  unseen = false; toTurn(turn);                                      // the one scroll: the answer opens where its question already is
  let reply;
  if (q === NO_OTHER) { await new Promise((ok) => setTimeout(ok, 300)); reply = { kind: "decline", text: NO_REPLY, answers: [] }; }
  else reply = await Promise.race([post({ question: q, conversation, currency }, stopper.signal), halt]);
  clearInterval(waiting);
  stopper = null;
  if (reply.stopped) {                                              // the question goes back to the box, the page to where it was
    turn.remove(); busy = false; latest = last;
    thread.lastElementChild?.classList.add("live");
    stage.dataset.state = thread.childElementCount ? "answered" : "idle";
    phase.textContent = thread.childElementCount ? "stopped" : "ready";
    if (!box.value.trim()) box.value = q;
    fit(); box.focus();
    return;
  }
  if (!reply.error) await opened(out, reply, t0);
  busy = false;
  unseen = !inView(turn);                                             // scrolled away meanwhile: the page stays, the arrow says it is here
  if (!reply.error && !shown(out, reply, { onAsk: (next) => ask(next), onPath: showPath, before })) reply.error = { code: "broken", message: "The answer could not be shown. Try again." };
  if (reply.error) {
    // the service has forgotten the conversation: "and its net margin?" alone means nothing, so it goes back to the box to be completed
    const lost = reply.error.code === "lost-conversation";
    if (lost) conversation = null;
    out.innerHTML = `<div class="notice"><span></span><button class="retry" type="button">Try again</button></div>`;
    out.querySelector("span").textContent = reply.error.message;
    if (lost) out.querySelector(".retry").textContent = "Complete the question";
    out.querySelector(".retry").addEventListener("click", () => {
      turn.remove();
      if (!lost) { ask(q); return; }
      if (!thread.childElementCount) stage.dataset.state = "idle";
      box.value = q; fit(); box.focus();
    });
    stage.dataset.state = "answered"; phase.textContent = "not answered";
    fit();
    return;
  }
  if (reply.conversation) conversation = reply.conversation;
  ownPath(reply, (chosen && reply.question) || q);
  if (reply.kind === "answer") latest = { q: (chosen && reply.question) || q, currency, follows, out };
  chosen = reply.kind === "ask_back";
  if (cur.value !== currency) convertSoon();                    // changed while this was being answered
  stage.dataset.state = "answered";
  phase.textContent = reply.kind === "answer" ? "answered" : reply.kind === "ask_back" ? "needs a choice" : "answered";
  fit();
}
// after an answer the box asks for a follow-up; a new conversation brings the first hint back
const firstHint = innerWidth < 640 ? "Ask Folio a question" : box.placeholder;
// the header marks the part of the page being read (once there is an answer, it is "The answer")
// and the box knows whether it floats over the answer or rests at the stage's foot
const PARTS = { shapes: "/#shapes", answer: "/#answer", how: "/#how" };
const toTurn = (turn) => turn.scrollIntoView({ behavior: still() ? "auto" : "smooth", block: "start" });
const inView = (turn) => { const r = turn.getBoundingClientRect(); return r.top < innerHeight * .6 && r.bottom > 140; };
let unseen = false;        // an answer arrived while the visitor was reading elsewhere
const down = $("#todown");
function placeDown(idle) {
  const turn = thread.lastElementChild, b = $("#ask").getBoundingClientRect();
  if (turn && inView(turn)) unseen = false;
  const r = turn?.getBoundingClientRect(), below = r && r.top > innerHeight * .75, above = r && unseen && r.bottom < 140;
  down.classList.toggle("new", unseen); down.classList.toggle("up", Boolean(above));
  down.style.setProperty("--lift", `${b.top < innerHeight && b.bottom > 0 ? Math.round(innerHeight - b.top + 14) : 24}px`);
  down.hidden = idle || !(below || above);
}
down.addEventListener("click", () => { unseen = false; toTurn(thread.lastElementChild); });
let placing = 0;
function place() {
  placing = 0;
  placeDown(stage.dataset.state === "idle");
  const mid = innerHeight * .45, idle = stage.dataset.state === "idle";
  const now = $$("main section").find((s) => { const r = s.getBoundingClientRect(); return r.height && r.top <= mid && r.bottom > mid; });
  const at = PARTS[now?.id] || (now?.matches(".hero") && !idle ? "/#answer" : "");
  $$(".nav a.pill").forEach((a) => a.classList.toggle("here", a.getAttribute("href") === at));
  $("#ask").classList.toggle("afloat", !idle && $(".stage-foot").getBoundingClientRect().top - $("#ask").getBoundingClientRect().bottom > 28);
}
const placeSoon = () => { placing ||= requestAnimationFrame(place); };
addEventListener("scroll", placeSoon, { passive: true });
addEventListener("resize", placeSoon, { passive: true });
new ResizeObserver(placeSoon).observe(stage);                     // an answer opening moves everything under it
new MutationObserver(() => {
  box.placeholder = stage.dataset.state === "idle" ? firstHint : "Ask a follow-up";
  placeSoon();
}).observe(stage, { attributes: true, attributeFilter: ["data-state"] });
placeSoon();
// "The answer" in the header: the guide to reading one, or the visitor's own once there is one
$$('.nav a[href="/#answer"]').forEach((a) => a.addEventListener("click", (e) => {
  if (stage.dataset.state === "idle") return;
  e.preventDefault();
  (thread.lastElementChild || stage).scrollIntoView({ behavior: still() ? "auto" : "smooth", block: "start" });
}));
$("#ask").addEventListener("submit", (e) => { e.preventDefault(); ask(box.value); });
send.addEventListener("click", (e) => {                              // while a question waits the same button stops it (not on a double press)
  if (!stopper) return;
  e.preventDefault();
  if (performance.now() - asked > 700) stopper.abort();
});
$("#again").addEventListener("click", () => {
  if (busy) return;
  leaveSaved(); conversation = null; latest = null; chosen = false; thread.innerHTML = ""; ownPath(null);
  stage.dataset.state = "idle"; phase.textContent = "ready"; fit(); box.focus();
});
function askFromCard(q) {
  stage.scrollIntoView({ behavior: still() ? "auto" : "smooth", block: "start" });
  box.value = q; fit();
  setTimeout(() => ask(q), still() ? 0 : 420);
}
$$(".start").forEach((b) => b.addEventListener("click", () => askFromCard(b.dataset.q)));


// the placeholder cycles through what Folio can be asked
const hints = ["Ask Folio about a company, a country or a sector", "ASML revenue, last five years", "Largest banks in Europe by total assets in 2024",
  "Inflation in Greece since 2015", "Toyota share price since 2020", "Compare Apple and Microsoft net margin since 2020"];
let hint = 0;
setInterval(() => {
  if (still() || stage.dataset.state !== "idle" || document.activeElement === box || box.value || innerWidth < 640 || player.playing) return;
  hint = (hint + 1) % hints.length; box.placeholder = hints[hint];
}, 3600);

// ---- pointer glow on cards ----
document.addEventListener("pointermove", (e) => {
  const card = e.target.closest?.(".shape");
  if (!card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty("--mx", `${e.clientX - r.left}px`);
  card.style.setProperty("--my", `${e.clientY - r.top}px`);
}, { passive: true });

// ---- the template shapes ----
const SHAPES = [
  ["Trend", "ASML revenue, last five years", "4,38 18,32 32,34 46,18 68,8", ""],
  ["Compare", "Compare SAP and ASML net margin since 2020", "4,36 24,26 44,28 68,12", "M4 20 L24 24 L44 16 L68 22"],
  ["Ranking", "Largest banks in Europe by total assets in 2024", "6,40 6,6", "M22 40 V14 M38 40 V22 M54 40 V30"],
  ["Screen", "Greek companies with a net margin above 20% in 2024", "4,8 68,8", "M4 22 H50 M4 36 H30"],
  ["Against peers", "How does Nvidia's net margin compare with its sector?", "10,40 10,10", "M24 40 V26 M38 40 V20 M52 40 V30 M66 40 V24"],
  ["Price history", "Toyota share price since 2020", "4,30 14,26 24,32 36,16 48,22 58,10 68,14", ""],
  ["Macro trend", "Inflation in Greece since 2015", "4,30 20,30 34,18 50,24 68,20", "M4 40 H68"],
  ["Company and economy", "Inditex revenue and Spain's GDP growth since 2018", "4,34 22,26 40,28 68,10", "M14 40 V30 M34 40 V26 M54 40 V22"],
];
$("#shape-list").innerHTML = SHAPES.map(([name, q, pts, extra], i) => `
  <button type="button" class="shape rise${i === 0 ? " lead" : ""}" style="--d:${(i * 0.06).toFixed(2)}s" data-q="${q}">
    <span class="row"><svg viewBox="0 0 72 44" aria-hidden="true"><polyline class="s1" points="${pts}"/>${extra ? `<path class="s2" d="${extra}"/>` : ""}</svg><span class="n">${String(i + 1).padStart(2, "0")}</span></span>
    <span><span class="name">${name}</span><span class="q" style="display:block">“${q}”</span></span>
  </button>`).join("");
$$(".shape").forEach((b) => {
  b.addEventListener("click", () => askFromCard(b.dataset.q));
  // a slight tilt toward the pointer
  b.addEventListener("pointermove", (e) => {
    if (still() || e.pointerType !== "mouse") return;
    const r = b.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    b.style.transform = `perspective(900px) rotateX(${(-y * 5).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg)`;
  });
  b.addEventListener("pointerleave", () => { b.style.transform = ""; });
});

// ---- the flow: one route lit at a time, a pulse running along it ----
const ROUTES = [
  { name: "standard analysis", q: "“ASML revenue, last five years”", path: ["question", "names", "router", "template", "checked", "answer"] },
  { name: "custom query", q: "“What share of European companies reported a net loss in 2024?”", path: ["question", "names", "router", "sql", "checked", "answer"] },
  { name: "clarification", q: "“Alpha revenue”", path: ["question", "names", "router", "askback"] },
  { name: "outside coverage", q: "“Tesla's revenue in 1995”", path: ["question", "names", "router", "decline"] },
];
const EDGES = [["question", "names"], ["names", "router"], ["router", "askback"], ["router", "template"], ["router", "sql"], ["router", "decline"],
  ["template", "checked"], ["sql", "checked"], ["checked", "answer"], ["checked", "own"]];
const flow = $("#flow"), wires = $("#wires");
let mine = null;                 // the visitor's own question takes the flow over from the examples
const lit = () => mine || ROUTES[route];
let route = 0, pulseAt = 0, flowRaf = 0, flowSeen = false, flowHere = false;      // flowHere: on the screen now
const node = (n) => $(`[data-n="${n}"]`, flow);
function anchor(n, side) {
  const f = flow.getBoundingClientRect(), r = node(n).getBoundingClientRect();
  return side === "l" ? [r.left - f.left, r.top - f.top + r.height / 2]
    : side === "r" ? [r.right - f.left, r.top - f.top + r.height / 2]
    : side === "t" ? [r.left - f.left + Math.min(40, r.width / 2), r.top - f.top]
    : [r.left - f.left + Math.min(40, r.width / 2), r.bottom - f.top];
}
function wirePath(a, b) {
  const ra = node(a).getBoundingClientRect(), rb = node(b).getBoundingClientRect();
  const sameCol = Math.abs(ra.left - rb.left) < 8;
  if (sameCol) { const [x1, y1] = anchor(a, rb.top > ra.top ? "b" : "t"), [, y2] = anchor(b, rb.top > ra.top ? "t" : "b"); return `M${x1} ${y1} L${x1} ${y2}`; }
  const [x1, y1] = anchor(a, "r"), [x2, y2] = anchor(b, "l"), mx = (x1 + x2) / 2;
  return `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
}
function drawFlow() {
  const f = flow.getBoundingClientRect(), drawn = getComputedStyle(wires).display !== "none";      // a phone lists the steps, without wires
  wires.setAttribute("viewBox", `0 0 ${f.width} ${f.height}`);
  const way = lit().path, on = new Set(way.slice(1).map((n, i) => `${way[i]}>${n}`));
  if (drawn) wires.innerHTML = EDGES.map(([a, b]) => `<path class="${on.has(`${a}>${b}`) ? "lit" : "branch"}" d="${wirePath(a, b)}"/>`).join("")
    + `<path class="pulse" id="pulse" d="${way.slice(1).map((n, i) => wirePath(way[i], n)).join(" ")}"/>`;
  $$(".node", flow).forEach((el) => {
    const n = el.dataset.n, i = way.indexOf(n);
    el.classList.toggle("on", i >= 0 && (n === "router" || n === "checked" || n === way[way.length - 1] && n !== "answer"));
    el.classList.toggle("ink", i >= 0 && !el.classList.contains("on"));
  });
  $("#flow-q").textContent = lit().q;
  $("#flow-route").textContent = lit().name;
  flow.classList.toggle("mine", Boolean(mine));
  pulseAt = performance.now();
  if (!flowRaf && !still()) flowRaf = requestAnimationFrame(pulse);
  if (still()) { const p = $("#pulse"); if (p) p.style.display = "none"; }
}
function pulse(now) {
  const p = $("#pulse");
  flowRaf = 0;
  if (p && flowHere) {
    const len = p.getTotalLength(), t = Math.min(1, (now - pulseAt) / 1800), seg = 46;
    p.style.strokeDasharray = `${seg} ${len + seg}`;
    p.style.strokeDashoffset = `${seg - t * (len + seg)}`;
    p.style.opacity = t < 1 ? 1 : 0;
    if (t < 1) flowRaf = requestAnimationFrame(pulse);            // it rests between two routes, and off the screen
  }
}
new IntersectionObserver(([e]) => { flowHere = e.isIntersecting; if (flowHere && flowSeen) drawFlow(); }).observe(flow);
new ResizeObserver(() => flowSeen && drawFlow()).observe(flow);
setInterval(() => { if (flowSeen && flowHere && !still() && !document.hidden) { if (!mine) route = (route + 1) % ROUTES.length; drawFlow(); } }, 4200);
function ownPath(reply, q = "") {
  mine = reply ? { ...pathOf(reply), q: `“${q}”` } : null;
  if (flowSeen) drawFlow();
}
function showPath() {
  flowSeen = true; drawFlow();
  $("#how").scrollIntoView({ behavior: still() ? "auto" : "smooth", block: "start" });
}

// ---- the newest reports read, one at a time ----
directory("latest").then((list) => {
  const line = $("#latest"), a = line.querySelector("a"), last = list.filter((r) => /^https?:\/\//i.test(r.url)).slice(0, 8);
  let k = 0;
  const show = () => {
    const r = last[k % last.length];
    a.href = r.url;
    a.innerHTML = `<b>${esc(r.company)}</b> ${esc(reportName(r))}<span>filed ${day(r.filed)} ↗</span>`;
  };
  if (!last.length) return;
  show(); line.hidden = false;
  if (still() || last.length < 2) return;
  setInterval(() => {
    if (document.hidden || line.matches(":hover, :focus-within")) return;
    line.classList.add("turning");
    setTimeout(() => { k++; show(); line.classList.remove("turning"); }, 320);
  }, 4600);
}).catch(() => { /* the line stays away */ });

// ---- the map, once the coverage comes near ----
new IntersectionObserver(async ([e], io) => {
  if (!e.isIntersecting) return;
  io.disconnect();
  try {
    const [countries, latest] = await Promise.all([directory("countries"), directory("latest")]);
    $("#world").hidden = false;
    worldmap($("#world"), { countries, latest, onAsk: askFromCard });
  } catch { $("#world").hidden = true; }
}, { rootMargin: "600px" }).observe($("#coverage"));

// ---- reveal on scroll ----
reveal((el) => {
  if (el.id === "answer") example.seen();
  if (el.id === "how") { flowSeen = true; requestAnimationFrame(drawFlow); } });
if (innerWidth < 640) box.placeholder = "Ask Folio a question";
fit();
if (savedId) openSaved(savedId);
