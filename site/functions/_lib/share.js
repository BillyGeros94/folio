// Saved answers: every answered question is kept under an unlisted address (/a/<id>) so it can be shared. Only what
// the API itself answered is ever saved, so nobody can publish an invented answer under Folio's address.
//
// Binding: ANSWERS (KV). Without it the site works and simply offers no Share button.
export const KEEP_DAYS = 180, RENEW_DAYS = 30;
const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";          // no 0/o, 1/l
export const validId = (id) => /^[a-km-np-z2-9]{10}$/.test(String(id || ""));

// The same question with the same answer has the same address.
export async function answerId(record) {
  const bytes = new TextEncoder().encode(JSON.stringify([record.asked, record.text, record.answers]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash.slice(0, 10), (b) => ALPHABET[b % 32]).join("");
}

// What is kept: the question and the answer. Not the conversation's key, which would let a reader of the link
// continue someone else's conversation.
export function toRecord(reply, { asked, followUp, now = new Date() }) {
  return {
    kind: "answer", asked, follow_up: Boolean(followUp), text: reply.text, answers: reply.answers,
    lanes: reply.lanes, other_sources: reply.other_sources,
    // "What does this mean?" needs the conversation; the other suggestions name their company or country
    follow_ups: (reply.follow_ups || []).filter((q) => !/^what does this mean/i.test(q)),
    saved: now.toISOString().slice(0, 10),
  };
}

// The address of the saved answer, or null when it was not saved: then no link is offered.
export async function save(env, reply, about) {
  if (!env.ANSWERS || reply?.kind !== "answer" || !reply.answers?.length) return null;
  try {
    const record = toRecord(reply, about), id = await answerId(record);
    // given again a month or more later, it is written again, so its 180 days start anew
    const held = await env.ANSWERS.get(`a:${id}`, "json");
    if (!held || !(Date.parse(record.saved) - Date.parse(held.saved) < RENEW_DAYS * 86_400_000)) {
      await env.ANSWERS.put(`a:${id}`, JSON.stringify(record), { expirationTtl: KEEP_DAYS * 86400 });
    }
    return id;
  } catch (e) {
    console.error("share: not saved", String(e));
    return null;
  }
}

// The saved answer, or null when there is none. Throws when the store cannot be read: that is not "no longer saved".
export async function load(env, id) {
  if (!env.ANSWERS || !validId(id)) return null;
  const record = await env.ANSWERS.get(`a:${id}`, "json");
  return record?.answers?.length ? record : null;
}

const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

// The link preview's words: the question (a follow-up like "and its net margin?" says nothing alone, so the answer's
// own title), the headline figure, then the start of the summary.
export function preview(record) {
  const first = record.answers[0], tile = first.tiles?.[0];
  const subject = cut((record.follow_up && first.title) || record.asked, 90);
  const text = String(record.text || "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  return {
    title: tile ? `${subject} · ${tile.label}: ${tile.value}` : subject,
    description: cut(text, 200) || "Every figure comes with its source.",
  };
}
