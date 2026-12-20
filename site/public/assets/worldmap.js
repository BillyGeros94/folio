// The coverage as a map made of bubbles alone: each country covered is drawn in its own bubbles, where it is, and nothing is
// drawn behind them. The more companies, the larger the country's bubbles and the stronger their tone, so the map follows
// the coverage by itself, new countries included (land.js holds them all). A wide screen shows the world; a narrow one has
// little room for Europe there, so Europe also has a map of its own. A gold bubble: a report from there is among the
// newest read. Choosing a country shows its largest companies and questions to ask.
import { EUROPE, LAND } from "./land.js";
import { esc, still } from "./parts.js";

const THE = new Set(["GB", "US", "NL", "AE", "PH", "BS", "KY", "VG", "MH", "IM"]);
const inPlace = (c) => `${THE.has(c.code) ? "the " : ""}${c.name}`;


// Mercator, as each grid was made
const up = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI;
const high = (v) => up(v.north) - up(v.south);
export const ratio = (v) => (v.east - v.west) / high(v);

// The bubbles of the countries in `codes` on one of the grids: {code: [[x, y], ...]}, in the grid's own units.
export function bubbles(view, codes) {
  const v = LAND[view], out = {}, small = new Map();
  const add = (code, r, c) => (out[code] ??= []).push([(c + .5 + (r % 2) / 2) * v.step, (r + .5) * v.step * .866]);
  for (const [code, [r, c]] of Object.entries(v.tiny)) if (codes.has(code)) { small.set(`${r} ${c}`, code); add(code, r, c); }
  v.rows.split(",").forEach((row, r) => {
    let c = 0;
    for (const [, n, what] of row.matchAll(/(\d*)(\.|[A-Z]{2})/g)) {
      for (const end = c + Number(n || 1); c < end; c++) if (codes.has(what) && !small.has(`${r} ${c}`)) add(what, r, c);
    }
  });
  return out;
}
// how strongly a country is drawn, 0 to 1, by its number of companies
export const weight = (n, most) => (most > 1 ? Math.log(Math.max(1, n)) / Math.log(most) : 1);
// the bubble at the heart of a country, where the gold one and its name go: nearest to the median, so a far part (Alaska) does not pull it away
export function middle(list) {
  const half = (k) => list.map((p) => p[k]).sort((a, b) => a - b)[list.length >> 1], x = half(0), y = half(1);
  return list.reduce((best, p) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(best[0] - x, best[1] - y) ? p : best));
}

export function questions(c) {
  const place = inPlace(c), first = c.largest[0];
  return [c.companies >= 5 && `Largest companies in ${place} by market value`, first && `${first} net income, last five years`, c.inflation && `Inflation in ${place} since 2015`].filter(Boolean);
}

const count = (n) => `${n.toLocaleString("en-US")} ${n === 1 ? "company" : "companies"}`;

export function worldmap(root, { countries, latest, onAsk }) {
  const seas = [...root.querySelectorAll(".sea")], tabs = [...root.querySelectorAll(".views button")], side = root.querySelector(".place");
  const fresh = new Set(latest.map((r) => r.country)), drawn = {}, wide = matchMedia("(min-width: 1100px)"), most = Math.max(...countries.map((c) => c.companies));
  const named = Object.fromEntries(countries.map((c) => [c.code, c]));
  let chosen = null;
  function mark() {
    seas.forEach((s) => {
      s.querySelectorAll("path[data-code]").forEach((p) => p.classList.toggle("on", p.dataset.code === chosen));
      const all = [...s.querySelectorAll("button")], at = all.find((b) => b.dataset.code === chosen) || all[0];
      all.forEach((b) => { b.setAttribute("aria-pressed", String(b.dataset.code === chosen)); b.tabIndex = b === at ? 0 : -1; });
    });
  }
  function choose(code) {
    chosen = code; mark();
    const c = named[code], news = latest.find((r) => r.country === code);
    side.innerHTML = `<div class="t">${esc(c.name)}</div><div class="n"><b>${c.companies.toLocaleString("en-US")}</b> ${c.companies === 1 ? "company" : "companies"}</div>
      ${c.largest.length ? `<p>${c.companies > c.largest.length ? "Largest by market value: " : ""}${c.largest.map(esc).join(", ").replace(/\.$/, "")}.${c.sec === c.companies && code !== "US" ? " Covered through their filings with the SEC." : ""}</p>` : ""}
      ${news ? `<p class="gold">Latest report: ${esc(news.company)}</p>` : ""}
      <div class="chips">${questions(c).map((q) => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>`;
    side.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => onAsk(b.dataset.q)));
  }
  // One map at a time on a narrow screen; the panel then follows the map shown.
  function show(view) {
    root.dataset.show = view;
    tabs.forEach((t) => t.setAttribute("aria-pressed", String(t.dataset.view === view)));
    if (!wide.matches && view === "europe" && !EUROPE.has(chosen)) { const first = countries.find((c) => EUROPE.has(c.code)); if (first) choose(first.code); }
  }
  function openEurope(code) {
    const sea = seas.find((s) => s.dataset.view === "europe");
    choose(code); show("europe"); draw(sea);
    if (!still()) { sea.classList.remove("called"); void sea.offsetWidth; sea.classList.add("called"); }
  }
  function draw(sea) {
    const on = sea.dataset.view, w = sea.clientWidth, view = on === "world" && w >= 560 ? "all" : on;
    if (!w) return;
    const v = LAND[view], k = w / (v.east - v.west);
    sea.k = k;
    if (drawn[on] === view) return;                                // the same bubbles at another width: only their scale changed
    drawn[on] = view;
    const shown = countries.filter((c) => on !== "europe" || EUROPE.has(c.code)), at = sea.at = bubbles(view, new Set(shown.map((c) => c.code)));
    const here = shown.filter((c) => at[c.code]), dot = ([x, y]) => `M${x.toFixed(2)} ${y.toFixed(2)}h0`, W = v.east - v.west, H = high(v);
    sea.innerHTML = `<svg viewBox="0 0 ${W} ${H.toFixed(2)}" aria-hidden="true">${here.map((c) => {
      const t = weight(c.companies, most), mid = middle(at[c.code]);
      return `<path data-code="${c.code}" d="${at[c.code].map(dot).join("")}" stroke-width="${(v.step * (.42 + .52 * t)).toFixed(2)}" style="--t:${(100 * t ** 1.5).toFixed(0)}%;--i:${(mid[0] / W * 24).toFixed(1)}"/>${
        fresh.has(c.code) ? `<path class="new" d="${dot(mid)}" stroke-width="${(v.step * (on === "world" && view === "world" ? 1.15 : 1.3)).toFixed(2)}"/>` : ""}`;
    }).join("")}</svg><span class="tip" aria-hidden="true" hidden></span>${here.map((c) => {
      const [x, y] = middle(at[c.code]);
      return `<button type="button" data-code="${c.code}" aria-pressed="false" tabindex="-1" aria-label="${esc(c.name)}, ${count(c.companies)}" style="left:${(x / W * 100).toFixed(2)}%;top:${(y / H * 100).toFixed(2)}%"></button>`;
    }).join("")}`;
    mark();
  }
  // the country whose bubble is nearest to a point of the map, within a fingertip
  function under(sea, e, reach) {
    const box = sea.getBoundingClientRect(), x = (e.clientX - box.left) / sea.k, y = (e.clientY - box.top) / sea.k;
    let best = null, near = reach / sea.k;
    for (const [code, list] of Object.entries(sea.at || {})) for (const p of list) { const d = Math.hypot(p[0] - x, p[1] - y); if (d < near) { near = d; best = code; } }
    return best;
  }
  function tip(sea, code) {
    const t = sea.querySelector(".tip");
    if (!t || t.dataset.code === (code || "")) return;
    t.dataset.code = code || ""; t.hidden = !code; sea.classList.toggle("over", Boolean(code));
    sea.querySelectorAll("path.near").forEach((p) => p.classList.remove("near"));
    if (!code) return;
    sea.querySelector(`path[data-code="${code}"]`).classList.add("near");
    const at = sea.querySelector(`button[data-code="${code}"]`);
    t.textContent = `${named[code].name} · ${named[code].companies.toLocaleString("en-US")}`;
    t.style.left = `${Math.min(sea.clientWidth - t.offsetWidth / 2, Math.max(t.offsetWidth / 2, at.offsetLeft))}px`; t.style.top = `${Math.max(34, at.offsetTop)}px`;
  }
  seas.forEach((s) => s.style.setProperty("--ratio", ratio(LAND[s.dataset.view]).toFixed(4)));
  seas.forEach((sea) => {
    sea.addEventListener("click", (e) => {                         // a key press on a country's button, or a press on its bubbles
      const code = e.target.closest("button")?.dataset.code || under(sea, e, 16);
      if (!code) return;
      if (!wide.matches && sea.dataset.view === "world" && EUROPE.has(code) && e.detail) openEurope(code); else choose(code);
    });
    sea.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") tip(sea, under(sea, e, 12)); });
    sea.addEventListener("pointerleave", () => tip(sea, null));
    sea.addEventListener("focusin", (e) => { if (e.target.matches("button:focus-visible")) tip(sea, e.target.dataset.code); });
    sea.addEventListener("focusout", () => tip(sea, null));
    sea.addEventListener("keydown", (e) => {                       // one Tab stop; the arrows go through the countries, the most companies first
      const all = [...sea.querySelectorAll("button")], i = all.indexOf(e.target), go = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
      if (i < 0 || go === undefined) return;
      e.preventDefault();
      const next = all[(go + all.length) % all.length]; all.forEach((b) => { b.tabIndex = b === next ? 0 : -1; }); next.focus();
    });
  });
  tabs.forEach((t) => t.addEventListener("click", () => { show(t.dataset.view); seas.forEach(draw); }));
  choose(countries[0].code); show("world"); seas.forEach(draw);
  const seen = new ResizeObserver(() => { seas.forEach(draw); show(root.dataset.show); });
  seas.forEach((s) => seen.observe(s));
  if (!still()) seas.forEach((s) => s.classList.add("arrive"));
}
