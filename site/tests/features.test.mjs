// Tracing, suggestions, the map's layout and the directory Function: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reportsFor, tracer } from "../public/assets/trace.js";
import { reportName, yearEnd } from "../public/assets/parts.js";
import { fragments, matches, partly } from "../public/assets/suggest.js";
import { bubbles, middle, questions, ratio, weight } from "../public/assets/worldmap.js";
import { EUROPE, LAND } from "../public/assets/land.js";
import { directory, registers, sound } from "../public/assets/directory.js";
import { clean } from "../public/assets/pins.js";
import { onRequestGet } from "../functions/api/directory.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const fixture = (n) => read(`fixtures/${n}.json`).answers[0];
const rep = (end, filed = "2026-01-01", company = "A") => ({ company, report: "10-K", period_end: end, filed, url: `https://x/${end}` });

test("a figure is tied to its own year's report when the reports end in exactly the years shown", () => {
  const s = [rep("2022-12-31"), rep("2023-12-31"), rep("2024-12-31")];
  const r = reportsFor(s, "A", 2023, [2022, 2023, 2024]);
  assert.equal(r.sure, true);
  assert.deepEqual(r.sources.map((x) => x.period_end), ["2023-12-31"]);
});

test("a later report can hold an earlier year, so a gap makes the candidates candidates", () => {
  // 2022 was restated in the 2024 report: no 2022 report among the sources
  const r = reportsFor([rep("2023-12-31"), rep("2024-12-31")], "A", 2022, [2022, 2023, 2024]);
  assert.equal(r.sure, false);
  assert.equal(r.sources.length, 2);
  // the newest year has only one report late enough
  const last = reportsFor([rep("2023-12-31"), rep("2024-12-31")], "A", 2024, [2022, 2023, 2024]);
  assert.deepEqual([last.sure, last.sources[0].period_end], [true, "2024-12-31"]);
});

test("the years a report supplied decide, whatever the date on its cover", () => {
  const s = [{ ...rep("2024-03-31"), years: [2022, 2023] }, { ...rep("2024-12-31"), years: [2024] }];      // a cover dated in the next year
  assert.deepEqual(reportsFor(s, "A", 2023, [2022, 2023, 2024]).sources.map((x) => x.period_end), ["2024-03-31"]);
  assert.deepEqual(reportsFor(s, "A", 2022, [2022, 2023, 2024]).sources.map((x) => x.period_end), ["2024-03-31"]);
  assert.equal(reportsFor(s, "A", 2021, [2022, 2023, 2024]), null);
  assert.equal(reportsFor([rep("2024-12-31"), rep("2025-12-31")], "A", 2023, [2023, 2024]).sure, false);        // dates alone prove nothing here
});

test("an SEC cover date is never called the year's end", () => {
  assert.equal(yearEnd(rep("2026-10-23")), null);
  assert.equal(yearEnd({ ...rep("2026-10-23"), year_end: "2026-09-26" }), "2026-09-26");
  assert.equal(reportName({ ...rep("2026-10-23"), years: [2025, 2026] }), "10-K 2026");
  const apple = fixture("multi").sources.at(-1);
  assert.deepEqual([apple.period_end, apple.year_end], ["2026-10-23", "2026-09-26"]);
});

test("a report that is not among the company's is never offered", () => {
  assert.equal(reportsFor([rep("2024-12-31")], "B", 2024, [2024]), null);
  assert.equal(reportsFor([rep("2023-12-31")], "A", 2024, [2024]), null);
});

test("real answers: headline, change, cells and chart marks", () => {
  const trend = fixture("trend"), t = tracer(trend);
  assert.deepEqual(t.tile(trend.tiles[0]).found.sources.map((s) => s.period_end), ["2025-12-31"]);
  assert.deepEqual(t.change(trend.tiles[0]).found.sources.map((s) => s.period_end), ["2024-12-31", "2025-12-31"]);
  assert.deepEqual(t.tile(trend.tiles[1]).found.sources.map((s) => s.period_end), ["2021-12-31", "2025-12-31"]);
  assert.equal(t.mark("", "2023", "").value, trend.table.rows.find((r) => r[0] === "2023")[1]);
  assert.equal(t.cell(0, 0), null);                              // the year itself is not a figure

  const oil = fixture("compare"), o = tracer(oil);
  assert.equal(o.tile(oil.tiles[0]).filed, "USD 284.3 bn");      // as Shell reported it
  assert.equal(o.mark("", 262.67, "Shell plc", "Revenue (EUR bn)").found.sources[0].company, "Shell plc");

  const usd = fixture("trend_USD"), u = tracer(usd);
  assert.equal(u.tile(usd.tiles[0]).filed, usd.table.rows.at(-1)[2]);

  const peers = fixture("peers"), p = tracer(peers);
  assert.equal(p.tile(peers.tiles[0]).found.sources[0].company, "Eurobank S.A.");
  assert.equal(p.tile(peers.tiles[1]), null);                    // a median of many companies has no one report
  assert.equal(p.tile(peers.tiles[2]), null);
  assert.equal(p.mark("Peers", 0.2276, 0), null);

  const macro = fixture("macro"), m = tracer(macro);
  assert.match(m.tile(macro.tiles[0]).found.sources[0].report, /World Bank/);
  assert.match(m.cell(0, 2).found.sources[0].report, /World Bank/);

  const price = fixture("price"), rank = fixture("ranking");
  assert.equal(tracer(price).cell(0, 1), null);                  // share prices: no report behind them
  assert.equal(tracer(rank).cell(0, 2), null);
  const screen = tracer(fixture("screen"));
  assert.equal(screen.cell(0, 1).priced, true);
});

const companies = read("../public/assets/data/companies.json"), countries = read("../public/assets/data/countries.json");
const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const index = companies.map(([name, ticker]) => ({ name, key: plain(name), ticker: String(ticker || "").toLowerCase().split(".")[0] }));
const first = (text) => matches(index, text)?.hits[0].name;

test("names are suggested from what is being typed, not from the words of a question", () => {
  assert.equal(first("Compare SAP and asml"), "ASML Holding N.V.");
  assert.match(first("revenue of l'ore"), /Oréal/);
  assert.match(first("aapl"), /^Apple/);
  assert.equal(matches(index, "ASML revenue"), null);
  assert.equal(matches(index, "Largest banks in "), null);
  assert.equal(matches(index, "inflation since"), null);
  assert.equal(matches(index, "ASML Holding N.V."), null);        // already whole
  assert.deepEqual(fragments("Compare Deutsche Tele"), ["Deutsche Tele", "Tele"]);
});

test("countries covered only through the SEC are said to be", () => {
  assert.equal(partly(countries, "largest German companies").code, "DE");
  assert.equal(partly(countries, "Irish companies by revenue").code, "IE");
  assert.equal(partly(countries, "companies in Greece"), null);
  assert.equal(partly(countries, "tell us about France"), null);
});

test("the maps: every country covered has its bubbles, in its place, and no two share one", () => {
  const codes = new Set(countries.map((c) => c.code));
  for (const view of ["all", "world", "europe"]) {
    const here = view === "europe" ? new Set([...codes].filter((c) => EUROPE.has(c))) : codes, at = bubbles(view, here), v = LAND[view];
    assert.deepEqual(Object.keys(at).sort(), [...here].sort(), view);
    const all = Object.values(at).flat();
    assert.equal(new Set(all.map((p) => p.join())).size, all.length, "a bubble belongs to one country");
    const W = v.east - v.west, H = W / ratio(v);
    for (const [x, y] of all) assert.ok(x > 0 && x < W + v.step && y > 0 && y < H, view);
    const x = (c) => middle(at[c])[0], y = (c) => middle(at[c])[1];
    assert.ok(x("GB") < x("SE") && y("SE") < y("GB") && x("IT") < x("GR") && x("ES") < x("FR"), "Europe in order");
    if (view !== "europe") assert.ok(x("US") < x("GB") && x("CN") < x("KR") && x("KR") < x("JP") && Math.abs(y("JP") - y("US")) < H * .08, "the world in order");
  }
  for (const c of countries) assert.ok(questions(c).length >= 1, c.code);
});

test("the maps follow the coverage: a country never covered before is drawn, and more companies weigh more", () => {
  const codes = new Set([...countries.map((c) => c.code), "TR", "SA", "SM"]), at = bubbles("all", codes);
  assert.ok(at.TR.length > 10 && at.SA.length > 10);
  assert.equal(at.SM.length, 1);                                  // too small for the grid: one bubble
  assert.equal(bubbles("all", new Set(["IT"])).SM, undefined);
  assert.ok(weight(1, 533) === 0 && weight(30, 533) < weight(300, 533) && weight(533, 533) === 1 && weight(1, 1) === 1);
});

test("the registers' counts add up to the companies covered", () => {
  const by = registers(countries), all = countries.reduce((n, c) => n + c.companies, 0);
  assert.equal(by.SEC + by.ESEF + by.EDINET + by.OpenDART, all);
  assert.deepEqual(by, { SEC: 1397, ESEF: 2477, EDINET: 230, OpenDART: 200 });       // as the How page says at 18 Dec 2026
});

test("only a whole reply is shown", () => {
  for (const j of [null, {}, { kind: "answer" }, { kind: "answer", answers: [] }, { kind: "ask_back" }, "x"]) assert.equal(sound(j), false);
  assert.ok(sound({ kind: "answer", answers: [{}] }) && sound({ kind: "decline", text: "No." }));
});

test("one broken row does not take the directory with it", async () => {
  const was = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ rows: [{ code: "GB" }, { code: "FR", name: "France", companies: 3 }, null] });
  try { assert.deepEqual(await directory("countries"), [{ code: "FR", name: "France", companies: 3, sec: 0, largest: [] }]); } finally { globalThis.fetch = was; }
});

test("a board keeps only real addresses, six at most", () => {
  assert.deepEqual(clean(["abcdefghjk", "abcdefghjk", "<script>", "x"]), ["abcdefghjk"]);
  assert.equal(clean(Array.from({ length: 9 }, (_, i) => `abcdefghj${"abcdefghj"[i]}`)).length, 6);
});

test("the directory: a part of the API's, and an empty list whenever the API cannot give it", async () => {
  const env = { FOLIO_API: "https://api.example", API_SECRET: "s" }, waitUntil = () => {};
  const get = async (part, api) => {
    globalThis.fetch = api;
    const res = await onRequestGet({ request: new Request(`https://site/api/directory?part=${part}`), env, waitUntil });
    return [res.status, await res.json()];
  };
  const ok = async (url, init) => { assert.equal(init.headers["X-Folio-Key"], "s"); return Response.json({ latest: [{ company: "A" }], companies: [], countries: [] }); };
  assert.deepEqual(await get("latest", ok), [200, { rows: [{ company: "A" }] }]);
  assert.deepEqual(await get("latest", async () => new Response("Not Found", { status: 404 })), [200, { rows: [] }]);
  assert.deepEqual(await get("latest", async () => { throw new Error("asleep"); }), [200, { rows: [] }]);
  assert.equal((await get("secrets", ok))[0], 400);
});
