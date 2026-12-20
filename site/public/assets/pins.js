// The board: saved answers kept side by side (/board/). What is kept in the browser is only their addresses, so a board
// is shared as one link and nothing new is stored anywhere.
export const MOST = 6;
const KEY = "folio-board", valid = (id) => /^[a-km-np-z2-9]{10}$/.test(id);
export const clean = (ids) => [...new Set(ids.filter(valid))].slice(0, MOST);

export function pins() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? clean(v.map(String)) : []; } catch { return []; }
}
// false when the browser does not let the site keep anything
export function keep(ids) {
  let kept = true;
  try { localStorage.setItem(KEY, JSON.stringify(clean(ids))); } catch { kept = false; }       // storage blocked or full
  showPins();
  return kept;
}
export const boardUrl = (ids) => `${location.origin}/board/?a=${clean(ids).join(",")}`;
// the header's link appears with the first pin
export function showPins() {
  const n = pins().length;
  document.querySelectorAll("[data-board]").forEach((a) => { a.hidden = n === 0; a.querySelector("b").textContent = n; });
}

const ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 2.5h5l-.7 4 2.2 2.3H4l2.2-2.3zM8 8.8v4.7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const pinHtml = (id) => `<button type="button" class="share pin-it" data-pin="${id}">${ICON}<span></span></button><a class="board-link" href="/board/" hidden>Open the board</a>`;
export function bindPin(el) {
  const b = el.querySelector(".pin-it");
  if (!b) return;
  const link = el.querySelector(".board-link"), show = (said) => {
    const on = pins().includes(b.dataset.pin);
    b.setAttribute("aria-pressed", String(on)); b.querySelector("span").textContent = said || (on ? "Pinned" : "Pin"); link.hidden = !on;
  };
  b.addEventListener("click", () => {
    const now = pins(), on = now.includes(b.dataset.pin);
    if (!on && now.length >= MOST) { show(`The board holds ${MOST}`); link.hidden = false; return; }
    show(keep(on ? now.filter((x) => x !== b.dataset.pin) : [...now, b.dataset.pin]) ? "" : "This browser blocks pins");
  });
  show();
}
