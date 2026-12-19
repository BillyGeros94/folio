// A follow-up's chart grows out of the one before it: bars start at the height they had, and where bars become a line
// they shrink onto its points. Only the first frames are animated; what the chart drew is always what stays.
import { still } from "./parts.js";

const EASE = "cubic-bezier(.3,.8,.2,1)", TIME = 900;

// The marks of a chart: {across, at: Map(year or name -> {size: share of the plot, el, kind, box})}
function read(box) {
  const at = new Map();
  if (box.matches(".bars")) {
    const full = Math.max(1, box.clientHeight - 48);
    box.querySelectorAll(".b").forEach((b) => { const u = b.querySelector("u"); at.set(b.querySelector("em").textContent, { size: u.offsetHeight / full, el: u, kind: "bar" }); });
    return { across: false, at };
  }
  const plot = box.querySelector(".nsewdrag")?.getBoundingClientRect();
  if (!plot?.width) return null;
  const group = box.querySelector(".barlayer .trace") || box.querySelector(".scatterlayer .trace"), trace = group?.__data__?.[0]?.trace;
  if (!trace) return null;
  const across = trace.orientation === "h", names = across ? trace.y : trace.x;
  group.querySelectorAll(trace.type === "bar" ? ".point path" : "path.point").forEach((el, i) => {
    const r = el.getBoundingClientRect(), n = trace.type === "bar" ? el.closest(".point").__data__?.i : el.__data__?.i, name = names?.[n ?? i];
    if (name === undefined || !r.width) return;
    const minus = trace.type === "bar" && Number((across ? trace.x : trace.y)[n ?? i]) < 0;
    const size = trace.type === "bar" ? (across ? r.width / plot.width : r.height / plot.height) : (plot.bottom - r.top - r.height / 2) / plot.height;
    if (!minus) at.set(String(name), { size, el, kind: trace.type === "bar" ? "bar" : "point", box: r });
  });
  return { across, at, plot };
}
const chartOf = (el) => [...el.querySelectorAll(".tabpane:not([hidden]) .bars, .tabpane:not([hidden]) .folio-chart")].at(-1) || null;

// taken from the last answer before the next one opens
export function shapeOf(reply) {
  const box = !still() && reply && chartOf(reply), m = box && read(box);
  if (!m || m.at.size < 2) return null;
  return { across: m.across, at: new Map([...m.at].map(([k, v]) => [k, v.size])) };
}

// Plays from `before` into the chart in `box`. False when the two have too little in common: the chart enters as usual.
export function morph(before, box) {
  if (!before || still() || !box.animate) return false;
  const now = read(box);
  if (!now || now.across !== before.across) return false;
  const shared = [...now.at].filter(([k]) => before.at.get(k) > 0);
  if (shared.length < 2) return false;
  const frame = box.getBoundingClientRect();
  shared.forEach(([k, m], i) => {
    const was = before.at.get(k), timing = { duration: TIME, delay: 150 + i * 40, easing: EASE, fill: "backwards" };
    if (m.kind === "bar") {
      const scale = was / Math.max(.004, m.size);
      m.el.style.animation = "none";
      if (m.el.ownerSVGElement) m.el.style.transformBox = "fill-box";
      m.el.style.transformOrigin = now.across ? "0 50%" : "50% 100%";
      m.el.animate([{ transform: now.across ? `scaleX(${scale})` : `scaleY(${scale})` }, { transform: "none" }], timing);
      return;
    }
    // a bar that stands where the point will be, then shrinks onto it
    const wide = Math.min(64, now.plot.width / (now.at.size * 1.6)), full = now.plot.height, b = document.createElement("i");
    b.className = "was";
    Object.assign(b.style, { left: `${m.box.left + m.box.width / 2 - frame.left}px`, bottom: `${frame.bottom - now.plot.bottom}px` });
    box.append(b);
    b.animate([
      { width: `${wide}px`, height: `${was * full}px`, opacity: 1 },
      { width: "8px", height: `${m.size * full}px`, opacity: 1, offset: .8 },
      { width: "8px", height: `${m.size * full}px`, opacity: 0 }], { ...timing, duration: TIME + 300, fill: "both" }).finished.then(() => b.remove(), () => b.remove());
    m.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 150 + i * 40 + TIME, fill: "backwards" });
  });
  box.querySelectorAll(".scatterlayer .js-line, .scatterlayer .js-fill").forEach((l) => l.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: TIME, fill: "backwards" }));
  box.querySelectorAll(".barlayer text, .scatterlayer .text").forEach((t) => t.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: TIME, fill: "backwards" }));
  box.dataset.morphed = String(shared.length);
  return true;
}
