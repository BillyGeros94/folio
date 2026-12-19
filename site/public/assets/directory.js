// The companies and countries Folio covers and the newest reports it has read: from the service, or, while that starts,
// the copy kept with the site (assets/data, written by make_directory.py).
const held = {};
export function directory(part) {
  return held[part] ??= (async () => {
    try {
      const r = await fetch(`/api/directory?part=${part}`, { signal: AbortSignal.timeout(2500) }), j = await r.json();
      if (Array.isArray(j.rows) && j.rows.length) return j.rows;
    } catch { /* starting, or offline: the copy */ }
    return (await fetch(`/assets/data/${part}.json`)).json();
  })().catch((e) => { delete held[part]; throw e; });
}
