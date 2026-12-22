// Folio's answer view: a reply from /api/ask as a conversation and cards. Folio first says what it did (the analysis, the
// reports, the latest source), then the answer opens: one figure large beside the summary, the chart, table and sources
// in a panel, the other figures as cards, and what to ask next. A clarification offers its choices; a decline is said
// plainly.
import { AVATAR, barsHtml, countUp, day, esc, figure, LANES, reportName, ringHtml, sourceCard, still, web, yearEnd } from "./parts.js";
import { morph } from "./morph.js";
import { bindPin, pinHtml } from "./pins.js";
import { openTrace, traceable, tracer } from "./trace.js";
export { day };
export const NO_OTHER = "No, another company";
export const NO_REPLY = "Then that company is not in the data Folio holds. Ask which companies are covered for a country or sector, or try its full name.";
const ANALYSES = { company_snapshot: "company overview", metric_trend: "company trend", compare_companies: "comparison", ranking: "ranking", screen: "screen",
  group_trend: "group trend", peer_benchmark: "peer benchmark", ratio_trend: "ratio trend", growth_compare: "growth comparison", every_year: "every-year screen", peer_scatter: "peer comparison",
  price_history: "price history", valuation: "valuation", filing_source: "filing source", coverage: "coverage", macro_trend: "economic trend", company_vs_macro: "company and economy" };
const analysis = (a) => ANALYSES[a.template] || "custom query";

// the note: paragraphs, bullet lines and **bold**, from text that was escaped first
function noteHtml(text) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  return String(text || "").split(/\n{1,}/).map((p) => p.trim()).filter(Boolean).reduce((out, p) => {
    if (/^[-•*]\s+/.test(p)) {
      const li = `<li>${inline(p.replace(/^[-•*]\s+/, ""))}</li>`;
      return out.endsWith("</ul>") ? out.slice(0, -5) + li + "</ul>" : out + `<ul>${li}</ul>`;
    }
    return out + `<p>${inline(p)}</p>`;
  }, "");
}
// words appear one after another (the app typed its answers); reduced motion shows them at once
function typeIn(el) {
  if (still()) return;
  const walk = (node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach((w) => {
          if (!w) return;
          if (/^\s+$/.test(w)) { frag.append(w); return; }
          const s = document.createElement("span"); s.className = "w"; s.textContent = w; frag.append(s);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1) walk(n);
    });
  };
  walk(el);
  el.classList.add("typing");
  el.querySelectorAll(".w").forEach((w, i) => { w.style.animationDelay = `${Math.min(i * 18, 1400)}ms`; });
}

export const countNumbers = (el) => el.querySelectorAll(".val .num").forEach(countUp);
export const caption = (unit) => String(unit || "").replace(/ \((.+)\)$/, ", $1");

// ---- the figures as cards ----
// a share of a whole (a margin, equity to assets) gets a ring that fills to it; growth and returns are not shares
const SHARES = new Set(["net_margin", "operating_margin", "equity_to_assets"]);
function share(t, a) {
  const m = /^(\d{1,3}(?:\.\d+)?)%$/.exec(String(t.value)), p = a.params || {};
  return m && Number(m[1]) <= 100 && (SHARES.has(p.ratio) || SHARES.has(p.metric) || /^(net|operating) margin\b/i.test(t.label)) ? Number(m[1]) : null;
}
const ARROW = { 1: "▲ ", "-1": "▼ ", 0: "" };
function tileCard(t, a, signal) {
  const at = Math.max(0, a.tiles.indexOf(t)), ring = share(t, a), chg = t.change ? `<div class="p mono">${ARROW[t.direction] || ""}${esc(t.change)}</div>` : "";
  return (i) => `<div class="card${signal ? " signal" : ""}" style="--i:${i}"><span class="k">${esc(t.label)}</span>${ring === null
    ? `<div><div class="val" data-t="${at}">${figure(t.value)}</div>${chg}</div>`
    : `<div><div class="ringed">${ringHtml(ring)}<div class="val" data-t="${at}">${figure(t.value)}</div></div>${chg}</div>`}</div>`;
}
// "+15.6% on 2024" as a card of its own: the change large, what it is measured against above it
function changeCard(t) {
  const m = /^(\S+(?: pp)?) (.+)$/.exec(t.change);
  return (i) => `<div class="card signal" style="--i:${i}"><span class="k">Change ${esc(m[2])}</span><div><div class="val huge" data-t="change">${figure(m[1])}</div><div class="p">${esc(t.label)}</div></div></div>`;
}
// one subject with one latest figure: that figure leads the answer, large, and its change gets the signal card
function headline(a) {
  const [t, ...more] = a.tiles || [];
  return t && /^\S+(?: pp)? .+$/.test(t.change || "") && more.every((x) => /^Average growth/.test(x.label)) ? t : null;
}

// The panel and the cards: the first card beside the panel, the rest in a row under it.
export function bento({ panel, cards = [], source = null }) {
  const all = source ? [...cards, (i) => sourceCard(source, i)] : cards;
  const beside = !panel ? 0 : all.length <= 2 ? all.length : Math.max(1, all.length - 3), html = all.map((c, i) => c(i + 1));
  const inner = !panel ? "" : typeof panel === "string" ? panel
    : `<div class="panel plain"><div class="cap"><span>${esc(panel.caption)}</span><span class="tag">${esc(panel.tag)}</span></div>${barsHtml(panel.bars, `${panel.caption}: ${panel.bars.map((b) => b.join(" ")).join(", ")}`)}</div>`;
  return `<div class="bento${beside ? "" : " wide"}">${inner}${beside ? `<div class="side">${html.slice(0, beside).join("")}</div>` : ""}</div>${
    html.length > beside ? `<div class="under n${html.length - beside}">${html.slice(beside).join("")}</div>` : ""}`;
}

const NUMERIC = /^[-+−]?(?:[A-Z]{3}\s)?[-+−]?[\d.,]+(?:\s?(?:%|bn|m|k|tn|x|pp))?(?:\s.*)?$/;
function cell(v, col) {
  if (Array.isArray(v)) {                                  // the 5-year trend: a sparkline
    const nums = v.map(Number).filter((x) => Number.isFinite(x));
    if (nums.length < 2) return `<td></td>`;
    const lo = Math.min(...nums), hi = Math.max(...nums), span = hi - lo || 1;
    const pts = nums.map((x, i) => `${(2 + i * 80 / (nums.length - 1)).toFixed(1)},${(21 - (x - lo) / span * 18).toFixed(1)}`).join(" ");
    return `<td><svg class="spark" viewBox="0 0 84 24" role="img" aria-label="Five-year trend"><polyline points="${pts}"/></svg></td>`;
  }
  if (col === "Link" && web(v)) return `<td><a href="${web(v)}" target="_blank" rel="noopener">Open ↗</a></td>`;
  if (v === null || v === undefined) return "<td></td>";
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return `<td class="num">${day(v)}</td>`;     // dates as people write them
  const s = String(v), num = typeof v === "number" || (NUMERIC.test(s) && /\d/.test(s) && s.length < 32);
  return `<td${num ? ' class="num"' : ""}>${esc(s)}</td>`;
}
function table(t) {
  const numCol = t.columns.map((c, k) => t.rows.length && t.rows.every((r) => r[k] === null || typeof r[k] === "number" || (NUMERIC.test(String(r[k])) && /\d/.test(String(r[k])))));
  return `<div class="tbl-wrap" tabindex="0" role="region" aria-label="Table"><table class="data"><thead><tr>${t.columns.map((c, k) => `<th scope="col"${numCol[k] ? ' class="num"' : ""}>${esc(c)}</th>`).join("")}</tr></thead>
    <tbody>${t.rows.map((r) => `<tr>${r.map((v, k) => cell(v, t.columns[k])).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function sources(list) {
  const row = (s) => `<div class="src"><span class="what">${esc(s.company)} · ${esc(reportName(s))}</span>
    <span class="when">${!s.period_end ? `Release of ${day(s.filed)}` : `${yearEnd(s) ? `Year to ${day(yearEnd(s))} · f` : "F"}iled ${day(s.filed)}`}</span>
    ${web(s.url) ? `<a href="${web(s.url)}" target="_blank" rel="noopener">Open report ↗</a>` : ""}</div>`;
  const sorted = [...list].sort((a, b) => String(b.period_end).localeCompare(String(a.period_end)));
  const first = sorted.slice(0, 5), rest = sorted.slice(5);
  return `<div class="sources">${first.map(row).join("")}${rest.length ? `<div class="rest" hidden>${rest.map(row).join("")}</div><button class="more" type="button">Show all ${sorted.length}</button>` : ""}</div>`;
}

// plotly.js is fetched once, the first time an answer has a chart
let plotly = null;
function loadPlotly() {
  plotly ??= new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "/assets/vendor/plotly-basic.min.js"; s.onload = () => ok(window.Plotly); s.onerror = () => { s.remove(); plotly = null; fail(new Error("chart file")); };      // asked for again next time
    document.head.append(s);
  });
  return plotly;
}
// the chart arrives: bars grow from the zero line one after another, lines draw themselves, the rest fades in. Only
// the first frames are animated, so what Plotly drew is always what stays.
function grow(box) {
  if (still() || !box.animate) return;
  const ease = "cubic-bezier(.2,.8,.2,1)";
  box.querySelectorAll(".barlayer .trace").forEach((tr) => {
    const across = tr.__data__?.[0]?.trace?.orientation === "h", pts = [...tr.querySelectorAll(".point")];
    const step = Math.min(80, 640 / (pts.length || 1));
    pts.forEach((pt, i) => {
      const bar = pt.querySelector("path"), minus = Number(pt.__data__?.s) < 0, timing = { duration: 800, delay: 120 + i * step, easing: ease, fill: "backwards" };
      if (!bar) return;
      bar.style.transformBox = "fill-box";
      bar.style.transformOrigin = across ? (minus ? "100% 50%" : "0% 50%") : (minus ? "50% 0%" : "50% 100%");
      bar.animate([{ transform: across ? "scaleX(0)" : "scaleY(0)" }, { transform: "none" }], timing);
      pt.querySelectorAll("text").forEach((t) => t.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 520 + i * step, fill: "backwards" }));
    });
  });
  box.querySelectorAll(".scatterlayer .js-line").forEach((line) => {
    const dashed = !/^(none|0px)?$/.test(line.style.strokeDasharray || ""), len = line.getTotalLength?.() || 0;
    if (dashed || !len) line.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900 });
    else line.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: 1100, delay: 120, easing: ease, fill: "backwards" });
  });
  box.querySelectorAll(".scatterlayer .js-fill").forEach((f) => f.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: 600, fill: "backwards" }));
  box.querySelectorAll(".scatterlayer .points, .scatterlayer .text").forEach((g) => {
    const pts = [...g.children], step = Math.min(90, 800 / (pts.length || 1));
    pts.forEach((p, i) => p.animate([{ opacity: 0 }, { opacity: getComputedStyle(p).opacity }], { duration: 360, delay: 160 + i * step, fill: "backwards" }));
  });
}
// years along the bottom: where they would run into each other (a phone), every second or third, counted back from the
// latest so that one always shows
function spaceYears(layout, data, width) {
  Object.keys(layout).filter((k) => /^xaxis\d*$/.test(k) && layout[k].type === "category").forEach((k) => {
    const ref = k.replace("axis", ""), years = [...new Set(data.filter((t) => (t.xaxis || "x") === ref).flatMap((t) => t.x || []).map(String))];
    if (years.length < 2 || !years.every((y) => /^\d{4}$/.test(y))) return;
    years.sort();
    const step = Math.ceil(years.length * 36 / Math.max(80, width - 90));
    if (step > 1) layout[k] = { ...layout[k], tickmode: "array", tickvals: years.filter((_, i) => (years.length - 1 - i) % step === 0) };
  });
}
// company names beside horizontal bars take two lines where the chart is narrow, so none is cut at the edge
function wrapNames(layout, width) {
  const y = layout.yaxis;
  if (width >= 340 || y?.type !== "category" || !Array.isArray(y.ticktext)) return;
  y.ticktext = y.ticktext.map((name) => {
    const lines = [""];
    String(name).replace(/<br>/g, " ").split(" ").forEach((word) => {
      const last = lines[lines.length - 1];
      if (last && last.length + word.length >= 14) lines.push(word); else lines[lines.length - 1] = last ? `${last} ${word}` : word;
    });
    return lines.length > 2 ? `${lines[0]}<br>${lines[1]}…` : lines.join("<br>");
  });
}
// the chart's layout for the width it has now
function layoutFor(box, fig) {
  const layout = structuredClone(fig.layout || {});
  // the title is shown above the chart as page text (it wraps on a phone); the chart keeps the room a legend over
  // the plot needs, and its right margin for values beyond the bars (stress-tested in the app, 2026-12-15)
  const legendTop = layout.legend && Number(layout.legend.y) > 1;
  if (layout.title) layout.title = { text: "" };
  layout.margin = { ...(layout.margin || {}), t: legendTop ? Math.max(40, (layout.margin?.t || 56) - 36) : 16 };
  layout.paper_bgcolor = "rgba(0,0,0,0)"; layout.plot_bgcolor = "rgba(0,0,0,0)";
  layout.autosize = false; layout.width = box.clientWidth;
  layout.height = innerWidth < 560 ? Math.min(layout.height || 420, 340) : layout.height || 420;
  spaceYears(layout, fig.data, box.clientWidth);
  wrapNames(layout, box.clientWidth);
  return layout;
}
async function drawChart(box, fig, enter, before, onPoint) {
  const P = await loadPlotly();
  let width = 0;
  const draw = async () => {
    width = box.clientWidth;
    const layout = layoutFor(box, fig);
    P.purge(box); box.innerHTML = "";
    box.style.height = `${layout.height}px`; box.style.minHeight = "0";  // the card keeps its height while the chart is laid out again
    await P.newPlot(box, structuredClone(fig.data), layout, { displayModeBar: false, responsive: false, scrollZoom: false });
    if (onPoint) box.on("plotly_click", onPoint);
  };
  await draw();
  if (enter && !morph(before, box)) grow(box);
  // a phone turned, a window resized, a tab opened again: laid out from the start for the new width (Plotly's own resize
  // keeps the old height and margins, so a turned phone lost the chart or had the legend over it)
  let soon = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(soon);
    soon = requestAnimationFrame(() => { if (box.isConnected && box.clientWidth && box.clientWidth !== width) draw().catch(() => {}); });
  }).observe(box);
}

// yearly amounts of one company, few enough to stand side by side: bars with their figures, as in the worked example
function yearBars(a) {
  const t = a.chart?.data?.[0];
  if (a.template !== "metric_trend" || a.chart.data.length !== 1 || !Array.isArray(t.x) || !Array.isArray(t.y)) return null;
  const pts = t.x.map((x, k) => [String(x), t.y[k]]);
  return pts.length > 1 && pts.length <= (innerWidth < 560 ? 6 : 10) && pts.every(([x, v]) => /^\d{4}$/.test(x) && Number.isFinite(v) && v > 0) ? pts : null;
}
const newest = (list) => [...(list || [])].sort((x, y) => `${y.period_end || ""}${y.filed || ""}`.localeCompare(`${x.period_end || ""}${x.filed || ""}`))[0] || null;

function answerBlock(a, i, many, note) {
  const panes = [];
  const order = a.lead === "chart" ? ["chart", "table"] : ["table", "chart"];
  order.forEach((k) => { if (k === "chart" && a.chart) panes.push("chart"); if (k === "table" && a.table?.rows?.length) panes.push("table"); });
  if (a.sources?.length) panes.push("sources");
  const label = { chart: "Chart", table: "Table", sources: "Sources" };
  const id = `a${Math.random().toString(36).slice(2, 8)}`, title = a.chart_title || a.title, lead = headline(a), bars = yearBars(a);
  const cap = lead ? (bars ? caption(a.chart.layout?.yaxis?.title?.text) || title : title) : `${analysis(a)[0].toUpperCase()}${analysis(a).slice(1)}`;
  const panel = panes.length ? `<div class="panel">
      <div class="tabs"><span class="ctitle">${esc(cap)}</span>
        <div class="tablist" role="tablist" aria-label="Show">${panes.map((p, k) => `<button type="button" role="tab" id="${id}-${p}-t" aria-controls="${id}-${p}" aria-selected="${k === 0}" tabindex="${k === 0 ? 0 : -1}" data-pane="${p}">${label[p]}</button>`).join("")}</div></div>
      ${panes.map((p, k) => `<div class="tabpane" role="tabpanel" id="${id}-${p}" aria-labelledby="${id}-${p}-t" data-pane="${p}"${k === 0 ? "" : " hidden"}>${
        p === "chart" ? (bars ? barsHtml(bars, `${title}: ${bars.map((b) => b.join(" ")).join(", ")}`)
          : `<div class="folio-chart" role="img" aria-label="${esc(title)}"><div class="chart-wait">Drawing the chart…</div></div>`)
        : p === "table" ? table(a.table) : sources(a.sources)}</div>`).join("")}
    </div>` : "";
  const measure = a.template === "ratio_trend" ? title.split(",")[0] : "", year = lead && /, (\d{4})$/.exec(lead.label)?.[1];
  const tiles = a.tiles || [], cards = lead
    ? [changeCard(lead), ...(share(lead, a) === null ? [] : [tileCard({ ...lead, change: "", label: measure && year ? `${measure}, ${year}` : lead.label }, a)]), ...tiles.slice(1).map((t) => tileCard(t, a))]
    : tiles.map((t, k) => tileCard(t, a, k === 0));
  return `<div class="answer" data-i="${i}">
    <div class="lede"><h2 class="${lead ? "fig" : ""}">${lead ? `<span class="val" data-t="0">${figure(lead.value)}</span><br>${esc(a.template === "metric_trend" ? `${a.title.split(":")[0]}, ${lead.label.replace(/^./, (c) => c.toLowerCase()).replace(/, (\d{4})$/, " $1")}` : measure && year ? `${lead.label.slice(0, -6)}, ${measure.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())} ${year}` : lead.label)}` : esc(title)}</h2>${note}</div>
    ${bento({ panel, cards, source: cards.length ? newest(a.sources) : null })}
    ${a.notes?.length ? `<div class="notes">${a.notes.map((n) => `<span>${esc(n)}</span>`).join("")}</div>` : ""}
  </div>`;
}

// ---- every figure that came from a report opens it (trace.js) ----
function traceFigures(box, a) {
  const t = tracer(a), [lead] = a.tiles || [];
  box.querySelectorAll(".val[data-t]").forEach((v) => traceable(v, box, v.dataset.t === "change" ? t.change(lead) : t.tile(a.tiles[Number(v.dataset.t)])));
  box.querySelectorAll(".tabpane .bars .b").forEach((b) => traceable(b, box, t.mark("", b.querySelector("em").textContent, "")));
  box.querySelectorAll(".tabpane[data-pane=table] tbody tr").forEach((tr, i) => [...tr.cells].forEach((td, k) => td.classList.contains("num") && traceable(td, box, t.cell(i, k), { focus: false })));
  if (box.querySelector(".tr")) box.querySelector(".lede").insertAdjacentHTML("afterend", '<p class="trace-hint">Select a figure to see the report it comes from</p>');
}
// a point of a Plotly chart: the same, from where it was pressed
function pointOpener(el, a, i) {
  const t = tracer(a);
  return ({ points, event }) => {
    const p = points?.[0]; if (!p) return;
    const across = p.data.orientation === "h", what = t.mark(p.data.name || "", across ? "" : p.x, across ? p.y : "", (across ? p.xaxis : p.yaxis)?.title?.text || "");
    if (what) openTrace(el.querySelector(`.answer[data-i="${i}"]`), { left: event.clientX, top: event.clientY, width: 0, height: 0 }, { ...what, value: what.value || String(across ? p.x : p.y) });
  };
}

// The path a question took through Folio, as the flow on the home page draws it.
export function pathOf(reply) {
  if (reply.kind === "ask_back") return { name: "clarification", path: ["question", "names", "router", "askback"] };
  const a = reply.answers?.[0];
  if (reply.kind !== "answer" || !a) return { name: "outside coverage", path: ["question", "names", "router", "decline"] };
  const n = (reply.lanes || []).reduce((s, x) => s + x, 0), known = ANALYSES[a.template];
  return { name: [known ? `standard analysis: ${known}` : "custom query", n ? `${n} report${n === 1 ? "" : "s"} read` : ""].filter(Boolean).join(" · "),
    path: ["question", "names", "router", known ? "template" : "sql", "checked", "answer"] };
}

// What Folio did, said before the answer: the analysis, the reports it read, how long it took, and the latest source.
function saidHtml(reply, path) {
  const n = (reply.lanes || []).reduce((s, x) => s + x, 0), answers = reply.answers, from = [];
  if (n) from.push(`${n} annual report${n === 1 ? "" : "s"} (${LANES.filter((_, k) => reply.lanes[k]).join(", ")})`);
  (reply.other_sources || []).forEach((o) => from.push(o === "prices" ? "month-end share prices (Yahoo Finance)" : esc(o)));
  const cur = /\b(EUR|USD|GBP|CHF|SEK|DKK|NOK|PLN|JPY|KRW)\b/.exec(answers.map((a) => `${a.title} ${a.chart_title} ${(a.tiles || []).map((t) => t.value).join(" ")} ${a.table?.columns?.join(" ")}`).join(" "))?.[1];
  const line = [from.join(", ") + (cur ? `${from.length ? ", f" : "F"}igures in ${cur}` : ""), reply.saved ? `saved ${day(reply.saved)}` : `${Number(reply.seconds || 0).toFixed(1)} s`].filter(Boolean).join("&nbsp;· ");
  const src = n ? newest(answers.flatMap((a) => a.sources || []).filter((x) => x.period_end)) : null;
  const button = reply.share ? `<button type="button" class="share" data-share="${esc(reply.share)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 10V2.5M5 5l3-3 3 3M3.5 8.5v4a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Share</span></button>${pinHtml(reply.share)}` : `<span class="pl plain">Not saved: no link to share</span>`,
    way = path ? `<button type="button" class="share way">See its path</button>` : "";
  return `<div class="said">${AVATAR}<div class="bubble">Analysis ${answers.map((a) => `<b>${analysis(a)}</b>`).join(" and ")}<span class="wide"> · ${esc(answers.map((a) => a.title).join(" · "))}</span><br>${line}</div></div>
    <div class="proof"><span class="pl ok">Figures verified</span>${src ? `<span class="pl gold"><span class="wide">${esc(reportName(src))} ·&nbsp;</span>filed ${day(src.filed)}</span>` : ""}${button}${way}</div>`;
}

// Share: the phone's own share sheet, else the link copied; when neither is allowed the link itself is shown
export async function shareLink(button, title, url) {
  const label = button.querySelector("span"), was = label.textContent;
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ title, url }); return; } catch (e) { if (e?.name === "AbortError") return; }
  }
  try {
    await navigator.clipboard.writeText(url);
    label.textContent = "Link copied";
    globalThis.window?.track?.("share link copied");
    setTimeout(() => { label.textContent = was; }, 2400);
  } catch {
    const a = document.createElement("a");
    a.className = "share-link"; a.href = url; a.textContent = url.replace(/^https?:\/\//, "");
    button.replaceWith(a); a.focus();
  }
}

// ---- another currency ----
// does the answer show amounts in this currency (its figures, its table, its titles)?
export const inCurrency = (el, code) => new RegExp(`\\b${code}\\b`).test([...el.querySelectorAll(".val, .ctitle, .lede h2, table")].map((x) => x.textContent).join(" "));
// the old figures blur away, before render(..., { swap: true }) brings the new ones out of the same blur
export async function swapOut(el) {
  if (still()) return;
  el.classList.add("swap-out");
  await new Promise((ok) => setTimeout(ok, 240));
  el.classList.remove("swap-out");
}

// One reply into `el`. onAsk(question) sends a chip's question. Returns the reply's lanes for the ribbon.
// before: the shape of the chart a follow-up continues from (morph.js). onPath: shows how the question was answered.
// swap: the same answer in another currency: the page keeps its place and its open tabs, and the figures come out of a blur.
export function render(el, reply, { onAsk, onPath, last = true, swap = false, before = null } = {}) {
  const open = swap ? [...el.querySelectorAll(".panel")].map((p) => p.querySelector("[aria-selected=true]")?.dataset.pane) : [];
  el.classList.toggle("swapped", swap);
  if (swap) el.style.minHeight = `${el.offsetHeight}px`;            // no jump while the chart is drawn again
  if (reply.kind === "busy") {
    el.innerHTML = `<div class="said">${AVATAR}<div class="bubble">${esc(reply.text)}</div></div>`;
    return;
  }
  const answers = reply.kind === "answer" ? reply.answers || [] : [];
  let chips = "";
  if (last && reply.kind === "ask_back" && reply.options?.length) {
    const opts = reply.yes_no && reply.options.length === 1 ? [[`Yes, ${reply.options[0]}`, reply.options[0]], [NO_OTHER, NO_OTHER]]
      : reply.options.map((o) => [o, o]);
    chips = `<div class="chips">${opts.map(([label, q], k) => `<button type="button" class="chip${k === 0 && reply.yes_no ? " primary" : ""}" style="--d:${(k * 0.05).toFixed(2)}s" data-q="${esc(q)}">${esc(label)}</button>`).join("")}</div>`;
  } else if (last && (answers.length || reply.kind === "decline") && reply.follow_ups?.length) {
    chips = `<div class="chips"><span class="lead-in">ASK NEXT</span>${reply.follow_ups.map((q, k) => `<button type="button" class="chip" style="--d:${(0.4 + k * 0.05).toFixed(2)}s" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>`;
  }
  const note = `<div class="note">${noteHtml(reply.text)}</div>`, many = answers.length > 1;
  el.innerHTML = !answers.length ? `<div class="said">${AVATAR}<div class="bubble">${note}</div></div>${chips}`
    : `${saidHtml(reply, onPath)}${many ? note : ""}${answers.map((a, i) => answerBlock(a, i, many, many ? "" : note)).join("")}${chips}`;
  typeIn(el.querySelector(".note"));
  if (!swap) countNumbers(el);
  // charts: draw the visible ones now, the others when their tab opens
  answers.forEach((a, i) => {
    const box = el.querySelector(`.answer[data-i="${i}"] .folio-chart`);
    if (!box) return;
    const pane = box.closest(".tabpane");
    const draw = () => { if (!box.dataset.drawn) { box.dataset.drawn = "1"; drawChart(box, a.chart, !swap, i === 0 ? before : null, pointOpener(el, a, i)).catch(() => {
      box.innerHTML = `<div class="chart-wait"><p>The chart could not be drawn.${a.table?.rows?.length ? " The table has the same figures." : ""}</p><button type="button" class="share">Try again</button></div>`;
      box.querySelector("button").addEventListener("click", () => { delete box.dataset.drawn; box.innerHTML = '<div class="chart-wait">Drawing the chart…</div>'; draw(); });
    }); } };
    if (!pane.hidden) draw(); else pane.addEventListener("folio:shown", draw, { once: true });
  });
  // tabs (arrow keys move between them, as tabs do)
  el.querySelectorAll(".tablist").forEach((list) => {
    const tabs = [...list.querySelectorAll("[role=tab]")], panel = list.closest(".panel");
    const pick = (t) => {
      tabs.forEach((x) => { const on = x === t; x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; });
      panel.querySelectorAll(".tabpane").forEach((p) => { const on = p.dataset.pane === t.dataset.pane; p.hidden = !on; if (on) p.dispatchEvent(new Event("folio:shown")); });
    };
    tabs.forEach((t, k) => {
      t.addEventListener("click", () => pick(t));
      t.addEventListener("keydown", (e) => {
        const to = { ArrowRight: k + 1, ArrowLeft: k - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (to !== undefined) { e.preventDefault(); const n = tabs[(to + tabs.length) % tabs.length]; n.focus(); pick(n); }
      });
    });
  });
  if (swap) {
    el.querySelectorAll(".panel").forEach((p, i) => { if (open[i]) p.querySelector(`[role=tab][data-pane="${open[i]}"]`)?.click(); });
    setTimeout(() => { el.style.minHeight = ""; }, 900);
  }
  answers.forEach((a, i) => traceFigures(el.querySelector(`.answer[data-i="${i}"]`), a));
  if (before) { const bars = el.querySelector('.answer[data-i="0"] .tabpane:not([hidden]) .bars'); if (bars) morph(before, bars); }
  el.querySelector("[data-share]")?.addEventListener("click", (e) => shareLink(e.currentTarget, answers[0].title, `${location.origin}/a/${e.currentTarget.dataset.share}`));
  el.querySelector(".way")?.addEventListener("click", () => onPath());
  bindPin(el);
  el.querySelectorAll(".more").forEach((b) => b.addEventListener("click", () => { b.previousElementSibling.hidden = false; b.remove(); }));
  el.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => {
    el.querySelectorAll(".chips").forEach((c) => c.remove());       // the choice is made: the chips go
    onAsk?.(b.dataset.q);
  }));
}
