// The coverage as a map: one dot per country, as large as the number of companies Folio holds there, placed where the
// country is and eased apart where they would cover each other. A gold ring: a report from there is among the newest
// read. Choosing a dot shows its largest companies and questions to ask.
import { esc, still } from "./parts.js";

// latitude and longitude of each country covered
const AT = { GB: [54, -2], US: [39, -98], SE: [62, 16], PL: [52, 19], JP: [36, 138], FR: [47, 2], KR: [36, 128], CN: [35, 104], NO: [62, 9], IT: [43, 12], CA: [57, -106], FI: [64, 26], GR: [39, 22],
  ES: [40, -4], NL: [52.5, 5.5], DK: [56, 10], BE: [50.6, 4.6], IL: [31, 35], HK: [22, 114], AT: [47.5, 14], SG: [1, 104], RO: [46, 25], IE: [53, -8], BM: [32, -65], LU: [49.7, 6.1], CH: [47, 8], PT: [39.5, -8],
  KY: [19, -81], IS: [65, -19], BR: [-10, -53], AU: [-25, 134], LT: [55, 24], EE: [59, 26], HU: [47, 19], MX: [23, -102], TW: [24, 121], CY: [35, 33], CZ: [50, 15], MY: [4, 102], DE: [51, 10], CL: [-33, -71],
  IN: [22, 79], JE: [49.2, -2.1], MC: [43.7, 7.4], ZA: [-29, 25], CO: [4, -73], PE: [-10, -76], UY: [-33, -56], VG: [18.4, -64.6], GG: [49.5, -2.6], ID: [-3, 118], MT: [35.9, 14.4], PA: [9, -80], SI: [46, 15],
  AE: [24, 54], BS: [25, -77], KH: [12.5, 105], CR: [10, -84], GI: [36.1, -5.3], IM: [54.2, -4.5], JO: [31, 36], KZ: [48, 67], LV: [57, 25], MO: [22.2, 113.5], MH: [7, 171], PH: [13, 122], SK: [48.7, 19.5] };
const THE = new Set(["GB", "US", "NL", "AE", "PH", "BS", "KY", "VG", "MH", "IM"]);
const inPlace = (c) => `${THE.has(c.code) ? "the " : ""}${c.name}`;

// Where the dots go in a w by h box: start at the country, then push overlapping dots apart while each pulls home.
// Same input, same map.
export function layout(countries, w, h) {
  const small = w < 600, most = Math.max(...countries.map((c) => c.companies));
  const big = small ? w * .085 : Math.min(w * .056, h * .125), least = small ? 7 : 9;
  // Europe holds most of the countries: the map gives it more room than its size on the globe
  const across = small ? [[-130, .04], [-60, .22], [-12, .3], [35, .76], [100, .86], [175, .98]] : [[-130, .03], [-60, .24], [-12, .32], [35, .66], [100, .78], [175, .98]];
  const down = [[70, .03], [56, .2], [36, .6], [10, .74], [-35, .97]];
  const on = (v, pts) => { let i = 1; while (i < pts.length - 1 && (pts[0][0] < pts[1][0] ? v > pts[i][0] : v < pts[i][0])) i++; const [a, x] = pts[i - 1], [b, y] = pts[i]; return x + (v - a) / (b - a) * (y - x); };
  const dots = countries.filter((c) => AT[c.code]).map((c) => {
    const r = Math.max(least, big * Math.sqrt(c.companies / most)), x = on(AT[c.code][1], across) * w, y = on(AT[c.code][0], down) * h;
    return { c, r, x, y, x0: x, y0: y };
  });
  for (let step = 0; step < 400; step++) {
    const pull = step < 300 ? .03 : 0;
    for (const d of dots) { d.x += (d.x0 - d.x) * pull; d.y += (d.y0 - d.y) * pull; }
    for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) {
      const a = dots[i], b = dots[j], need = a.r + b.r + 3;
      let dx = b.x - a.x, dy = b.y - a.y, far = Math.hypot(dx, dy);
      if (far >= need) continue;
      if (far < .01) { dx = 1; dy = (i % 3) - 1; far = Math.hypot(dx, dy); }
      const push = (need - far) / far, share = b.r / (a.r + b.r);                  // the smaller one moves more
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

export function worldmap(root, { countries, latest, onAsk }) {
  const sea = root.querySelector(".sea"), side = root.querySelector(".place"), fresh = new Set(latest.map((r) => r.country));
  let chosen = null, width = 0;
  function choose(code) {
    chosen = code;
    sea.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.code === code)));
    const c = countries.find((x) => x.code === code), news = latest.find((r) => r.country === code);
    side.innerHTML = `<div class="t">${esc(c.name)}</div><div class="n"><b>${c.companies.toLocaleString("en-US")}</b> ${c.companies === 1 ? "company" : "companies"}</div>
      <p>${c.companies > c.largest.length ? "Largest by market value: " : ""}${c.largest.map(esc).join(", ").replace(/\.$/, "")}.${c.sec === c.companies && code !== "US" ? " Covered through their filings with the SEC." : ""}</p>
      ${news ? `<p class="gold">Latest report: ${esc(news.company)}</p>` : ""}
      <div class="chips">${questions(c).map((q) => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>`;
    side.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => onAsk(b.dataset.q)));
  }
  function draw() {
    const w = sea.clientWidth, h = sea.clientHeight;
    if (!w || w === width) return;
    width = w;
    sea.innerHTML = layout(countries, w, h).map(({ c, r, x, y }, i) => `<button type="button" data-code="${c.code}" class="${fresh.has(c.code) ? "new" : ""}" aria-pressed="false" aria-label="${esc(c.name)}, ${c.companies} ${c.companies === 1 ? "company" : "companies"}"
      title="${esc(c.name)}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;--r:${r.toFixed(1)}px;--i:${i}">${r >= 13 ? c.code : ""}</button>`).join("");
    sea.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => choose(b.dataset.code)));
    choose(chosen || countries[0].code);
  }
  draw();
  new ResizeObserver(draw).observe(sea);
  if (!still()) sea.classList.add("arrive");
}
