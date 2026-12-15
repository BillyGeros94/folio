"""The dot ribbon (2026-12-15 redesign): four strands of dots, one per filing source (SEC, ESEF, EDINET, OpenDART).

On the home page it rests beside the headline, flows slowly and parts around the pointer, with one gold dot for the
latest filing. Under a question it is the reading state while the answer is worked out (the lanes run in blue), then
it settles with one gold spark per report the answer was read from, on that report's own lane. Gold only ever marks
where a figure comes from; blue is for what you do.

Drawn on a canvas in a small frame; it takes its colours from the page (the theme Streamlit is showing), so a theme
change needs no rerun. With reduced motion asked for, it is drawn once and stays still.
"""

import json

LANES = ["SEC", "ESEF", "EDINET", "OPENDART"]


SERIES = (("worldbank.org", "World Bank"), ("imf.org", "IMF"))     # an economy's series: read, but not a report


def lane_of(url) -> int | None:
    """The source a report's link belongs to: its lane; None for an economy's series (World Bank, IMF)."""
    u = str(url or "").lower()
    if any(host in u for host, _ in SERIES):
        return None
    if "sec.gov" in u:
        return 0
    if "edinet" in u:
        return 2
    if "dart.fss" in u:
        return 3
    return 1                                         # filings.xbrl.org and the national registers


def lane_counts(answers) -> list[int]:
    """Reports per source lane, over every answer of a reply."""
    n = [0, 0, 0, 0]
    for a in answers:
        if a.sources is not None and not a.sources.empty and "url" in a.sources:
            for url in a.sources["url"]:
                lane = lane_of(url)
                if lane is not None:
                    n[lane] += 1
    return n


def other_sources(answers) -> list[str]:
    """What else an answer was read from, beside the reports: an economy's series (World Bank, IMF), or share prices
    (market value today and price history come from month-end prices, not from a report)."""
    out = []
    for a in answers:
        urls = [str(u).lower() for u in a.sources["url"]] if a.sources is not None and "url" in a.sources else []
        for host, name in SERIES:
            if any(host in u for u in urls) and name not in out:
                out.append(name)
        prices = a.template == "price_history" or (a.template == "ranking" and a.params.get("metric") == "market_value"
                                                   and not a.params.get("year"))
        if prices and "prices" not in out:
            out.append("prices")
    return out


PAGE = r"""<!doctype html><html><head><meta charset="utf-8">
<style>
@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@500&display=swap');
html, body { margin: 0; height: 100%; overflow: hidden; background: transparent; }
canvas { display: block; width: 100%; height: 100%; touch-action: pan-y; }
</style></head><body>
<canvas id="c" aria-hidden="true"></canvas>
<script>
const O = __OPTS__;
const cv = document.getElementById('c'), g = cv.getContext('2d');
const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let W = 0, H = 0, ph = 0, last = performance.now(), born = last, C = {};
let tx = null, ty = null, sx = 0, sy = 0, pw = 0;          // pointer target, smoothed position, strength
function lum(c) { const m = String(c).match(/\d+(\.\d+)?/g); return m ? (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255 : 1; }
function theme() {
  let bg = 'rgb(10,10,11)', ink = 'rgb(242,243,245)';
  try { const cs = getComputedStyle(window.parent.document.querySelector('.stApp')); bg = cs.backgroundColor; ink = cs.color; } catch (e) {}
  const dark = lum(bg) < 0.5;
  C = { ink, blue: dark ? '#2F86E6' : '#0B5CB8', gold: dark ? '#C9A55C' : '#8C6A22', mut: dark ? '#8B8F98' : '#61656E' };
}
function size() {
  const d = window.devicePixelRatio || 1; W = cv.clientWidth; H = cv.clientHeight;
  cv.width = Math.round(W * d); cv.height = Math.round(H * d); g.setTransform(d, 0, 0, d, 0, 0);
}
function dot(x, y, r, c, o) { g.globalAlpha = o; g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill(); }
function label(t, x, y, c, align) {
  g.globalAlpha = 1; g.fillStyle = c; g.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
  g.textAlign = align || 'left'; g.textBaseline = 'middle'; g.fillText(t, x, y);
}
function home() {
  const s = Math.max(W / 520, H / 520), ox = (W - 520 * s) / 2, oy = (H - 520 * s) / 2;
  const px = (sx - ox) / s, py = (sy - oy) / s;
  let star = null;
  for (let k = 0; k < 4; k++) for (let i = 0; i < 64; i++) {
    const u = i / 63; let x = -20 + u * 560;
    const tw = Math.sin(u * 9 + k * 1.6 + ph);
    let y = 290 - 150 * Math.sin(u * 3.1 + 0.4 + ph * 0.3) * (0.6 + 0.4 * u) + tw * (24 + 30 * u) + (k - 1.5) * 6;
    let c = C.ink, o = 0.16 + 0.55 * Math.abs(tw), r = 1 + 0.8 * Math.abs(tw);
    if (pw > 0.01) {
      const dx = x - px, dy = y - py, d = Math.hypot(dx, dy);
      if (d < 110) { const q = (110 - d) / 110 * pw; x += dx / (d || 1) * q * 34; y += dy / (d || 1) * q * 34; if (q > 0.15) c = C.blue; o = Math.min(1, o + q); r += q * 1.4; }
    }
    if (O.star && k === 2 && i === 46) { c = C.gold; o = 1; r = 3.4; star = [ox + x * s, oy + y * s]; }
    dot(ox + x * s, oy + y * s, r * Math.min(1.6, Math.max(1, s)), c, o);
  }
  if (star) label(O.star, star[0] - 12, star[1], C.gold, 'right');
  if (O.caption) label(O.caption, W - 2, H - 10, C.mut, 'right');
}
function band(now) {
  const L = 76, N = Math.max(40, Math.round((W - L) / 13)), mid = H / 2;
  let shown = 1;
  if (O.intro && !still) shown = Math.min(1, (now - born) / 1400);
  O.lanes.forEach((name, li) => {
    const base = H * (0.2 + 0.2 * li), n = O.reading ? 0 : O.sparks[li], on = O.reading || n > 0;
    const k = Math.min(n, 14), spots = [];
    for (let j = 0; j < k; j++) spots.push(N - 2 - Math.round((j + 1) * (N * 0.78) / (k + 1)));
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), x = L + u * (W - L - 6);
      const y = base + (mid - base) * Math.pow(u, 2.2) + Math.sin(u * 14 - ph * (on ? 1.6 : 1) + li) * 6 * (1 - u);
      const wave = Math.abs(Math.sin(u * 14 - ph + li)), j = spots.indexOf(i);
      if (j >= 0 && j < Math.ceil(k * shown)) { dot(x, y, 3.3, C.gold, 1); continue; }
      dot(x, y, 1 + (on ? 0.9 : 0.35) * wave, on && O.reading ? C.blue : C.ink, (on ? 0.32 : 0.12) + (on ? 0.5 : 0.16) * wave);
    }
    label(name, 0, base, on ? C.ink : C.mut);
  });
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  ph += dt * (O.mode === 'band' ? (O.reading ? 3.2 : 0.5) : 0.6);
  pw += ((tx === null ? 0 : 1) - pw) * Math.min(1, dt * 6);
  if (tx !== null) { sx += (tx - sx) * Math.min(1, dt * 10); sy += (ty - sy) * Math.min(1, dt * 10); }
  g.clearRect(0, 0, W, H);
  if (O.mode === 'home') home(); else band(now);
  if (!still) requestAnimationFrame(frame);
}
cv.addEventListener('pointermove', (e) => { const b = cv.getBoundingClientRect(); if (tx === null) { sx = e.clientX - b.left; sy = e.clientY - b.top; } tx = e.clientX - b.left; ty = e.clientY - b.top; });
cv.addEventListener('pointerleave', () => { tx = null; });
window.addEventListener('resize', size);
theme(); size();
setInterval(theme, 700);                               // the reader may switch Light / Dark in Streamlit's menu
if (O.intro) { try { const k = 'folio-ribbon-' + O.intro, ss = window.parent.sessionStorage; if (ss.getItem(k)) O.intro = null; else ss.setItem(k, '1'); } catch (e) {} }
requestAnimationFrame(frame);
</script></body></html>"""


def page(**opts) -> str:
    """The ribbon's frame, with its options (mode 'home' or 'band')."""
    return PAGE.replace("__OPTS__", json.dumps(opts, ensure_ascii=False))


def show_home(star: str, caption: str, height: int = 420):
    import streamlit.components.v1 as components
    components.html(page(mode="home", star=star, caption=caption), height=height)


def show_band(counts: list[int] | None, reading: bool, intro: str | None = None, height: int = 150):
    """The lanes under a question: reading (no counts yet), or settled with a gold spark per report."""
    import streamlit.components.v1 as components
    components.html(page(mode="band", lanes=LANES, sparks=counts or [0, 0, 0, 0], reading=reading, intro=intro),
                    height=height)
