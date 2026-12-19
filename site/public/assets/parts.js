// The pieces the stage, the answers and the worked example share: the reading lanes, the rising bars, the figures with
// their small units, the ring and the source card.
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// a link to a report or source: a web address, or no link at all
export const web = (u) => (/^https?:\/\//i.test(String(u ?? "")) ? esc(u) : "");
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function day(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : esc(iso);
}

// ---- the lanes: one per source, dots running while filings are read; gold dots only where a report was read ----
export const LANES = ["SEC", "ESEF", "EDINET", "OpenDART"];
export function lanesHtml(from = null) {
  return `<div class="lanes" aria-hidden="true">${LANES.map((name, li) => {
    const half = Array.from({ length: 63 }, (_, i) => {
      const g = i % 9 === 3, size = g ? 9 : 5 + ((i * 7 + li) % 3);
      return `<i class="${g ? "g" : (i + li) % 5 === 0 ? "b" : ""}" style="width:${size}px;height:${size}px${g ? `;animation-delay:${((i % 6) * .25).toFixed(2)}s` : ""}"></i>`;
    }).join("");
    return `<div class="lane-row${from?.[li] ? " read" : ""}"><span>${name}</span><div class="lane-mask"><div class="lane" style="animation-duration:${26 + li * 8}s">${half}${half}</div></div></div>`;
  }).join("")}</div>`;
}
// the reading is done: the lanes the answer was read from light up, the others step back
export const settle = (el, lanes) => el.querySelectorAll(".lane-row").forEach((row, i) => { row.classList.toggle("read", lanes?.[i] > 0); row.classList.toggle("off", !(lanes?.[i] > 0)); });

// ---- bars that rise one after another; heights are the figures themselves, from zero ----
export function barsHtml(points, label) {
  const top = Math.max(...points.map((p) => p[1])), dec = top < 10 ? 2 : top < 1000 ? 1 : 0;
  return `<div class="bars" role="img" aria-label="${esc(label)}">${points.map(([name, v], i) =>
    `<span class="b${i === points.length - 1 ? " now" : ""}" style="--h:${(v / top).toFixed(4)};--i:${i}"><i>${v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}</i><u></u><em>${esc(name)}</em></span>`).join("")}</div>`;
}

// a ranking: rows as long as their figures, the first in blue
export function rowsHtml(points) {
  const top = Math.max(...points.map((p) => p[1]));
  return `<div class="ranks">${points.map(([name, v], i) => `<span class="rk${i ? "" : " now"}" style="--w:${(v / top).toFixed(4)};--i:${i}"><em>${esc(name)}</em><u></u><i>${v.toLocaleString("en-US", { minimumFractionDigits: top < 100 ? 1 : 0, maximumFractionDigits: top < 100 ? 1 : 0 })}</i></span>`).join("")}</div>`;
}
// one or more lines over time, drawn from the left; each ends in its name and latest figure
export function linesHtml(lines, show) {
  const ys = lines.flatMap(([, p]) => p.map((q) => q[1])), lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo) * .08 || 1;
  const y = (v) => ((hi + pad - v) / (hi - lo + 2 * pad) * 100).toFixed(2), span = lines[0][1];
  return `<div class="lines"><div class="plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lo < 0 && hi > 0 ? `<path class="zero" d="M0 ${y(0)}H100"/>` : ""}${
    lines.map(([, p], k) => `<path class="${k === lines.length - 1 ? "now" : ""}" d="${p.map((q, i) => `${i ? "L" : "M"}${(i / (p.length - 1) * 100).toFixed(2)} ${y(q[1])}`).join("")}"/>`).join("")}</svg>${
    lines.map(([name, p], k) => `<span class="end${k === lines.length - 1 ? " now" : ""}" style="top:${y(p.at(-1)[1])}%"><b></b>${lines.length > 1 ? `${esc(name)} ` : ""}${show(p.at(-1)[1])}</span>`).join("")}</div>
    <div class="ax"><em>${esc(span[0][0].slice(0, 4))}</em><em>${esc(span.at(-1)[0].slice(0, 4))}</em></div></div>`;
}

// ---- a figure: the number large, its currency and unit small ("EUR 32.7 bn") ----
export function figure(value) {
  const m = /^([A-Z]{3}\s)?([+\-−]?[\d.,]+%?)(\s?(?:bn|tn|m|k|pp|x))?$/.exec(String(value));
  return m ? `${m[1] ? `<small>${m[1].trim()} </small>` : ""}<span class="num">${m[2]}</span>${m[3] ? `<small> ${m[3].trim()}</small>` : ""}` : `<span class="num">${esc(value)}</span>`;
}
// a number counts up, keeping what surrounds it ("+15.6%", "2 of 6")
export function countUp(el) {
  const text = el.textContent, m = /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/.exec(text);
  if (!m || still()) return;
  const raw = m[1], to = Number(raw.replace(/,/g, "")), dec = (raw.split(".")[1] || "").length;
  const pre = text.slice(0, m.index), post = text.slice(m.index + raw.length), t0 = performance.now();
  const fmt = (v) => raw.includes(",") ? v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec);
  const step = (t) => {
    if (!el.isConnected) return;
    const x = Math.min(1, Math.max(0, (t - t0) / 1400)), e = 1 - Math.pow(1 - x, 3);
    el.textContent = x < 1 ? pre + fmt(to * e) + post : text;
    if (x < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---- the cards ----
export function ringHtml(percent) {
  return `<svg class="ring" viewBox="0 0 96 96" aria-hidden="true" style="--p:${(100 - percent).toFixed(1)}"><circle cx="48" cy="48" r="40"/><circle class="fill" cx="48" cy="48" r="40" pathLength="100" transform="rotate(-90 48 48)"/></svg>`;
}
// what a report is called on a pill or a card
export const reportName = (s) => {
  const year = s.years?.at(-1) || (/annual report/i.test(s.report) ? String(s.period_end || "").slice(0, 4) : "");
  return `${/annual report/i.test(s.report) ? "Annual report" : s.report}${year ? ` ${year}` : ""}`;
};
// The end of a report's fiscal year. An SEC filing without it only has the date on its cover, which is not that: said
// as nothing.
export const yearEnd = (s) => s.year_end || (/annual report/i.test(s.report) ? s.period_end : null);
export function sourceCard(s, i) {
  const filing = Boolean(s.period_end);
  return `<div class="card paper" style="--i:${i}"><span class="k">${filing ? "Latest filing · source" : "Source"}</span>
    <div><div class="t">${esc(reportName(s))}<br>${esc(s.company)}</div>
    <div class="p">${filing ? `${yearEnd(s) ? `Year to ${day(yearEnd(s))} · f` : "F"}iled ${day(s.filed)}` : `Release of ${day(s.filed)}`}</div>
    ${web(s.url) ? `<a href="${web(s.url)}" target="_blank" rel="noopener">Open ${filing ? "report" : "source"} ↗</a>` : ""}</div></div>`;
}
export const AVATAR = '<span class="ava" aria-hidden="true"><i></i></span>';
