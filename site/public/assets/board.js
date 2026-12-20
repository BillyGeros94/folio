// /board/: pinned answers side by side. /board/?a=<id>,<id> opens a board someone shared, which can be kept.
import { render, shareLink } from "./answer.js";
import { savedAnswer } from "./directory.js";
import { boardUrl, clean, keep, MOST, pins } from "./pins.js";
import { $, reveal } from "./shell.js";

const given = clean((new URLSearchParams(location.search).get("a") || "").split(","));
const grid = $("#board"), empty = $("#board-empty"), count = $("#board-count"), share = $("#board-share"), clear = $("#board-clear"), keepIt = $("#board-keep"), undo = $("#board-undo"), said = $("#board-said"), choice = $("#board-choice");
const shared = given.length > 0 && given.some((id) => !pins().includes(id));        // someone else's board
let ids = shared ? given : pins();

function bar() {
  empty.hidden = ids.length > 0; grid.hidden = ids.length === 0;
  share.hidden = clear.hidden = ids.length === 0; clear.hidden ||= shared; keepIt.hidden = !shared;
  count.textContent = `${ids.length} of ${MOST}`;
}
// after something is taken off the board it can be put back, until the page is left
let before = null;
function say(text) { said.textContent = text; said.hidden = !text; }
function change(next) {
  before = ids; ids = next;
  say(keep(ids) ? "" : "This browser does not let Folio keep the board, so the change lasts until you leave the page.");
  undo.hidden = false; bar();
}
async function card(id) {
  const box = document.createElement("article");
  box.className = "pin";
  box.innerHTML = `<header><h2></h2><button type="button" class="x" aria-label="Remove from the board">×</button></header><div class="reply"><div class="chart-wait">Opening the answer</div></div>`;
  const title = box.querySelector("h2"), out = box.querySelector(".reply"), x = box.querySelector(".x");
  x.hidden = shared;
  x.addEventListener("click", () => { change(ids.filter((i) => i !== id)); box.remove(); undo.focus(); });
  grid.append(box);
  fill(id, title, out);
}
async function fill(id, title, out) {
  const rec = await savedAnswer(id);
  const failed = (message, again) => {
    title.textContent = again ? "Not opened" : "Not available"; out.innerHTML = `<p class="note"></p>${again ? '<button type="button" class="share">Try again</button>' : ""}`; out.firstChild.textContent = message;
    out.querySelector("button")?.addEventListener("click", () => { out.innerHTML = '<div class="chart-wait">Opening the answer</div>'; fill(id, title, out); });
  };
  if (rec.error) { failed(rec.error.message, rec.error.again); return; }
  title.innerHTML = "<a></a>";
  Object.assign(title.firstChild, { href: `/a/${id}`, textContent: (rec.follow_up && rec.answers[0].title) || rec.asked });
  try { render(out, rec, { last: false }); } catch (e) { console.error("answer not drawn", e); failed("This answer could not be shown.", false); }
}
share.addEventListener("click", () => shareLink(share, "A Folio board", boardUrl(ids)));
clear.addEventListener("click", () => { change([]); grid.innerHTML = ""; undo.focus(); });
undo.addEventListener("click", () => {
  ids = before; undo.hidden = true;
  say(keep(ids) ? "" : "This browser does not let Folio keep the board.");
  bar(); grid.innerHTML = ""; ids.forEach(card);
});
// a shared board joins your own; when the two do not fit together, what happens is yours to choose
function join(list) {
  if (keep(list)) location.href = "/board/"; else say("This browser does not let Folio keep the board.");
}
keepIt.addEventListener("click", () => {
  const own = pins(), more = ids.filter((id) => !own.includes(id)), room = MOST - own.length;
  if (more.length <= room) { join([...own, ...more]); return; }
  say(`Your board already holds ${own.length} of ${MOST} answers: there is room for ${room || "none"} of these ${more.length}.`);
  choice.innerHTML = `${room ? `<button type="button" class="share">Add the first ${room}</button>` : ""}<button type="button" class="share">Replace my board</button>`;
  const buttons = [...choice.children];
  if (room) buttons[0].addEventListener("click", () => join([...own, ...more.slice(0, room)]));
  buttons.at(-1).addEventListener("click", () => join(ids));
  choice.hidden = false; keepIt.hidden = true; buttons[0].focus();
});
bar();
ids.forEach(card);
reveal();
