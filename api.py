"""Folio's web API: the agent behind HTTP, for the site (site/, on Cloudflare Pages).

The agent, the templates, the checks and the data are untouched: this file only turns a Reply into JSON, holding the
blocks the site shows. The site's Cloudflare Function calls it with a shared secret;
visitors never reach it directly.

    POST /ask        {"question": str, "conversation": str | null, "currency": "EUR" | "USD" | ...}
    GET  /health     {"ok": true, "companies": int, "filed": "YYYY-MM-DD"}   (no secret: the keep-awake ping)
    GET  /coverage   the numbers the home and How pages show
    GET  /directory  the companies and countries covered and the newest annual reports (see _directory)
    GET  /chart.css  the charts' dark colours (agent.charts.chart_css), for the site's stylesheet

A reply (POST /ask):

    {
      "conversation": str,            # send it back with the next question to follow up (kept 6 hours)
      "kind": "answer" | "ask_back" | "decline" | "busy",
      "text": str,                    # the note (checked numbers only), the question asked back, or why not
      "question": str,                # the question as answered (a clarification joined to it)
      "seconds": float,
      "options": [str],               # ask_back: the candidates, as buttons
      "yes_no": bool,                 # ask_back with one candidate: "Yes, <name>" / "No, another company"
      "answers": [{                   # kind "answer": one per thing asked
        "title": str, "template": str, "params": {...},
        "tiles": [{"label": str, "value": str, "change": str, "direction": -1 | 0 | 1}],
        "lead": "chart" | "table" | "tiles",          # which block comes first
        "chart": {plotly figure JSON} | null,           # drawn light; /chart.css gives the dark colours
        "chart_title": str,                             # the chart's title as text (phones show it above the chart)
        "table": {"columns": [str], "rows": [[...]]} | null,    # "5-year trend" cells are lists: sparklines
        "sources": [{"company", "report", "period_end", "filed", "url", "year_end", "years"}],   # see _reports
        "notes": [str]
      }],
      "lanes": [int, int, int, int],  # reports read per lane: SEC, ESEF, EDINET, OpenDART (the site's reading lanes)
      "other_sources": [str],         # series or prices read besides reports ("World Bank", "prices")
      "follow_ups": [str]             # suggested next questions
    }

Beside it, for the site's own server only (it takes it out before the visitor's browser):

      "spent": {"Plan · <model>": {"ms": int, "tokens": int, "calls": int}, ...}      # what the question's model calls took

Errors: {"error": {"code": str, "message": str}} with 400 (bad request), 401 (no or wrong secret), 503 (loading).

Environment: API_SECRET (required when set: the X-Folio-Key header must match), HF_TOKEN and HF_DATASET (the serving
database from the private dataset; without them data/serving.duckdb), GROQ_API_KEY.
Served on Render from deploy/Dockerfile. Run locally: uvicorn api:app --port 7860
"""

from __future__ import annotations

import hmac
import json
import math
import os
import re
import secrets
import threading
import time
from collections import OrderedDict
from contextlib import asynccontextmanager
from pathlib import Path

from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

MAX_QUESTION = 500                  # characters; no real question is longer
KEEP_SECONDS = 6 * 3600             # a conversation's last reply is kept this long
KEEP_MAX = 2000                     # and at most this many conversations (oldest dropped first)
CURRENCIES = ("EUR", "USD", "GBP", "CHF", "SEK", "DKK", "NOK", "PLN", "JPY")   # the site's currency menu

RELOAD_SECONDS = 6 * 3600          # the data is loaded again this often (a weekday update's data within 6 hours)

_agent = None
_loaded = 0.0
_covered: list = [None, None]              # coverage and directory of the loaded data (see covered)
_report_years: dict = {}                   # report address -> (fiscal year end, fiscal years supplied), see _reports
_agent_lock = threading.Lock()
_turns: OrderedDict[str, tuple[float, object]] = OrderedDict()
_turns_lock = threading.Lock()


def serving_file() -> Path:
    """The serving database: from the private Hugging Face dataset when the keys are set (read-only token), else
    the local file."""
    from agent.data import SERVING
    token, repo = os.environ.get("HF_TOKEN"), os.environ.get("HF_DATASET")
    if not (token and repo):
        return SERVING
    from huggingface_hub import hf_hub_download
    return Path(hf_hub_download(repo, "serving.duckdb", repo_type="dataset", token=token, local_dir="data/hf"))


_spent = threading.local()                 # the model calls of the question this thread is answering


def metered(llm):
    """Adds up each model's time and tokens per question, around the agent's own chat(): the agent is unchanged.
    The waiting for the minute's limit is part of the time, as the visitor feels it."""
    from agent.llm import ROUTER
    chat = llm.chat

    def timed(model, *args, **kwargs):
        start, tokens = time.time(), 0
        try:
            text, usage = chat(model, *args, **kwargs)
            tokens = int((usage or {}).get("prompt_tokens", 0) or 0) + int((usage or {}).get("completion_tokens", 0) or 0)
            return text, usage
        finally:
            step = f"{'Plan' if model == ROUTER else 'Write'} · {str(model).split('/')[-1]}"
            m = getattr(_spent, "models", {}).setdefault(step, {"ms": 0, "tokens": 0, "calls": 0})
            m["calls"] += 1
            m["ms"] += round((time.time() - start) * 1000)
            m["tokens"] += tokens

    llm.chat = timed
    return llm


def agent():
    """One agent for every visitor, shared (it answers one question at a time, agent.Agent.follow). Loaded
    again after RELOAD_SECONDS: a weekday update's data within 6 hours (the dataset file is
    downloaded again only when it changed). A failed reload keeps the agent it has."""
    global _agent, _loaded
    with _agent_lock:
        stale = _agent is not None and time.time() - _loaded > RELOAD_SECONDS
        if _agent is None or stale:
            from agent.agent import Agent
            from agent.data import connect
            try:
                fresh = Agent(connect(serving_file()))
                if getattr(fresh, "llm", None) is not None:
                    metered(fresh.llm)
                cov, held, years = _coverage(fresh), _directory(fresh), _reports(fresh)   # once here, before any question uses the connection
                _agent, _covered[:] = fresh, [cov, held]
                _report_years.clear()
                _report_years.update(years)
            except Exception:                    # noqa: BLE001 - the data could not be reached: keep the old one
                if _agent is None:
                    raise
            _loaded = time.time()
        return _agent


def covered() -> dict:
    """The coverage of the loaded data. Counted when the data loads: the agent's DuckDB connection takes one call at
    a time and refuses a second (health checks arrive while a question runs), so the routes never query it."""
    agent()
    return _covered[0]


# ---- the conversation: the last reply, kept on the server (a Reply holds tables; it never travels) ----

def remember(reply, conversation: str | None = None) -> str:
    cid = conversation or secrets.token_urlsafe(12)
    now = time.time()
    with _turns_lock:
        _turns[cid] = (now, reply)
        _turns.move_to_end(cid)
        while _turns and (len(_turns) > KEEP_MAX or now - next(iter(_turns.values()))[0] > KEEP_SECONDS):
            _turns.popitem(last=False)
    return cid


def recall(conversation: str | None):
    if not conversation:
        return None
    with _turns_lock:
        got = _turns.get(conversation)
    if got is None or time.time() - got[0] > KEEP_SECONDS:
        return None
    return got[1]


# ---- a Reply as JSON: the blocks the site draws ----

def _clean(v):
    """JSON-safe: NaN and infinities become null, dates ISO, numpy numbers plain."""
    if isinstance(v, float):
        return None if math.isnan(v) or math.isinf(v) else v
    if isinstance(v, (list, tuple)):
        return [_clean(x) for x in v]
    if isinstance(v, dict):
        return {str(k): _clean(x) for k, x in v.items()}
    if hasattr(v, "isoformat"):
        if hasattr(v, "hour") and (v.hour, v.minute, v.second, getattr(v, "microsecond", 0)) == (0, 0, 0, 0):
            return v.date().isoformat()          # a filing date read as midnight: the date alone
        return v.isoformat()
    if hasattr(v, "item"):                      # numpy scalars
        return _clean(v.item())
    return v


def frame(df) -> dict | None:
    if df is None or df.empty:
        return None
    return {"columns": [str(c) for c in df.columns],
            "rows": [[_clean(v) for v in row] for row in df.itertuples(index=False, name=None)]}


def chart(a, ag) -> tuple[dict | None, str]:
    """The answer's chart, as the agent built it (always in the light theme; chart_css() gives the dark colours). The
    template is not run again for it: a screen's answer params do not pass validation a second time (2026-12-19: a
    "net margin above 30%" condition gains a 'threshold' key). Then the site's layout touches
    (transparent ground, the room each chart made, automargin), on a copy."""
    import plotly.graph_objects as go
    if a.chart is None:
        return None, ""
    fig = go.Figure(a.chart)
    lay = fig.layout.margin
    fig.update_layout(paper_bgcolor="rgba(0,0,0,0)", plot_bgcolor="rgba(0,0,0,0)",
                      margin={"t": max(56, lay.t or 0), "b": max(16, lay.b or 0), "l": 16, "r": max(24, lay.r or 0)})
    fig.update_xaxes(automargin=True)
    fig.update_yaxes(automargin=True)
    title = re.sub(r"<br\s*/?>", " ", str(fig.layout.title.text or ""))
    return json.loads(fig.to_json()), title


def dated(source: dict) -> dict:
    """A source with its fiscal year end and the fiscal years whose figures it supplied (none for a macro release)."""
    end, years = _report_years.get(source.get("url"), (None, []))
    return {**source, "year_end": end, "years": years}


def answer_json(a, reply, ag) -> dict:
    from agent.compose import layout
    lay = layout(a, ag.vals, ag.names, "en")
    lead = "table" if getattr(reply, "lead", "") == "table" and not a.table.empty else lay.lead
    fig, title = chart(a, ag) if lay.show_chart else (None, "")
    sources = frame(a.sources)
    return {
        "title": a.title, "template": a.template, "params": _clean(a.params),
        "tiles": [{"label": t.label, "value": t.value, "change": t.change, "direction": t.direction} for t in lay.tiles],
        "lead": lead, "chart": fig, "chart_title": title, "table": frame(a.table),
        "sources": [dated(dict(zip(sources["columns"], r))) for r in sources["rows"]] if sources else [],
        "notes": list(a.notes),
    }


def reply_json(reply, ag, conversation: str) -> dict:
    from agent import lanes
    from agent.suggest import follow_ups
    answer = reply.kind == "answer"
    out = {
        "conversation": conversation, "kind": reply.kind, "text": reply.text,
        "question": getattr(reply, "question", "") or "", "seconds": round(float(reply.seconds or 0), 1),
        "options": list(reply.options) if reply.kind == "ask_back" else [],
        "yes_no": reply.kind == "ask_back" and len(reply.options) == 1,
        "answers": [answer_json(a, reply, ag) for a in reply.answers] if answer else [],
        "lanes": lanes.lane_counts(reply.answers) if answer else [0, 0, 0, 0],
        "other_sources": lanes.other_sources(reply.answers) if answer else [],
        "follow_ups": [],
    }
    if answer:
        nxt = follow_ups(reply, ag.names, ag.vals, "en")
        out["follow_ups"] = (["What does this mean?"] if reply.answers else []) + nxt
    elif reply.kind == "decline" and reply.answer is not None:
        out["follow_ups"] = list(reply.answer.ask_next)
    return out


# ---- HTTP ----

def error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


def allowed(request: Request) -> bool:
    want = os.environ.get("API_SECRET")
    if not want:
        return True                             # local runs and tests
    got = request.headers.get("x-folio-key", "")
    return hmac.compare_digest(got.encode(), want.encode())


async def ask(request: Request):
    if not allowed(request):
        return error(401, "unauthorised", "Wrong or missing key.")
    try:
        body = await request.json()
    except (ValueError, UnicodeDecodeError):
        return error(400, "bad_json", "The request is not JSON.")
    if not isinstance(body, dict):
        return error(400, "bad_json", "The request is not a JSON object.")
    question = body.get("question")
    if not isinstance(question, str) or not question.strip():
        return error(400, "no_question", "Ask a question.")
    if len(question) > MAX_QUESTION:
        return error(400, "too_long", f"Questions are at most {MAX_QUESTION} characters.")
    currency = body.get("currency") or "EUR"
    if currency not in CURRENCIES:
        return error(400, "bad_currency", "Unknown currency.")
    conversation = body.get("conversation")
    if conversation is not None and (not isinstance(conversation, str) or len(conversation) > 40):
        return error(400, "bad_conversation", "Unknown conversation.")
    from starlette.concurrency import run_in_threadpool

    def work():
        ag = agent()
        prev = recall(conversation)
        _spent.models = {}
        reply = ag.follow(question.strip(), prev, currency=currency)
        cid = remember(reply, conversation if prev is not None else None)
        return {**reply_json(reply, ag, cid), "spent": _spent.models}

    return JSONResponse(await run_in_threadpool(work))


def _coverage(ag) -> dict:
    """What the data covers."""
    con = ag.con
    n, k, y, y0 = con.execute("""SELECT count(*), count(DISTINCT country), max(last_year), min(first_year) FROM companies
                                 WHERE company_id = canonical_id""").fetchone()
    filed = con.execute("SELECT max(filed) FROM filings").fetchone()[0]
    by = con.execute("""SELECT split_part(company_id, ':', 1) AS s, count(*), min(first_year) FROM companies
                        WHERE company_id = canonical_id GROUP BY 1 ORDER BY 2 DESC""").fetchall()
    return _clean({"companies": n, "countries": k, "year": y, "first_year": y0, "filed": filed,
                   "by_source": [{"source": s, "companies": c, "first_year": f} for s, c, f in by]})


def _reports(ag) -> dict:
    """{address: (fiscal year end, [fiscal years supplied])} of every report a figure was read from. filings.period_end
    is not the year's end for most SEC filings: it is the cover page's date, weeks after it."""
    return {url: (end.isoformat(), list(years)) for url, end, years in ag.con.execute("""
        SELECT l.url, max(f.fiscal_year_end), list_sort(list(DISTINCT f.fiscal_year))
        FROM filings l JOIN figures f USING (company_id, filing_id)
        WHERE l.url IS NOT NULL AND f.fiscal_year_end IS NOT NULL GROUP BY 1""").fetchall()}


def _directory(ag) -> dict:
    """What the site's suggestions, map and latest filings show:

    companies  [[name, ticker, country, sector, latest fiscal year]], largest market value first
    countries  [{code, name, companies, sec (how many of them file with the SEC), largest: [names], inflation: bool}]
    latest     [{company, country, report, period_end, filed, url}]: the newest annual reports, one per company
    """
    con = ag.con
    companies = con.execute("""SELECT name, ticker, country, sector, last_year FROM companies WHERE company_id = canonical_id
                               ORDER BY market_value DESC NULLS LAST, name""").fetchall()
    countries = con.execute("""
        SELECT c.country, k.name, count(*) AS n, count(*) FILTER (WHERE c.company_id LIKE 'CIK:%'),
               list(c.name ORDER BY c.market_value DESC NULLS LAST, c.name)[1:3],
               EXISTS (SELECT 1 FROM macro m WHERE m.area = c.country AND m.indicator = 'inflation')
        FROM companies c JOIN countries k USING (country) WHERE c.company_id = c.canonical_id
        GROUP BY 1, 2 ORDER BY n DESC, k.name""").fetchall()
    latest = con.execute("""
        SELECT name, country, form, period_end, filed, url FROM (
            SELECT c.name, c.country, c.market_value, l.form, l.period_end, l.filed, l.url,
                   row_number() OVER (PARTITION BY c.company_id ORDER BY l.filed DESC, l.period_end DESC) AS k
            FROM filings l JOIN companies c USING (company_id)
            WHERE c.company_id = c.canonical_id AND l.url IS NOT NULL
              AND (l.form IN ('10-K', '20-F', '40-F') OR l.form LIKE 'annual report%'))
        WHERE k = 1 ORDER BY filed DESC, market_value DESC NULLS LAST, name LIMIT 12""").fetchall()
    return _clean({
        "companies": [list(r) for r in companies],
        "countries": [dict(zip(("code", "name", "companies", "sec", "largest", "inflation"), r)) for r in countries],
        "latest": [dict(zip(("company", "country", "report", "period_end", "filed", "url"), r)) for r in latest]})


async def health(request: Request):
    from starlette.concurrency import run_in_threadpool
    c = await run_in_threadpool(covered)
    return JSONResponse({"ok": True, "companies": c["companies"], "filed": c["filed"]})


async def coverage(request: Request):
    if not allowed(request):
        return error(401, "unauthorised", "Wrong or missing key.")
    from starlette.concurrency import run_in_threadpool
    return JSONResponse(await run_in_threadpool(covered))


async def directory(request: Request):
    if not allowed(request):
        return error(401, "unauthorised", "Wrong or missing key.")
    from starlette.concurrency import run_in_threadpool
    await run_in_threadpool(covered)
    return JSONResponse(_covered[1])


async def chart_css(request: Request):
    """The charts' dark colours (agent.charts.chart_css); light-dark() picks by the page's color-scheme."""
    from agent.charts import chart_css as css
    return Response(css(), media_type="text/css",
                    headers={"Cache-Control": "public, max-age=3600"})


async def index(request: Request):
    return JSONResponse({"service": "Folio API", "site": "the questions come through the Folio website"})


def warm():
    """FOLIO_WARM=1 (the Docker image): the data is loaded at start, not at the first visitor's question."""
    if os.environ.get("FOLIO_WARM") == "1":
        threading.Thread(target=agent, daemon=True).start()


@asynccontextmanager
async def lifespan(app):
    warm()
    yield


app = Starlette(lifespan=lifespan, routes=[
    Route("/", index, methods=["GET"]),
    Route("/ask", ask, methods=["POST"]),
    Route("/health", health, methods=["GET"]),
    Route("/coverage", coverage, methods=["GET"]),
    Route("/directory", directory, methods=["GET"]),
    Route("/chart.css", chart_css, methods=["GET"]),
])
