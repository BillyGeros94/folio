// folio-keep-awake: a Cloudflare Worker on a 10-minute schedule that asks Folio's API for /health, so the Render
// service (which sleeps after 15 idle minutes) is awake when a visitor asks. /health never queries the data, so the
// ping costs nothing. Deployed apart from the Pages site (Pages Functions cannot run on a schedule).
const HEALTH = "https://folio-api-2nx7.onrender.com/health";

export default {
  async scheduled(_event, _env, ctx) {
    ctx.waitUntil((async () => {
      const t0 = Date.now();
      try {
        const res = await fetch(HEALTH, { signal: AbortSignal.timeout(60_000) });
        console.log(JSON.stringify({ status: res.status, ms: Date.now() - t0 }));
      } catch (e) {
        console.error("keep-awake: no answer", String(e));
      }
    })());
  },
};
