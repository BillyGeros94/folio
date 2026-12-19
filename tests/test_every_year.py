"""A rise or fall in every year of a period (live, 2026-12-19): "Which Japanese companies cut debt every year since
2020?" went to a model-written query, which listed 21 companies once (EUR amounts: the yen had weakened, the debt had
not) and none minutes later. Now one fixed query in the reported currency, its parameters read from the words."""
import pytest

from agent.agent import Agent, measures_named
from agent.catalog import ParamError
from tests.test_agent import FakeLLM, con, route                                    # noqa: F401
from tests.test_templates import _fig, _small_revenues_compare, db, go              # noqa: F401

SQL = {"action": "sql", "template": None, "params": {}, "ask": None, "decline_reason": None}


def test_the_companies_that_rose_every_year_with_the_change_in_total(db):           # noqa: F811
    a = go(db, "every_year", metric="revenue", direction="rise", from_year=2021, to_year=2023)
    assert dict(a.rows) == {"A": pytest.approx(1.0), "B": pytest.approx(0.44)}       # D and E lack 2021, C has one year
    assert [k for k, _ in a.rows] == ["A", "B"] and list(a.table.columns)[-1] == "Change in total"
    assert a.text.startswith("2 of the 2 companies")
    assert {str(d)[:4] for d in a.sources.period_end} == {"2021", "2022", "2023"}      # every year's report, not only 2021's
    assert go(db, "every_year", metric="revenue", direction="rise", from_year=2022, to_year=2023, country="GR").rows \
        == [("E", pytest.approx(0.25)), ("B", pytest.approx(0.2))]                   # A2, the second listing of A, is not Greek
    a = go(db, "every_year", metric="net_income", direction="fall", from_year=2022, to_year=2023)
    assert a.rows == [("B", None)] and any("from or to a loss" in n for n in a.notes)


def test_none_is_said_with_how_many_were_checked_and_the_closest(db):               # noqa: F811
    a = go(db, "every_year", metric="revenue", direction="fall", from_year=2021, to_year=2023)
    assert a.kind == "no_data" and "None of the 2 companies" in a.text
    with pytest.raises(ParamError):
        go(db, "every_year", metric="revenue", direction="sideways")
    assert go(db, "every_year", metric="revenue", direction="rise", from_year=2023, to_year=2023).kind == "no_data"


def test_a_weaker_currency_is_not_a_fall(db):                                       # noqa: F811
    c, _ = db
    marks = ",".join("?" * 18)
    figs = [_fig("D", y, "total_equity", v, rate=r) for y, v, r in ((2021, 100.0, 1.0), (2022, 110.0, 1.5), (2023, 120.0, 2.0))]
    c.executemany(f"INSERT INTO figures VALUES ({marks})", figs)                     # EUR 100, 73, 60: up in dollars
    try:
        rose = go(db, "every_year", metric="total_equity", direction="rise", from_year=2021, to_year=2023)
        assert dict(rose.rows) == {"D": pytest.approx(0.2)}
        assert go(db, "every_year", metric="total_equity", direction="fall", from_year=2021, to_year=2023).kind == "no_data"
    finally:
        c.execute("DELETE FROM figures WHERE company_id = 'D' AND metric = 'total_equity'")


@pytest.mark.parametrize("first", [SQL, route("growth_compare", country="GR", metric="net_income", from_year=2020),
                                   route("every_year", metric="revenue", direction="fall")])
def test_the_same_question_gets_the_same_answer_whatever_the_router_replies(con, first):   # noqa: F811
    llm = FakeLLM([first])
    r = Agent(con, llm, write=False).ask("Which Greek companies grew revenue every year since 2022?")
    assert r.kind == "answer" and r.template == "every_year" and llm.usage.calls == 1
    assert (r.params["metric"], r.params["direction"], r.params["country"], r.params["from_year"], r.params["to_year"]) \
        == ("revenue", "rise", "GR", 2022, 2023)
    assert [k for k, _ in r.rows] == ["E", "B"]


@pytest.mark.parametrize("q", ["Which Greek companies grew revenue and cut debt every year since 2021?",
                               "Which companies with revenue above 10 bn grew profits every year since 2021?",
                               "Which of the 10 largest companies grew revenue every year since 2021?",
                               "Which companies raised their dividend yield every year since 2021?"])
def test_more_than_one_measure_stays_with_level_2(con, q):                          # noqa: F811
    r = Agent(con, FakeLLM([SQL, {"sql": None, "why": "x"}]), write=False).ask(q)
    assert r.kind == "decline" and r.route["action"] == "sql"


def test_the_measure_is_read_from_the_words():
    for q, want in [("cut debt every year", ["total_liabilities"]), ("cut debt to equity each year", ["debt_to_equity"]),
                    ("grew profits every year", ["net_income"]), ("grew operating profit every year", ["operating_income"]),
                    ("grew net interest income each year", ["net_interest_income"]), ("raised dividends every year", ["dividends_paid"]),
                    ("grew earnings per share every year", ["eps_basic"]), ("improved margins every year", ["net_margin"]),
                    ("grew cash flow every year", ["operating_cash_flow"]), ("grew revenue and profit", ["revenue", "net_income"])]:
        assert measures_named(q) == want, q


def test_a_group_s_growth_ends_at_the_year_most_have_reported(db):                  # noqa: F811
    """Live routing check, 2026-12-19: "fastest growing Greek companies since 2021" was measured to fiscal 2026, which a
    handful had filed, and found no company."""
    c, _ = db
    c.execute(f"INSERT INTO figures VALUES ({','.join('?' * 18)})", _fig("C", 2024, "revenue", 33.0, cur="EUR"))
    try:
        a = go(db, "growth_compare", country="GR", metric="revenue", from_year=2022)
        assert a.kind == "answer" and a.params["to_year"] == 2023 and [k for k, _ in a.rows] == ["E", "B"]
        assert go(db, "growth_compare", companies=["C"], metric="revenue", from_year=2023).params["to_year"] == 2024   # named: its own latest
    finally:
        c.execute("DELETE FROM figures WHERE company_id = 'C' AND fiscal_year = 2024")


@pytest.mark.parametrize("label", ["share", "name"])
def test_one_figure_is_said_once(con, label):                                              # noqa: F811
    """ "Share of European companies reporting a net loss in 2024: 27.4%, 27.4%." (2026-12-19)"""
    reply = {"sql": "SELECT avg(CASE WHEN net_income_eur < 0 THEN 1.0 ELSE 0.0 END) AS share, 'share_loss' AS name FROM company_years "
                    "WHERE fiscal_year = 2023", "title": "Share of companies with a net loss in 2023", "label": label,
             "value": "share", "units": {"share": "percent"}, "chart": "none"}
    r = Agent(con, FakeLLM([SQL, reply]), write=False).ask("What share of companies reported a net loss in 2023?")
    assert r.kind == "answer" and r.text.count("%") == 1 and "share_loss" not in r.text


def test_none_offers_the_longest_shorter_period_that_some_managed(con, monkeypatch):   # noqa: F811
    marks = ",".join("?" * 18)
    con.executemany(f"INSERT INTO figures VALUES ({marks})", [_fig("D", y, "total_assets", v) for y, v in
                                                              ((2020, 50.0), (2021, 40.0), (2022, 30.0), (2023, 35.0))])
    try:
        ag = Agent(con, FakeLLM([SQL, SQL]), write=False)
        r = ag.ask("Which US companies cut assets every year from 2020 to 2023?")
        assert r.kind == "decline" and "From 2020 to 2022, 1 did." in r.text
        assert r.answer.ask_next == ["Which companies in the United States reduced total assets every year from 2020 to 2022?"]
        r = ag.ask(r.answer.ask_next[0])                             # and the question it offers is one Folio answers
        assert r.kind == "answer" and [k for k, _ in r.rows] == ["D"] and (r.params["from_year"], r.params["to_year"]) == (2020, 2022)
    finally:
        con.execute("DELETE FROM figures WHERE company_id = 'D' AND metric = 'total_assets'")
