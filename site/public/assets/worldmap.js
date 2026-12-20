// The coverage as a map: only the countries covered are drawn, their land in dots. A wide screen shows every country on one world map. A narrow one has no room for
// Europe's 34 countries there: the world then holds Europe as one bubble, which opens a map of its own. One bubble per country, as large as the number of companies, where the country is; neighbours that
// would cover each other are eased apart. A gold ring: a report from there is among the newest read. Choosing a bubble shows
// the country's largest companies and questions to ask.
import { LAND } from "./land.js";
import { esc, still } from "./parts.js";

// latitude and longitude of each country covered
const AT = { GB: [54, -2], US: [39, -98], SE: [62, 16], PL: [52, 19], JP: [36, 138], FR: [47, 2], KR: [36, 128], CN: [35, 104], NO: [62, 9], IT: [43, 12], CA: [57, -106], FI: [64, 26], GR: [39, 22],
  ES: [40, -4], NL: [52.5, 5.5], DK: [56, 10], BE: [50.6, 4.6], IL: [31, 35], HK: [22, 114], AT: [47.5, 14], SG: [1, 104], RO: [46, 25], IE: [53, -8], BM: [32, -65], LU: [49.7, 6.1], CH: [47, 8], PT: [39.5, -8],
  KY: [19, -81], IS: [65, -19], BR: [-10, -53], AU: [-25, 134], LT: [55, 24], EE: [59, 26], HU: [47, 19], MX: [23, -102], TW: [24, 121], CY: [35, 33], CZ: [50, 15], MY: [4, 102], DE: [51, 10], CL: [-33, -71],
  IN: [22, 79], JE: [49.2, -2.1], MC: [43.7, 7.4], ZA: [-29, 25], CO: [4, -73], PE: [-10, -76], UY: [-33, -56], VG: [18.4, -64.6], GG: [49.5, -2.6], ID: [-3, 118], MT: [35.9, 14.4], PA: [9, -80], SI: [46, 15],
  AE: [24, 54], BS: [25, -77], KH: [12.5, 105], CR: [10, -84], GI: [36.1, -5.3], IM: [54.2, -4.5], JO: [31, 36], KZ: [48, 67], LV: [57, 25], MO: [22.2, 113.5], MH: [7, 171], PH: [13, 122], SK: [48.7, 19.5] };
const THE = new Set(["GB", "US", "NL", "AE", "PH", "BS", "KY", "VG", "MH", "IM"]);
const inPlace = (c) => `${THE.has(c.code) ? "the " : ""}${c.name}`;

const EUROPE = new Set(["GB", "SE", "PL", "FR", "NO", "IT", "FI", "GR", "ES", "NL", "DK", "BE", "AT", "RO", "IE", "LU", "CH", "PT", "IS", "LT", "EE", "HU",
  "CY", "CZ", "DE", "JE", "MC", "GG", "MT", "SI", "GI", "IM", "LV", "SK"]);

// Mercator, as shares of the map's width and height
const up = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI;
const spot = (v, lat, lon) => [(lon - v.west) / (v.east - v.west), (up(v.north) - up(lat)) / (up(v.north) - up(v.south))];
export const ratio = (v) => (v.east - v.west) / (up(v.north) - up(v.south));

// The land as one path: a dot is a line of no length with round ends.
function land(v) {
  const high = up(v.north) - up(v.south);
  let d = "";
  v.rows.split(",").forEach((row, r) => {
    let x = 0;
    row.split(".").forEach((n, k) => {
      if (k % 2) for (let i = 0; i < +n; i++) d += `M${((x + i + .5 + (r % 2) / 2) * v.step).toFixed(2)} ${((r + .5) * v.step * .866).toFixed(2)}h0`;
      x += +n;
    });
  });
  return `<svg viewBox="0 0 ${v.east - v.west} ${high.toFixed(2)}" aria-hidden="true"><path d="${d}" stroke-width="${(v.step * .5).toFixed(2)}"/></svg>`;
}

// What each map holds: all, every country; europe; or world, where Europe is one place, as large as its countries together.
export function places(countries, view) {
  const known = countries.filter((c) => AT[c.code]), inside = known.filter((c) => EUROPE.has(c.code));
  if (view === "all") return known;
  if (view === "europe") return inside;
  return [{ code: "EUROPE", name: "Europe", companies: inside.reduce((n, c) => n + c.companies, 0) }, ...known.filter((c) => !EUROPE.has(c.code))];
}

// Where the bubbles go on a map w wide: start at the country, then push overlapping ones apart while each pulls home.
// Same input, same map.
export function layout(countries, view, w) {
  const v = LAND[view] || LAND.world, h = w / ratio(v), list = places(countries, view), small = w < 420;
  const most = Math.max(...countries.map((c) => c.companies)), big = w * { all: .0235, world: .045, europe: .08 }[view], least = view === "all" ? w * .007 : small ? 6 : 8;
  const dots = list.map((c) => {
    const r = Math.max(least, big * Math.sqrt(c.companies / most)), [x, y] = c.code === "EUROPE" ? spot(v, 51, 12) : spot(v, ...AT[c.code]);
    return { c, r, x: x * w, y: y * h, x0: x * w, y0: y * h, fixed: c.code === "EUROPE" };
  });
  for (let step = 0; step < 400; step++) {
    const pull = step < 300 ? .06 : 0;
    for (const d of dots) { d.x += (d.x0 - d.x) * pull; d.y += (d.y0 - d.y) * pull; }
    for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) {
      const a = dots[i], b = dots[j], need = a.r + b.r + 2;
      let dx = b.x - a.x, dy = b.y - a.y, far = Math.hypot(dx, dy);
      if (far >= need) continue;
      if (far < .01) { dx = 1; dy = (i % 3) - 1; far = Math.hypot(dx, dy); }
      const push = (need - far) / far, share = a.fixed ? 0 : b.fixed ? 1 : b.r / (a.r + b.r);                  // the smaller one moves more
      a.x -= dx * push * share; a.y -= dy * push * share; b.x += dx * push * (1 - share); b.y += dy * push * (1 - share);
    }
    for (const d of dots) { d.x = Math.min(w - d.r, Math.max(d.r, d.x)); d.y = Math.min(h - d.r, Math.max(d.r, d.y)); }
  }
  return dots;
}

export function questions(c) {
  const place = inPlace(c), first = c.largest[0];
  return [c.companies >= 5 && `Largest companies in ${place} by market value`, first && `${first} net income, last five years`, c.inflation && `Inflation in ${place} since 2015`].filter(Boolean);
}

const count = (n) => `${n.toLocaleString("en-US")} ${n === 1 ? "company" : "companies"}`;

export function worldmap(root, { countries, latest, onAsk }) {
  const seas = [...root.querySelectorAll(".sea")], tabs = [...root.querySelectorAll(".views button")], side = root.querySelector(".place");
  const fresh = new Set(latest.map((r) => r.country)), drawn = {}, wide = matchMedia("(min-width: 1100px)");
  if (latest.some((r) => EUROPE.has(r.country))) fresh.add("EUROPE");
  let chosen = null;
  const mark = () => seas.forEach((s) => s.querySelectorAll("button").forEach((b) => {
    if (b.dataset.code === "EUROPE") b.classList.toggle("holds", EUROPE.has(chosen)); else b.setAttribute("aria-pressed", String(b.dataset.code === chosen));
  }));
  function choose(code) {
    chosen = code; mark();
    const c = countries.find((x) => x.code === code), news = latest.find((r) => r.country === code);
    side.innerHTML = `<div class="t">${esc(c.name)}</div><div class="n"><b>${c.companies.toLocaleString("en-US")}</b> ${c.companies === 1 ? "company" : "companies"}</div>
      <p>${c.companies > c.largest.length ? "Largest by market value: " : ""}${c.largest.map(esc).join(", ").replace(/\.$/, "")}.${c.sec === c.companies && code !== "US" ? " Covered through their filings with the SEC." : ""}</p>
      ${news ? `<p class="gold">Latest report: ${esc(news.company)}</p>` : ""}
      <div class="chips">${questions(c).map((q) => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>`;
    side.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => onAsk(b.dataset.q)));
  }
  // One map at a time on a narrow screen; the panel then follows the map shown.
  function show(view) {
    root.dataset.show = view;
    tabs.forEach((t) => t.setAttribute("aria-pressed", String(t.dataset.view === view)));
    if (!wide.matches && (!chosen || EUROPE.has(chosen) !== (view === "europe"))) choose(places(countries, view).find((c) => c.code !== "EUROPE").code);
  }
  function openEurope() {
    const sea = seas.find((s) => s.dataset.view === "europe");
    show("europe"); draw(sea);
    if (!EUROPE.has(chosen)) choose(places(countries, "europe")[0].code);
    sea.querySelector(`[data-code="${chosen}"]`)?.focus({ preventScroll: true });
    if (!still()) { sea.classList.remove("called"); void sea.offsetWidth; sea.classList.add("called"); }
  }
  function draw(sea) {
    const on = sea.dataset.view, view = on === "world" && wide.matches ? "all" : on, w = sea.clientWidth;
    if (!w || drawn[on] === view + w) return;
    drawn[on] = view + w;
    sea.innerHTML = land(LAND[on]) + layout(countries, view, w).map(({ c, r, x, y }, i) => `<button type="button" data-code="${c.code}" class="${fresh.has(c.code) ? "new" : ""}" ${c.code === "EUROPE" ? "" : `aria-pressed="false"`} aria-label="${esc(c.name)}, ${count(c.companies)}${c.code === "EUROPE" ? ": show the map of Europe" : ""}"
      title="${esc(c.name)}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;--r:${r.toFixed(1)}px;--i:${i}">${c.code === "EUROPE" ? `<span>Europe<b>${c.companies.toLocaleString("en-US")}</b></span>` : r >= (view === "all" ? 9 : 8) ? c.code : ""}</button>`).join("");
    mark();
  }
  seas.forEach((s) => s.style.setProperty("--ratio", ratio(LAND[s.dataset.view]).toFixed(4)));
  // A press chooses the bubble under it, or else the nearest one within a fingertip.
  seas.forEach((sea) => sea.addEventListener("click", (e) => {
    const box = sea.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    const from = (b) => Math.hypot(b.offsetLeft + b.offsetWidth / 2 - x, b.offsetTop + b.offsetHeight / 2 - y) - b.offsetWidth / 2;
    const b = e.target.closest("button") || [...sea.querySelectorAll("button")].map((b) => [from(b), b]).filter(([d]) => d < 14).sort((m, n) => m[0] - n[0])[0]?.[1];
    if (b) b.dataset.code === "EUROPE" ? openEurope() : choose(b.dataset.code);
  }));
  tabs.forEach((t) => t.addEventListener("click", () => show(t.dataset.view)));
  show("world"); seas.forEach(draw);
  if (!chosen) choose(countries[0].code);
  const seen = new ResizeObserver(() => { seas.forEach(draw); show(root.dataset.show); });
  seas.forEach((s) => seen.observe(s));
  if (!still()) seas.forEach((s) => s.classList.add("arrive"));
}
