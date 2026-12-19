// Company names as they are typed, with what Folio holds for each, and a word on countries covered only in part.
// Arrow keys choose, Enter or Tab takes the choice; with nothing chosen Enter still sends the question.
import { directory } from "./directory.js";
import { esc } from "./parts.js";

const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// words of a question, not of a name: none of them opens the list
const WORDS = new Set(("a about above across after all an and any are as at average balance bank banks before below best between biggest both by can cash change "
  + "companies company compare compared costs countries country currency data debt did dividend do does each earnings economy equity europe european every "
  + "fastest figures five flow for from gdp get give growth grew had has have highest how in income inflation insurers into is it its largest last latest least less "
  + "list lowest many margin margins market me million billion more most much names net of on one operating or over peers per performance price prices profit "
  + "profits rank ranking rate rates ratio report results return returns revenue revenues sales sector share shares show since smallest than that the their this "
  + "three to top total trend two under unemployment up value versus vs was were what when where which who why with year years yield").split(" "));
const PEOPLE = { german: "DE", swiss: "CH", irish: "IE", chinese: "CN", british: "GB", uk: "GB", american: "US", us: "US", japanese: "JP", korean: "KR", korea: "KR", greek: "GR", french: "FR", italian: "IT",
  spanish: "ES", dutch: "NL", holland: "NL", swedish: "SE", polish: "PL", norwegian: "NO", danish: "DK", finnish: "FI", belgian: "BE", austrian: "AT", portuguese: "PT", indian: "IN", brazilian: "BR", canadian: "CA",
  australian: "AU", mexican: "MX", israeli: "IL", taiwanese: "TW" };

// what is being typed: the last one to four words, longest match first
export function fragments(before) {
  const words = /([^\s,;:?!()"“”]+(?:\s+[^\s,;:?!()"“”]+){0,3})$/.exec(before)?.[1].split(/\s+/) || [], out = [];
  for (let k = 0; k < words.length; k++) {
    const part = words.slice(k);
    if (WORDS.has(plain(part[0])) || (part.length > 1 && WORDS.has(plain(part.at(-1)))) || plain(part[0]).replace(/\W/g, "").length < 2) continue;
    out.push(part.join(" "));
  }
  return out;
}
export function matches(index, before, limit = 5) {
  for (const typed of fragments(before)) {
    const q = plain(typed), hits = [];
    for (const c of index) {                                     // in order of market value, so the first hits are the known ones
      if (c.key.startsWith(q) || c.ticker === q || (q.length > 2 && c.key.includes(` ${q}`))) hits.push(c);
      if (hits.length >= 40) break;
    }
    if (hits.some((c) => c.key === q)) return null;               // the whole name is there
    if (hits.length) {
      const rank = (c) => (c.ticker === q || c.key === q ? 0 : c.key.startsWith(q) ? 1 : 2);
      return { typed, hits: hits.sort((a, b) => rank(a) - rank(b)).slice(0, limit) };
    }
  }
  return null;
}
// a country whose own register Folio does not read: only its companies that file with the SEC are there
export function partly(countries, text) {
  const t = ` ${plain(text).replace(/[^a-z0-9]+/g, " ")} `;
  const c = countries.find((x) => t.includes(` ${plain(x.name)} `) || Object.entries(PEOPLE).some(([w, code]) => code === x.code && t.includes(` ${w} `)));
  return c && c.sec > 0 && c.sec / c.companies >= .5 && !["US"].includes(c.code) ? c : null;
}

export function suggest({ form, box, onChange }) {
  const menu = form.querySelector("#names"), list = menu.querySelector("ul"), hint = menu.querySelector("p");
  let index = null, countries = [], found = null, at = -1, asked = false;
  async function load() {
    if (asked) return;
    asked = true;
    try {
      const [companies, places] = await Promise.all([directory("companies"), directory("countries")]);
      const place = Object.fromEntries(places.map((c) => [c.code, c.name]));
      countries = places;
      index = companies.map(([name, ticker, code, sector, year]) => ({ name, key: plain(name), ticker: String(ticker || "").toLowerCase().split(".")[0], code: ticker, place: place[code] || code, sector, year }));
      update();
    } catch { asked = false; }                                    // tried again at the next key
  }
  function mark(i) {
    at = i;
    [...list.children].forEach((li, k) => li.setAttribute("aria-selected", String(k === i)));
    if (i >= 0) box.setAttribute("aria-activedescendant", `name-${i}`); else box.removeAttribute("aria-activedescendant");
  }
  function close() { found = null; menu.hidden = true; box.setAttribute("aria-expanded", "false"); mark(-1); }
  function update() {
    if (!index || document.activeElement !== box) return;
    found = box.selectionStart === box.selectionEnd ? matches(index, box.value.slice(0, box.selectionStart), innerWidth < 560 ? 4 : 5) : null;
    const some = partly(countries, box.value);
    list.innerHTML = (found?.hits || []).map((c, i) => `<li role="option" id="name-${i}" aria-selected="false" data-i="${i}"><span>${esc(c.name)}<small>${esc([c.place, c.sector].filter(Boolean).join(" · "))}</small></span><span class="mono">${esc(c.code || "")}<small>to ${c.year}</small></span></li>`).join("");
    hint.textContent = some ? `${some.name}: ${some.companies} ${some.companies === 1 ? "company" : "companies"} covered, ${some.sec === some.companies ? "those" : "mainly those"} that file with the SEC.` : "";
    list.hidden = !found; hint.hidden = !some;
    menu.hidden = !found && !some;
    box.setAttribute("aria-expanded", String(Boolean(found)));
    mark(-1);
    requestAnimationFrame(show);
  }
  // a list that opens under the box and runs past the screen (or the phone's keyboard): the page moves up just enough,
  // and never so far that the box goes under the header
  function show() {
    if (menu.hidden) return;
    const m = menu.getBoundingClientRect(), f = form.getBoundingClientRect(), v = window.visualViewport;
    const over = m.bottom + 12 - (v ? v.offsetTop + v.height : innerHeight), room = f.top - 92;
    if (m.top > f.top && over > 0 && room > 0) scrollBy({ top: Math.min(over, room), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  window.visualViewport?.addEventListener("resize", show);
  function take(i) {
    const c = found.hits[i], end = box.selectionStart, start = end - found.typed.length, after = box.value.slice(end);
    box.value = `${box.value.slice(0, start)}${c.name}${after.startsWith(" ") ? "" : " "}${after}`;
    const caret = start + c.name.length + 1;
    close(); box.focus(); box.setSelectionRange(caret, caret); onChange();
  }
  box.addEventListener("focus", load);
  box.addEventListener("input", () => { load(); update(); });
  box.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== box) close(); }, 120));
  box.addEventListener("keydown", (e) => {                         // before the box's own Enter, which sends
    if (menu.hidden || e.isComposing) return;
    const n = found?.hits.length || 0;
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && n) { e.preventDefault(); mark(e.key === "ArrowDown" ? (at + 1) % n : (at <= 0 ? n : at) - 1); }
    else if ((e.key === "Enter" || e.key === "Tab") && at >= 0) { e.preventDefault(); e.stopImmediatePropagation(); take(at); }
    else if (e.key === "Escape") { e.stopPropagation(); close(); }
  });
  list.addEventListener("pointerdown", (e) => e.preventDefault());   // the box keeps the focus
  list.addEventListener("click", (e) => { const li = e.target.closest("li"); if (li) take(Number(li.dataset.i)); });
  return { close };
}
