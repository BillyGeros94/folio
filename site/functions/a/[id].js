// /a/<id>: a saved answer. The page is the home page, whose script opens the answer; this writes the question and its
// headline figure into the title and the link-preview tags, which previews read without running scripts.
import { load, preview, validId } from "../_lib/share.js";

export async function onRequestGet({ request, env, params }) {
  const url = new URL(request.url), id = String(params.id || "");
  if (!validId(id)) {                                     // not an address this site makes: the Not found page
    const missing = await env.ASSETS.fetch(new URL("/404", url));
    return new Response(missing.body, { status: 404, headers: missing.headers });
  }
  const page = await env.ASSETS.fetch(new URL("/", url));
  let record, read = true;
  try { record = await load(env, id); } catch (e) { read = false; console.error("a: not read", String(e)); }
  const headers = new Headers(page.headers);
  headers.set("X-Robots-Tag", "noindex");                 // a reader's question is for those given the link
  if (!record) return new Response(page.body, { status: read ? 404 : 503, headers });   // expired, or not readable just now: the page says which

  const { title, description } = preview(record), image = `${url.origin}/assets/share/answer.png`;
  const set = (value) => ({ element(el) { el.setAttribute("content", value); } });
  const res = new HTMLRewriter()
    .on("title", { element(el) { el.setInnerContent(`${title} · Folio`); } })
    .on('meta[name="description"]', set(description))
    .on('meta[property="og:title"]', set(title))
    .on('meta[property="og:description"]', set(description))
    .on('meta[property="og:url"]', set(`${url.origin}/a/${id}`))
    .on('meta[property="og:image"]', set(image))
    .on('meta[property="og:image:alt"]', set("Folio: an answer with its sources"))
    .on('meta[name="twitter:title"]', set(title))
    .on('meta[name="twitter:description"]', set(description))
    .on('meta[name="twitter:image"]', set(image))
    .transform(new Response(page.body, { status: 200, headers }));
  const out = new Headers(res.headers);
  out.set("Cache-Control", "public, max-age=300");
  return new Response(res.body, { status: 200, headers: out });
}
