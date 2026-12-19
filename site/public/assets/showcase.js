// "Reading an answer" on the home page: the parts of an answer explained on one real example (ASML), in the currency
// chosen. Once a question is asked the section steps aside (app.css), so the example is never taken for the reply.
import { IN, META } from "./examples.js";
import { bento, caption, countNumbers, swapOut } from "./answer.js";
import { figure, ringHtml } from "./parts.js";
import { traceable } from "./trace.js";

const GUIDE = ["The years behind the headline figure, the latest in blue. Select one to see its report.", "The change that stands out, on its own card.",
  "A share of a whole, drawn as a ring.", "Related figures from the same report.", "The filing the figures come from, one tap away."];
function explain(out) {
  out.querySelectorAll(".panel, .card").forEach((card, i) => {
    const first = card.firstElementChild, top = document.createElement("div"), p = document.createElement("p");
    p.className = "guide"; p.innerHTML = `<b>${i + 1}</b><span>${GUIDE[i]}</span>`;
    first.replaceWith(top); top.append(p, first);
  });
}

export function showcase(section, currency) {
  const out = section.querySelector("#sc-cards");
  let seen = false, shown = "";
  function draw(swap) {
    const cur = currency(), d = IN[cur], a = d.asml;
    const growth = a.change.split(" on ")[0];
    out.innerHTML = bento({
      panel: { caption: caption(a.unit), tag: "company trend", bars: a.bars },
      cards: [
        (i) => `<div class="card signal" style="--i:${i}"><span class="k">Growth on 2024</span><div><div class="val huge">${figure(growth)}</div><div class="p">revenue, ${cur}, fiscal 2025</div></div></div>`,
        (i) => `<div class="card" style="--i:${i}"><span class="k">Net margin, 2025</span><div class="ringed">${ringHtml(parseFloat(META.margin))}<div class="val">${figure(META.margin)}</div></div></div>`,
        (i) => `<div class="card" style="--i:${i}"><span class="k">Net income, 2025</span><div><div class="val">${figure(d.income.value)}</div><div class="tags"><span>ESEF</span><span>reported in EUR</span></div></div></div>`,
      ],
      source: META.asml.latest,
    });
    explain(out);
    const of = (...years) => ({ sources: META.asml.reports.filter((r) => years.includes(r.period_end.slice(0, 4))).reverse(), sure: true });
    const [up, margin, income] = out.querySelectorAll(".val");
    traceable(up, out, { label: "ASML revenue, 2025 against 2024", found: of("2024", "2025") });
    traceable(margin, out, { label: "ASML net margin, 2025", found: of("2025") });
    traceable(income, out, { label: "ASML net income, 2025", found: of("2025") });
    out.querySelectorAll(".bars .b").forEach((b, i) => traceable(b, out, { label: `ASML revenue, ${a.bars[i][0]}`, value: `${b.querySelector("i").textContent} (${caption(a.unit).split(", ")[1]})`, found: of(a.bars[i][0]) }));
    section.classList.toggle("swapped", swap);
    shown = cur;
    if (!swap && seen) countNumbers(section);
  }
  section.classList.add("hold");                                 // everything waits in its first frame until it is seen
  draw(false);
  return {
    seen() { if (seen) return; seen = true; section.classList.remove("hold"); countNumbers(section); },
    async swap() { if (currency() === shown) return; if (seen) await swapOut(section); draw(seen); },
  };
}
