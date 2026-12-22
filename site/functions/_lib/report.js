// Tells the private analytics what happened to a question: the result, the wait, each model's time and tokens, the
// kind of analysis and the question's text (kept there for 90 days, without emails or phone numbers). Nothing about
// the visitor is sent. Without ANALYTICS_TOKEN nothing is sent, and a failure here never touches the reply.
const TO = "https://site-analytics.billymatrix7.workers.dev/event";
const NAMES = { answer: "answered", decline: "refused", ask_back: "asked back", busy: "busy" };

export function report(env, { name, ms, question, reply = null, spent = null }) {
  if (!env.ANALYTICS_TOKEN) return Promise.resolve();
  const models = spent && typeof spent === "object" ? spent : {};
  const template = String(reply?.answers?.[0]?.template || "").replace(/_/g, " ");
  const result = reply ? NAMES[reply.kind] || "answered" : name;
  const body = { app: "folio", kind: "ask", name: result, ok: Boolean(reply) && result !== "busy", ms, text: question,
    n: Object.values(models).reduce((n, m) => n + (Number(m?.tokens) || 0), 0),
    data: { topic: template && template[0].toUpperCase() + template.slice(1), models } };
  return fetch(TO, { method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${env.ANALYTICS_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((res) => { if (!res.ok) console.error("analytics refused the report", res.status); },
      (e) => console.error("analytics not reached", String(e)));
}
