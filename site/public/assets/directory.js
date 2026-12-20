// The companies and countries Folio covers and the newest reports it has read: from the service, or, while that starts,
// the copy kept with the site (assets/data, written by make_directory.py). A row that is not whole is left out, so one bad
// row never takes the rest with it. Also: opening a saved answer, with what went wrong said as it is.
const held = {};
const WHOLE = {
  companies: (r) => Array.isArray(r) && typeof r[0] === "string" && r[0],
  countries: (r) => /^[A-Z]{2}$/.test(r?.code) && r.name && r.companies > 0,
  latest: (r) => r?.company && r.filed && r.country,
};
const TIDY = { countries: (r) => ({ ...r, sec: r.sec || 0, largest: Array.isArray(r.largest) ? r.largest.filter(Boolean) : [] }) };
const whole = (part, rows) => (Array.isArray(rows) ? rows.filter(WHOLE[part]).map(TIDY[part] || ((r) => r)) : []);

export function directory(part) {
  return held[part] ??= (async () => {
    try {
      const r = await fetch(`/api/directory?part=${part}`, { signal: AbortSignal.timeout(2500) }), rows = whole(part, (await r.json()).rows);
      if (rows.length) return rows;
    } catch { /* starting, or offline: the copy */ }
    const r = await fetch(`/assets/data/${part}.json`, { signal: AbortSignal.timeout(20000) }), rows = r.ok ? whole(part, await r.json()) : [];
    if (!rows.length) throw new Error(`no ${part}`);
    return rows;
  })().catch((e) => { delete held[part]; throw e; });
}
// How many companies each register gives. Japan's and Korea's own registers cover their companies that do not file with
// the SEC; every other company outside the SEC files in the European format.
export function registers(countries) {
  const all = countries.reduce((n, c) => n + c.companies, 0), sec = countries.reduce((n, c) => n + c.sec, 0);
  const own = (code) => { const c = countries.find((x) => x.code === code); return c ? c.companies - c.sec : 0; };
  return { SEC: sec, ESEF: all - sec - own("JP") - own("KR"), EDINET: own("JP"), OpenDART: own("KR") };
}

// is this a reply that can be shown?
export const sound = (j) => Boolean(j && (j.kind === "answer" ? Array.isArray(j.answers) && j.answers.length : ["ask_back", "decline", "busy"].includes(j.kind) && j.text));

// A saved answer, or {error: {code, message, again}}; `again`: worth another try.
export async function savedAnswer(id) {
  let r;
  try { r = await fetch(`/api/answer?id=${id}`, { signal: AbortSignal.timeout(20000) }); }
  catch { return { error: { code: "offline", message: "The answer could not be opened. Check the connection and try again.", again: true } }; }
  const j = await r.json().catch(() => null);
  if (j?.error) return { error: { ...j.error, again: !["gone", "bad-id"].includes(j.error.code) } };
  return r.ok && sound(j) ? j : { error: { code: "unreadable", message: "The answer could not be opened just now. Try again in a minute.", again: true } };
}
