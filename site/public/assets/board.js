// /board/: pinned answers side by side. /board/?a=<id>,<id> opens a board someone shared, which can be kept.
import { render, shareLink } from "./answer.js";
import { boardUrl, clean, keep, MOST, pins } from "./pins.js";
import { $, reveal } from "./shell.js";

const given = clean((new URLSearchParams(location.search).get("a") || "").split(","));
const grid = $("#board"), empty = $("#board-empty"), count = $("#board-count"), share = $("#board-share"), clear = $("#board-clear"), keepIt = $("#board-keep");
const shared = given.length > 0 && given.some((id) => !pins().includes(id));        // someone else's board
let ids = shared ? given : pins();

function bar() {
  empty.hidden = ids.length > 0; grid.hidden = ids.length === 0;
  share.hidden = clear.hidden = ids.length === 0; clear.hidden ||= shared; keepIt.hidden = !shared;
  count.textContent = `${ids.length} of ${MOST}`;
}
async function card(id) {
  const box = document.createElement("article");
  box.className = "pin";
  box.innerHTML = `<header><h2></h2><button type="button" class="x" aria-label="Remove from the board">×</button></header><div class="reply"><div class="chart-wait">Opening the answer</div></div>`;
  const title = box.querySelector("h2"), out = box.querySelector(".reply"), x = box.querySelector(".x");
  x.hidden = shared;
  x.addEventListener("click", () => { ids = ids.filter((i) => i !== id); keep(ids); box.remove(); bar(); });
  grid.append(box);
  let rec;
  try { rec = await (await fetch(`/api/answer?id=${id}`)).json(); } catch { rec = { error: { message: "The answer could not be opened. Check the connection and reload." } }; }
  if (rec.error) {
    title.textContent = "Not available"; out.innerHTML = `<p class="note"></p>`; out.firstChild.textContent = rec.error.message;
    return;
  }
  title.innerHTML = "<a></a>";
  Object.assign(title.firstChild, { href: `/a/${id}`, textContent: (rec.follow_up && rec.answers[0].title) || rec.asked });
  render(out, rec, { last: false });
}
share.addEventListener("click", () => shareLink(share, "A Folio board", boardUrl(ids)));
clear.addEventListener("click", () => { ids = []; keep(ids); grid.innerHTML = ""; bar(); });
keepIt.addEventListener("click", () => { keep([...pins(), ...ids]); location.href = "/board/"; });
bar();
ids.forEach(card);
reveal();
