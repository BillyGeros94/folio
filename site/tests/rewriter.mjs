// A small stand-in for Cloudflare's HTMLRewriter, for the tests and the local server: the two things /a/<id> uses,
// the text of <title> and the content of a <meta> chosen by one attribute. Values are escaped as Cloudflare's are.
const text = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;");

export class HTMLRewriter {
  rules = [];
  on(selector, handler) { this.rules.push([selector, handler]); return this; }
  transform(response) {
    const work = async () => {
      let html = await response.text();
      for (const [selector, handler] of this.rules) {
        if (selector === "title") {
          handler.element({ setInnerContent: (v) => { html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${text(v)}</title>`); } });
          continue;
        }
        const [, name, value] = /^meta\[([\w:-]+)="([^"]+)"\]$/.exec(selector);
        const tag = new RegExp(`(<meta ${name}="${value}" content=")[^"]*(")`);
        if (!tag.test(html)) throw new Error(`no element for ${selector}`);
        handler.element({ setAttribute: (_k, v) => { html = html.replace(tag, (_m, a, b) => a + attr(v) + b); } });
      }
      return new TextEncoder().encode(html);
    };
    const body = new ReadableStream({ async start(c) { try { c.enqueue(await work()); c.close(); } catch (e) { c.error(e); } } });
    return new Response(body, { status: response.status, headers: response.headers });
  }
}
