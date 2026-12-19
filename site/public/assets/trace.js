// Trace a figure: press a number and a gold line runs to the report it was read from.
//
// The service says which fiscal years each report supplied (`years`), so a year's figure leads to the report it was
// read from. An answer saved before that has only dates, and a later report can restate an earlier year; there the
// report is named only where the dates prove it, and otherwise the candidates are shown and said to be candidates.
import { day, esc, reportName, still, web, yearEnd } from "./parts.js";

const list = (x) => [...new Set(x)];
const newestFirst = (a, b) => `${b.period_end}${b.filed}`.localeCompare(`${a.period_end}${a.filed}`);

// The reports of `company` behind its figure for fiscal `year` (null: the only year there is): {sources, sure} or null.
// `years`: every fiscal year the answer holds for the company.
export function reportsFor(sources, company, year, years) {
  const own = sources.filter((s) => s.company === company && s.period_end);
  if (!own.length) return null;
  if (!year) return list(own.map((s) => s.period_end)).length === 1 ? { sources: own.slice(0, 2), sure: true } : null;
  if (own.every((s) => s.years?.length)) {
    const of = own.filter((s) => s.years.includes(Number(year)));
    return of.length ? { sources: of.sort(newestFirst).slice(0, 3), sure: true } : null;
  }
  // Every report is as late as the years it holds. So when the reports end in exactly the years shown, each year can
  // only be from its own report; and when one report alone is late enough, it is that one.
  const ends = (s) => Number(s.period_end.slice(0, 4)), want = list(years.map(Number)).sort().join();
  if (list(own.map(ends)).sort().join() === want) return { sources: own.filter((s) => ends(s) === Number(year)).sort(newestFirst).slice(0, 2), sure: true };
  const able = own.filter((s) => ends(s) >= Number(year)).sort(newestFirst);
  if (!able.length) return null;
  return able.length === 1 ? { sources: able, sure: true } : { sources: able.slice(-3), sure: false };
}

const NOT_FIGURES = /^(rank|fiscal year|year|date|area|company|notes|link|as reported|)$/i;
const FROM_PRICES = /\b(close|market value|price date)\b/i;           // share prices alone: no report to show
const WITH_PRICES = /price to|p\/e|p\/b|p\/s|dividend yield/i;        // a report's figure against a share price

// What can be traced in one answer: each function gives {label, found: {sources, sure}, filed, priced} or null.
export function tracer(a) {
  const sources = a.sources || [], companies = list(sources.filter((s) => s.period_end).map((s) => s.company));
  const cols = a.table?.columns || [], rows = a.table?.rows || [], at = (re) => cols.findIndex((c) => re.test(c));
  const coCol = at(/^company$/i) >= 0 ? at(/^company$/i) : cols[0] === "" ? 0 : -1, yearCol = at(/^fiscal year$/i), areaCol = at(/^area$/i), filedCol = at(/^as reported$/i);
  const only = companies.length === 1 ? companies[0] : null;
  const yearsOf = (co) => yearCol < 0 ? [] : rows.filter((r) => coCol < 0 || r[coCol] === co).map((r) => String(r[yearCol]));
  const single = a.params?.year ? String(a.params.year) : null;

  // an economic series has one source for every year: the release it was read from
  const release = (area) => {
    const s = sources.filter((x) => !x.period_end && (!area || String(x.company).split(", ").includes(area)));
    return s.length ? { sources: s.slice(0, 2), sure: true } : null;
  };
  function find(co, years, area) {
    if (!co) return area ? release(area) : null;
    const parts = years.map((y) => reportsFor(sources, co, y || single, yearsOf(co).length ? yearsOf(co) : [y || single]));
    if (parts.some((p) => !p)) return null;
    return { sources: [...new Map(parts.flatMap((p) => p.sources).map((s) => [`${s.url}${s.period_end}${s.report}`, s])).values()], sure: parts.every((p) => p.sure) };
  }
  const about = (label, found, more = {}) => (found ? { label, found, priced: WITH_PRICES.test(label), ...more } : null);
  // the amount as the report states it, where the table holds it beside the converted one
  const asFiled = (r, k) => (filedCol === k + 1 && r[filedCol] && r[filedCol] !== r[k] ? r[filedCol] : "");
  const filedFor = (co, year, value) => {
    const r = filedCol < 1 ? null : rows.find((x) => (coCol < 0 || x[coCol] === co) && String(x[yearCol]) === String(year) && x[filedCol - 1] === value);
    return r ? asFiled(r, filedCol - 1) : "";
  };

  // "Revenue, 2025", "Shell plc, 2024", "Average growth, 2021-2025", "Eurobank S.A.", "Greece, 2025"
  const read = (label) => {
    const m = /^(.*), (\d{4})(?:-(\d{4}))?$/.exec(label), name = m ? m[1] : label;
    const co = companies.includes(name) ? name : m && only && !/median|rank/i.test(name) ? only : null;
    return { co, area: co ? null : name, years: m ? (m[3] ? [m[2], m[3]] : [m[2]]) : [null] };
  };
  // the value a chart mark stands for, as the table writes it
  const shown = (co, year, series) => {
    const r = rows.find((x) => (coCol < 0 || x[coCol] === co) && (yearCol < 0 || String(x[yearCol]) === String(year)));
    const able = cols.map((c, k) => k).filter((k) => r && !NOT_FIGURES.test(cols[k]) && typeof r[k] === "string" && /\d/.test(r[k]));
    const k = able.find((x) => series && cols[x].startsWith(series)) ?? able[0];
    return k === undefined ? {} : { value: r[k], filed: asFiled(r, k) };
  };
  return {
    tile(t) {
      const { co, area, years } = read(t.label);
      return about(t.label, find(co, years, area), { filed: co && years.length === 1 ? filedFor(co, years[0], t.value) : "" });
    },
    change(t) {
      const { co, area, years } = read(t.label), base = /(?:on|since) (\d{4})$/.exec(t.change || "")?.[1];
      return base ? about(`${t.label}, against ${base}`, find(co, [base, years.at(-1)], area)) : null;
    },
    cell(i, k) {
      const r = rows[i], col = cols[k];
      if (!r || r[k] === null || NOT_FIGURES.test(col) || FROM_PRICES.test(col) || Array.isArray(r[k]) || !/\d/.test(String(r[k]))) return null;
      const area = areaCol >= 0 ? r[areaCol] : null, co = area ? null : coCol >= 0 ? r[coCol] : only, year = yearCol >= 0 ? String(r[yearCol]) : null;
      const who = area || (coCol >= 0 ? co : ""), when = year || (area ? r[at(/^year$/i)] : single);
      return about([who, col.replace(/ \(([A-Z]{3})\)$/, ""), when].filter(Boolean).join(", "), find(companies.includes(co) ? co : null, [year], area), { filed: asFiled(r, k) });
    },
    // a bar or a point of the chart: its series and its place along the axis
    mark(series, x, across, axis = "") {
      if (FROM_PRICES.test(axis) || /^price_history$/.test(a.template)) return null;
      const year = /^(?:19|20)\d\d(?=-|$)/.exec(String(x))?.[0] || null;
      const co = [across, series].find((n) => companies.includes(n)) || (year && only);
      if (!co) return release(series) ? about(`${series}, ${year}`, release(series)) : null;
      const measure = series && series !== co ? series.replace(/ \([A-Z]{3}\)$/, "") : "";
      return about([co, measure, year || single].filter(Boolean).join(", "), find(co, [year]), shown(co, year, series));
    },
  };
}

// ---- the line and the card ----
let shut = null;
export function closeTrace() { shut?.(); }
// anchor: the figure's box, or its element. host: what the card is placed in. what: {label, value, found, filed, priced}
export function openTrace(host, anchor, what, from = null) {
  closeTrace();
  const { sources, sure } = what.found, filing = sources.some((s) => s.period_end);
  const head = !filing ? "Read from" : !sure ? "Read from one of these reports" : sources.length > 1 ? "Calculated from these reports" : "Read from";
  const card = document.createElement("div");
  card.className = "proofcard"; card.setAttribute("role", "dialog"); card.setAttribute("aria-label", `Source of ${what.label}`);
  card.innerHTML = `<button type="button" class="x" aria-label="Close">×</button>
    <div class="v">${esc(what.value)}</div><div class="l">${esc(what.label)}</div>
    ${what.filed ? `<div class="l mono">As reported: ${esc(what.filed)}</div>` : ""}
    <div class="h">${head}</div>
    ${sources.slice(0, 4).map((s) => `<div class="r"><span>${esc(reportName(s))}<small>${esc(s.company)}</small><small class="mono">${s.period_end ? `${yearEnd(s) ? `Year to ${day(yearEnd(s))} · f` : "F"}iled ${day(s.filed)}` : `Release of ${day(s.filed)}`}</small></span>${
      web(s.url) ? `<a href="${web(s.url)}" target="_blank" rel="noopener">Open ${s.period_end ? "report" : "source"} ↗</a>` : ""}</div>`).join("")}
    ${what.priced ? `<div class="l">Set against the month-end share price (Yahoo Finance).</div>` : ""}`;
  const line = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  line.setAttribute("class", "trace-line"); line.setAttribute("aria-hidden", "true");
  host.append(line, card);

  const place = () => {
    const h = host.getBoundingClientRect(), r = anchor.getBoundingClientRect?.() || anchor, w = Math.min(360, h.width);
    card.style.width = `${w}px`;
    const x0 = r.left - h.left, y0 = r.top - h.top, x1 = x0 + r.width, y1 = y0 + r.height, beside = x1 + 64 + w <= h.width;
    const left = beside ? x1 + 64 : Math.max(0, Math.min(x0, h.width - w)), top = beside ? Math.max(0, y0 - 24) : y1 + 44;
    card.style.left = `${left}px`; card.style.top = `${top}px`;
    const a = beside ? [x1 + 6, y0 + r.height / 2] : [x0 + Math.min(24, r.width / 2), y1 + 4], b = beside ? [left, top + 46] : [left + 28, top];
    const d = beside ? `M${a} C${a[0] + 34} ${a[1]} ${b[0] - 34} ${b[1]} ${b}` : `M${a} C${a[0]} ${a[1] + 24} ${b[0]} ${b[1] - 24} ${b}`;
    line.innerHTML = `<path d="${d}" pathLength="1"/><circle cx="${a[0]}" cy="${a[1]}" r="4"/><circle class="end" cx="${b[0]}" cy="${b[1]}" r="4"/>`;
  };
  place();
  from?.classList.add("traced");
  const away = (e) => { if (!card.contains(e.target) && !from?.contains(e.target)) closeTrace(); };
  const key = (e) => { if (e.key === "Escape") { closeTrace(); from?.focus?.(); } };
  shut = () => {
    shut = null;
    card.remove(); line.remove(); from?.classList.remove("traced");
    document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); removeEventListener("resize", place);
  };
  document.addEventListener("pointerdown", away); document.addEventListener("keydown", key); addEventListener("resize", place, { passive: true });
  card.querySelector(".x").addEventListener("click", () => { closeTrace(); from?.focus?.(); });
  card.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" });
  if (from?.matches(":focus-visible")) card.querySelector("a, .x").focus({ preventScroll: true });
}

// A figure on the page becomes a button that opens its trace. focus: false for table cells (too many stops for the Tab
// key; the Sources tab lists the same reports).
export function traceable(el, host, what, { focus = true } = {}) {
  if (!el || !what) return;
  const value = what.value || el.textContent.replace(/\s+/g, " ").trim();
  el.classList.add("tr");
  if (focus) { el.tabIndex = 0; el.setAttribute("role", "button"); el.setAttribute("aria-label", `${value}, ${what.label}. Show the source`); }
  const open = () => (el.classList.contains("traced") ? closeTrace() : openTrace(host, el, { ...what, value }, el));
  el.addEventListener("click", open);
  if (focus) el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
}
