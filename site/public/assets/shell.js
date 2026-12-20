// What every Folio page shares: the theme button, the header's hairline, reveals and count-ups, and the coverage
// figures kept current from the service.
import { directory, registers } from "./directory.js";
import { showPins } from "./pins.js";
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } },
};

// ---- theme: the device's, then dark, then light (theme.js has set it before first paint) ----
const themeBtn = $("#theme"), MODES = ["system", "dark", "light"], mode = () => document.documentElement.dataset.mode;
function showTheme() { themeBtn.setAttribute("aria-label", `Theme: ${mode() === "system" ? "as the device" : mode()}. Change`); }
themeBtn.addEventListener("click", () => {
  const next = MODES[(MODES.indexOf(mode()) + 1) % 3];
  const flip = () => { store.set("folio-theme", next === "system" ? null : next); window.folioTheme(next); showTheme(); };
  if (document.startViewTransition && !still()) document.startViewTransition(flip); else flip();
});
showTheme();

showPins();

// ---- the small screens' menu: closed by a choice, a tap elsewhere or Escape ----
const menu = $(".menu");
if (menu) {
  menu.addEventListener("click", (e) => { if (e.target.closest("a")) menu.open = false; });
  document.addEventListener("pointerdown", (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.open) { menu.open = false; $("summary", menu).focus(); } });
}

// ---- header hairline once the page moves ----
const bar = $("#top-bar");
addEventListener("scroll", () => bar.classList.toggle("stuck", scrollY > 8), { passive: true });

// ---- coverage: the figures in the page are the last known ones; the service's own replace them ----
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function fresh(status) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(status?.filed || "");
  if (!m || !(status.companies > 0)) return false;
  const short = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}`;
  $$('[data-cov="filed"]').forEach((el) => { el.textContent = `${short} ${m[1]}`; });
  $$('[data-cov="filed-short"]').forEach((el) => { el.textContent = short; });
  $$('[data-cov="companies"]').forEach((el) => {
    if ("count" in el.dataset) el.dataset.count = status.companies;      // a count-up still running ends on the new one
    if (!el.dataset.counting) el.textContent = status.companies.toLocaleString("en-US");
  });
  return true;
}

// the countries, and the companies each register gives, from the same list the map is drawn from
export async function freshCounts() {
  let rows;
  try { rows = await directory("countries"); } catch { return; }        // the page keeps its own figures
  const by = registers(rows);
  $$('[data-cov="countries"]').forEach((el) => { el.textContent = rows.length; });
  $$("[data-reg]").forEach((el) => { if (by[el.dataset.reg] > 0) el.textContent = `${by[el.dataset.reg].toLocaleString("en-US")} companies`; });
}

// ---- reveal on scroll and count-ups ----
function countUp(el) {
  const plain = "plain" in el.dataset, fmt = (v) => plain ? String(Math.round(v)) : Math.round(v).toLocaleString("en-US");
  if (still()) { el.textContent = fmt(Number(el.dataset.count)); return; }
  const t0 = performance.now(), dur = 1400;
  el.dataset.counting = "1";
  const step = (t) => {
    const to = Number(el.dataset.count), from = plain ? to - 17 : 0;
    const x = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - x, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (x < 1) requestAnimationFrame(step); else delete el.dataset.counting;
  };
  requestAnimationFrame(step);
}
export function reveal(onSeen) {
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("in");
    $$("[data-count]", e.target).forEach(countUp);
    onSeen?.(e.target);
    io.unobserve(e.target);
  }), { threshold: 0.15 });
  $$(".reveal, .hero .rise, .hero .split").forEach((el) => io.observe(el));
  requestAnimationFrame(() => $$(".hero .split, .hero .rise").forEach((el) => el.classList.add("in")));
}
