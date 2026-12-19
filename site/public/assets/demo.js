// The stage while nobody uses it: a question types itself, the cards blur, the lanes read, then the conversation, its
// bars and its source. Real figures (examples.js) in the currency chosen. Any movement, tap, key or focus in the stage
// gives it back at once; it never runs with reduced motion, in a hidden tab or out of sight.
import { IN, META } from "./examples.js";
import { AVATAR, barsHtml, day, lanesHtml, linesHtml, reportName, rowsHtml, still } from "./parts.js";

const num = (s) => Number(String(s).replace(/[^\d.]/g, "")) * (/tn$/.test(s) ? 1000 : 1);
const first = (name) => name.replace(/ (plc|p\.l\.c\.|SE|SA|S\.A\.|N\.V\.|PLC|Holding N\.V\.|Holdings plc)$/i, "").replace(/,$/, "");
const reports = (n, reg, cur) => `${n} annual reports (${reg})${cur ? `, figures in ${cur}` : ""}`;
const EXAMPLES = [
  (cur) => ({ q: "Compare Shell, BP and TotalEnergies revenue in 2024", kind: "comparison", who: "three companies", from: reports(META.oil.n, "ESEF", cur), lanes: [0, 1, 0, 0],
    src: META.oil.latest, cap: `Revenue (${cur} bn)`, span: "2024", body: barsHtml(IN[cur].oil.map(([name, v]) => [first(name), num(v)]).sort((a, b) => a[1] - b[1]), "") }),
  (cur) => ({ q: "Largest banks in Europe by total assets in 2024", kind: "ranking", who: "banks in Europe", from: reports(META.banks.n, "ESEF", cur), lanes: [0, 1, 0, 0],
    src: META.banks.latest, cap: IN[cur].banks.unit, span: "2024", body: rowsHtml(IN[cur].banks.rows.map(([name, v]) => [first(name), v])) }),
  () => ({ q: "Compare SAP and ASML net margin since 2021", kind: "ratio trend", who: "SAP SE and ASML Holding N.V.", from: reports(META.margins.n, "SEC, ESEF"), lanes: [1, 1, 0, 0],
    src: META.margins.latest, cap: META.margins.unit, span: "2021–2025", body: linesHtml(META.margins.lines.map(([name, p]) => [first(name), p]), (v) => `${(v * 100).toFixed(1)}%`) }),
  () => ({ q: "Inflation in Greece since 2015", kind: "economic trend", who: "Greece", from: "World Bank", lanes: [0, 0, 0, 0],
    pill: `World Bank · released ${day(META.inflation.latest.filed)}`, cap: META.inflation.unit, span: "2015–2025", body: linesHtml(META.inflation.lines, (v) => `${v.toFixed(1)}%`) }),
  (cur) => ({ q: "Apple revenue, last five years", kind: "company trend", who: META.apple.latest.company, from: reports(META.apple.n, "SEC", cur), lanes: [1, 0, 0, 0],
    src: META.apple.latest, cap: IN[cur].apple.unit, span: "2022–2026", body: barsHtml(IN[cur].apple.bars, "") }),
  (cur) => ({ q: "Toyota share price since 2020", kind: "price history", who: "Toyota Motor Corporation", from: `month-end share prices (Yahoo Finance), figures in ${cur}`, lanes: [0, 0, 0, 0],
    pill: "Month-end prices", cap: IN[cur].toyota.unit, span: "2020–2026", body: linesHtml(IN[cur].toyota.lines, (v) => v.toFixed(2)) }),
];
const caption = (unit) => unit.replace(/ \((.+)\)$/, ", $1");

export function demo({ stage, box, phase, currency }) {
  const el = stage.querySelector("#demo"), ghost = stage.querySelector("#ghost"), form = box.form;
  let next = 0, run = 0, timer = 0, seen = false;
  const idle = () => stage.dataset.state === "idle" && !box.value && !stage.contains(document.activeElement) && seen && !document.hidden && !still();
  const say = (t) => { if (t) phase.dataset.show = t; else delete phase.dataset.show; };

  function scene(x) {
    el.innerHTML = `${lanesHtml(x.lanes)}<div class="chat"><div class="talk"><p class="you">${x.q}</p>
      <div class="said">${AVATAR}<div class="bubble">Analysis <b>${x.kind}</b> · ${x.who}<br>${x.from}</div></div>
      <div class="proof"><span class="pl ok">Figures verified</span><span class="pl gold">${x.pill || `${reportName(x.src)} · filed ${day(x.src.filed)}`}</span></div></div>
      <div class="barcard"><div class="cap"><span>${caption(x.cap)}</span><span class="mono">${x.span}</span></div>${x.body}</div></div>`;
    stage.querySelector("#eg").textContent = `Example · ${x.kind}`;
  }
  function stop() {
    clearTimeout(timer); run++;
    if (!stage.dataset.demo) return;
    delete stage.dataset.demo;
    stage.querySelector("#eg").textContent = "";
    ghost.textContent = ""; form.classList.remove("ghosting"); say("");
  }
  const rest = (ms = 5000) => { clearTimeout(timer); timer = setTimeout(play, ms); };
  async function play() {
    if (!idle()) { rest(); return; }
    const mine = ++run, x = EXAMPLES[next++ % EXAMPLES.length](currency());
    const wait = (ms) => new Promise((ok) => setTimeout(() => ok(mine === run && idle()), ms));
    const over = () => { if (mine === run) { stop(); rest(); } };
    scene(x);
    stage.dataset.demo = "ask"; say("listening"); form.classList.add("ghosting");
    for (let i = 1; i <= x.q.length; i++) {
      ghost.textContent = x.q.slice(0, i);
      if (i === 20) stage.dataset.demo = "asked";              // the cards blur once the question takes shape
      if (!(await wait(Math.min(80, 2600 / x.q.length)))) return over();
    }
    if (!(await wait(500))) return over();
    stage.dataset.demo = "read"; say("reading");
    if (!(await wait(2000))) return over();
    stage.dataset.demo = "answer"; say("answering");             // bubbles, bars and pills follow each other in CSS
    if (!(await wait(10500))) return over();
    over();
  }
  const touched = () => { stop(); rest(6000); };
  ["pointermove", "pointerdown", "focusin", "keydown", "input"].forEach((e) => stage.addEventListener(e, touched, { passive: true }));
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); else rest(); });
  new IntersectionObserver(([e]) => { seen = e.intersectionRatio >= .3; if (!seen) stop(); else if (!stage.dataset.demo) rest(2500); }, { threshold: [0, .3] }).observe(stage);
  return { stop, say, get playing() { return Boolean(stage.dataset.demo); } };
}
