"""The web API (api.py): a reply as JSON holds what the app shows, conversations follow on, bad requests are refused,
the secret is checked. A scripted model throughout: no API calls."""
import json
import math
from pathlib import Path

import pytest
from starlette.testclient import TestClient

import api
from agent.agent import Agent
from agent.llm import Busy
from tests.test_agent import FakeLLM, route
from tests.test_templates import db  # the small serving database, as a fixture

__all__ = ["db"]


@pytest.fixture
def con(db):                                              # noqa: F811
    c, _ = db
    c.execute("CREATE OR REPLACE TABLE aliases AS SELECT company_id, name AS alias, 'name' AS kind FROM companies "
              "WHERE company_id = canonical_id")
    return c


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("API_SECRET", raising=False)
    api._turns.clear()
    yield TestClient(api.app)
    api._agent = None
    api._turns.clear()


def use(agent):
    import time
    api._agent, api._loaded = agent, time.time()
    held = hasattr(agent, "con")
    api._covered[:] = [api._coverage(agent), api._directory(agent)] if held else [None, None]   # as api.agent() does at load
    api._report_years.clear()
    api._report_years.update(api._reports(agent) if held else {})
    return agent


def test_the_data_is_loaded_again_after_six_hours_and_a_failed_reload_keeps_the_old(monkeypatch):
    import time
    made = []

    class Stub:                                          # stands in for agent.agent.Agent
        def __init__(self, con):
            made.append(con)

    monkeypatch.setattr("agent.agent.Agent", Stub)
    monkeypatch.setattr("agent.data.connect", lambda path: f"con:{path}")
    monkeypatch.setattr(api, "serving_file", lambda: "serving")
    monkeypatch.setattr(api, "_coverage", lambda ag: {"companies": len(made)})
    monkeypatch.setattr(api, "_directory", lambda ag: {})
    monkeypatch.setattr(api, "_reports", lambda ag: {})
    api._agent = None
    first = api.agent()
    assert api.agent() is first and len(made) == 1                  # fresh: kept
    api._loaded = time.time() - api.RELOAD_SECONDS - 1
    second = api.agent()
    assert second is not first and len(made) == 2                   # stale: loaded again
    api._loaded = time.time() - api.RELOAD_SECONDS - 1
    monkeypatch.setattr(api, "serving_file", lambda: (_ for _ in ()).throw(OSError("dataset unreachable")))
    assert api.agent() is second and len(made) == 2                 # the reload failed: the old agent answers
    assert time.time() - api._loaded < 5                            # and it is not retried at every question
    api._agent = None


def strict(obj):
    """Valid JSON for a browser: no NaN or infinity anywhere."""
    json.dumps(obj, allow_nan=False)
    return obj


def test_an_answer_carries_the_apps_blocks(con, client):
    from agent.compose import layout
    use(Agent(con, FakeLLM([route("metric_trend", company="A", metric="revenue", from_year=2022, to_year=2023)]), write=False))
    r = client.post("/ask", json={"question": "Alpha revenue 2022 to 2023"})
    assert r.status_code == 200
    j = strict(r.json())
    assert j["kind"] == "answer" and j["conversation"] and len(j["answers"]) == 1
    a = j["answers"][0]
    direct = Agent(con, FakeLLM([route("metric_trend", company="A", metric="revenue", from_year=2022, to_year=2023)]),
                   write=False).ask("Alpha revenue 2022 to 2023")
    d = direct.answer
    lay = layout(d, api._agent.vals, api._agent.names, "en")
    assert j["text"] == direct.text and a["template"] == "metric_trend" and a["title"] == d.title
    assert a["tiles"] == [{"label": t.label, "value": t.value, "change": t.change, "direction": t.direction} for t in lay.tiles]
    assert a["lead"] == lay.lead and a["notes"] == list(d.notes)
    assert a["table"]["columns"] == [str(c) for c in d.table.columns] and len(a["table"]["rows"]) == len(d.table)
    assert (a["chart"] is not None) == (d.chart is not None and lay.show_chart)
    assert j["follow_ups"][0] == "What does this mean?"


def test_a_follow_up_uses_the_conversation(con, client):
    llm = FakeLLM([route("metric_trend", company="A", metric="revenue", from_year=2023, to_year=2023),
                   route("metric_trend", company="A", metric="net_income", from_year=2023, to_year=2023)])
    use(Agent(con, llm, write=False))
    first = client.post("/ask", json={"question": "Alpha revenue 2023"}).json()
    second = client.post("/ask", json={"question": "and its net income?", "conversation": first["conversation"]}).json()
    assert second["conversation"] == first["conversation"] and second["kind"] == "answer"
    prev = json.loads(llm.sent[1][2])["previous_turn"]
    assert prev["template"] == "metric_trend" and prev["params"]["company"] == "A"


def test_an_unknown_or_expired_conversation_starts_afresh(con, client, monkeypatch):
    llm = FakeLLM([route("metric_trend", company="A", metric="revenue", from_year=2023, to_year=2023)] * 2)
    use(Agent(con, llm, write=False))
    j = client.post("/ask", json={"question": "Alpha revenue 2023", "conversation": "nobody-has-this"}).json()
    assert j["conversation"] != "nobody-has-this" and "previous_turn" not in json.loads(llm.sent[0][2])
    monkeypatch.setattr(api, "KEEP_SECONDS", -1)                      # everything kept is now too old
    # (another wording: the agent keeps answers it has given, and the same question would not reach the model)
    k = client.post("/ask", json={"question": "Alpha's revenue in 2023", "conversation": j["conversation"]}).json()
    assert k["conversation"] != j["conversation"] and "previous_turn" not in json.loads(llm.sent[1][2])


def test_conversations_kept_are_capped(monkeypatch):
    api._turns.clear()
    monkeypatch.setattr(api, "KEEP_MAX", 3)
    ids = [api.remember(object()) for _ in range(5)]
    assert list(api._turns) == ids[2:] and api.recall(ids[0]) is None and api.recall(ids[4]) is not None
    api._turns.clear()


def test_ask_back_and_busy(con, client):
    con.execute("INSERT INTO aliases VALUES ('D', 'Betamax Holdings', 'name'), ('B', 'Betamax Holdings', 'name')")
    use(Agent(con, FakeLLM([]), write=False))
    j = client.post("/ask", json={"question": "Betamax Holdings revenue"}).json()
    assert j["kind"] == "ask_back" and len(j["options"]) == 2 and not j["yes_no"] and j["answers"] == []
    use(Agent(con, FakeLLM([Busy("quota")]), write=False))
    b = client.post("/ask", json={"question": "Alpha revenue"}).json()
    assert b["kind"] == "busy" and "try again" in b["text"] and b["follow_ups"] == []


@pytest.mark.parametrize("body,code", [
    ({"question": ""}, "no_question"), ({"question": "   "}, "no_question"), ({}, "no_question"),
    ({"question": 5}, "no_question"), ({"question": "x" * 501}, "too_long"),
    ({"question": "Alpha revenue", "currency": "XYZ"}, "bad_currency"),
    ({"question": "Alpha revenue", "conversation": "x" * 41}, "bad_conversation"),
    ({"question": "Alpha revenue", "conversation": 7}, "bad_conversation"),
    (["not", "an", "object"], "bad_json"),
])
def test_bad_requests_are_refused_before_the_agent(client, body, code):
    api._agent = None                       # nothing is loaded for a refused request
    r = client.post("/ask", json=body)
    assert r.status_code == 400 and r.json()["error"]["code"] == code and api._agent is None


def test_not_json_is_refused(client):
    r = client.post("/ask", content=b"{nope", headers={"content-type": "application/json"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "bad_json"


def test_the_secret_is_checked(con, client, monkeypatch):
    monkeypatch.setenv("API_SECRET", "s3cret")
    use(Agent(con, FakeLLM([route("metric_trend", company="A", metric="revenue", from_year=2023, to_year=2023)]), write=False))
    assert client.post("/ask", json={"question": "Alpha revenue 2023"}).status_code == 401
    assert client.post("/ask", json={"question": "Alpha revenue 2023"}, headers={"x-folio-key": "wrong"}).status_code == 401
    assert client.get("/coverage").status_code == 401
    assert client.get("/directory").status_code == 401
    ok = client.post("/ask", json={"question": "Alpha revenue 2023"}, headers={"x-folio-key": "s3cret"})
    assert ok.status_code == 200 and ok.json()["kind"] == "answer"
    assert client.get("/health").status_code == 200                  # the keep-awake ping needs no key


def test_health_coverage_and_chart_css(con, client):
    use(Agent(con, FakeLLM([]), write=False))
    h = client.get("/health").json()
    c = client.get("/coverage").json()
    assert h["ok"] and h["companies"] == c["companies"] > 0 and c["by_source"]
    css = client.get("/chart.css")
    assert css.status_code == 200 and css.headers["content-type"].startswith("text/css") and "fill" in css.text
    assert ".folio-chart" in css.text          # the site's chart box


def test_a_source_names_the_fiscal_year_end_and_the_years_it_supplied(con, client):
    use(Agent(con, FakeLLM([]), write=False))
    url, cid, fid = con.execute("""SELECT url, company_id, filing_id FROM filings JOIN figures USING (company_id, filing_id)
                                   WHERE url IS NOT NULL LIMIT 1""").fetchone()
    got = api.dated({"company": "X", "url": url})
    years, end = con.execute("SELECT list_sort(list(DISTINCT fiscal_year)), max(fiscal_year_end) FROM figures WHERE company_id = ? AND filing_id = ?",
                             [cid, fid]).fetchone()
    assert got["years"] == years and got["year_end"] == end.isoformat()
    assert api.dated({"url": "https://data.worldbank.org/x"}) == {"url": "https://data.worldbank.org/x", "year_end": None, "years": []}


def test_the_directory_lists_companies_countries_and_the_newest_annual_reports(con, client):
    use(Agent(con, FakeLLM([]), write=False))
    d = strict(client.get("/directory").json())
    n = con.execute("SELECT count(*) FROM companies WHERE company_id = canonical_id").fetchone()[0]
    assert len(d["companies"]) == n == sum(c["companies"] for c in d["countries"])
    assert all(0 <= c["sec"] <= c["companies"] and 1 <= len(c["largest"]) <= 3 for c in d["countries"])
    filed = [r["filed"] for r in d["latest"]]
    assert filed == sorted(filed, reverse=True)
    assert len({r["company"] for r in d["latest"]}) == len(d["latest"]) <= 12          # one report per company
    assert all(r["report"] in ("10-K", "20-F", "40-F") or r["report"].startswith("annual report") for r in d["latest"])


def test_health_never_touches_the_database_a_question_may_be_using(con, client):
    """Live on Render: its health check (every few seconds) queried DuckDB while a question ran, and DuckDB refused
    the second call ("connection is busy"), failing the question. The coverage is counted once, at load."""
    ag = use(Agent(con, FakeLLM([]), write=False))

    class Busy:
        def execute(self, *a, **k):
            raise RuntimeError("connection is busy with another call")

    real, ag.con = ag.con, Busy()
    try:
        h = client.get("/health")
        c = client.get("/coverage")
    finally:
        ag.con = real
    assert h.status_code == 200 and h.json()["ok"] and h.json()["companies"] > 0
    assert c.status_code == 200 and c.json()["by_source"]


def test_warming_loads_the_data_at_start_only_when_asked(monkeypatch):
    calls = []
    monkeypatch.setattr(api, "agent", lambda: calls.append(1))
    monkeypatch.delenv("FOLIO_WARM", raising=False)
    with TestClient(api.app) as c:                       # the context runs the start-up
        assert c.get("/").json()["service"] == "Folio API"
    assert calls == []
    monkeypatch.setenv("FOLIO_WARM", "1")
    with TestClient(api.app):
        import time
        for _ in range(50):
            if calls:
                break
            time.sleep(0.02)
    assert calls == [1]


def test_json_cleaning():
    import datetime
    import numpy as np
    assert api._clean([float("nan"), float("inf"), np.float64(1.5), np.int64(3), datetime.date(2026, 3, 4)]) == \
        [None, None, 1.5, 3, "2026-03-04"]
    assert api._clean({"a": (1, float("nan"))}) == {"a": [1, None]}
    import pandas as pd
    assert api._clean([pd.Timestamp("2026-03-04"), pd.Timestamp("2026-03-04 15:30")]) == ["2026-03-04", "2026-03-04T15:30:00"]


# ---- the real serving database: ten evaluation questions, one per template, routed as the evaluation expects ----

SERVING = Path("data/serving.duckdb")


def _ten():
    from evaluation.questions import QUESTIONS
    seen, out = set(), []
    for q in QUESTIONS:
        if q["kind"] == "answer" and q["template"] and not q["history"] and q["template"] not in seen:
            seen.add(q["template"])
            out.append(q)
    return out[:10]


@pytest.fixture(scope="module")
def real():
    if not SERVING.exists():
        pytest.skip("no data/serving.duckdb (python tools/hf_sync.py pull --only serving.duckdb)")
    from agent.data import connect
    return connect(SERVING, dynamic=None)


@pytest.mark.parametrize("q", _ten(), ids=lambda q: f"{q['id']}-{q['template']}")
def test_real_questions_match_what_the_app_shows(real, client, q):
    from agent.compose import layout
    from agent.templates import run
    script = lambda: FakeLLM([{"action": "template", "template": q["template"], "params": q["params"], "ask": None,   # noqa: E731
                               "decline_reason": None}] * 2)
    ag = use(Agent(real, script(), write=False))
    j = strict(client.post("/ask", json={"question": q["question"]}).json())
    direct = Agent(real, script(), write=False).ask(q["question"])
    assert j["kind"] == direct.kind == "answer", q["id"]
    assert j["text"] == direct.text and len(j["answers"]) == len(direct.answers)
    for got, a in zip(j["answers"], direct.answers):
        lay = layout(a, ag.vals, ag.names, "en")
        assert got["template"] == a.template and got["title"] == a.title
        assert got["tiles"] == [{"label": t.label, "value": t.value, "change": t.change, "direction": t.direction}
                                for t in lay.tiles]
        assert (got["table"] or {"rows": []})["rows"].__len__() == len(a.table)
        assert [s["url"] for s in got["sources"]] == ([str(u) for u in a.sources["url"]] if "url" in a.sources else [])
        if lay.show_chart and a.chart is not None:                   # the chart the app draws: the template run light
            assert got["chart"]["data"] == json.loads(a.chart.to_json())["data"]
            assert got["chart"]["layout"]["paper_bgcolor"] == "rgba(0,0,0,0)"
            if q["template"] != "screen":                            # running the template again gives the same chart
                light = run(real, ag.vals, a.template, a.params, mode="light").chart
                assert got["chart"]["data"] == json.loads(light.to_json())["data"]
        else:
            assert got["chart"] is None
        for row in (got["table"] or {"rows": []})["rows"]:
            assert not any(isinstance(v, float) and math.isnan(v) for v in row)


def test_a_screen_with_a_percent_condition_keeps_its_chart(real, client):
    """2026-12-19: the app's Chart tab runs the template again with the answer's params, and a screen's do not pass
    validation twice (a 'threshold' key is added); the API uses the chart the agent built."""
    from evaluation.questions import QUESTIONS
    q = next(x for x in QUESTIONS if x["id"] == "N04")
    use(Agent(real, FakeLLM([{"action": "template", "template": "screen", "params": q["params"], "ask": None,
                              "decline_reason": None}] * 2), write=False))
    j = strict(client.post("/ask", json={"question": q["question"]}).json())
    assert j["kind"] == "answer" and j["answers"][0]["template"] == "screen" and j["answers"][0]["chart"]


def test_each_models_time_and_tokens_come_beside_the_reply(con, client):
    llm = FakeLLM([route("metric_trend", company="A", metric="revenue", from_year=2022, to_year=2023)] * 2)
    inner = llm.chat
    llm.chat = lambda *a, **k: (inner(*a, **k)[0], {"prompt_tokens": 900, "completion_tokens": 100})
    use(Agent(con, api.metered(llm), write=False))
    first = client.post("/ask", json={"question": "Alpha revenue 2022 to 2023"}).json()
    assert list(first["spent"]) == ["Plan · gpt-oss-120b"]
    assert first["spent"]["Plan · gpt-oss-120b"]["tokens"] == 1000 and first["spent"]["Plan · gpt-oss-120b"]["ms"] >= 0
    assert first["kind"] == "answer"


def test_a_busy_model_is_timed_too_and_the_reply_is_the_same(con, client):
    use(Agent(con, api.metered(FakeLLM([Busy("quota")])), write=False))
    j = client.post("/ask", json={"question": "Alpha revenue"}).json()
    assert j["kind"] == "busy" and j["spent"]["Plan · gpt-oss-120b"]["tokens"] == 0
