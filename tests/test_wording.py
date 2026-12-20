"""The words around the figures: plurals, one-year spans, lists, percent signs (2026-12-20 full test of the site)."""
import pytest

from agent.agent import house_style
from agent.suggest import listed, total_of
from agent.templates import _span, counted, with_the


@pytest.mark.parametrize("raw, want", [
    ("The payout ratio was 75.2\u202f%.", "The payout ratio was 75.2%."),
    ("an average annual decrease of \u201315.1\u202f%.", "an average annual decrease of 15.1%."),
    ("the smallest increase of +6.0 % in 2023", "the smallest increase of 6.0% in 2023"),
    ("Growth was \u22122.0 % in 2024", "Growth was -2.0% in 2024"),
    ("from 2021\u20132025 it rose 5%", "from 2021\u20132025 it rose 5%"),
    ("a net loss of EUR -3.1 bn", "a net loss of EUR -3.1 bn"),
    ("EUR 18.6 bn in 2021 to EUR 32.7 bn in 2025", "EUR 18.6 bn in 2021 to EUR 32.7 bn in 2025")])
def test_house_style(raw, want):
    assert house_style(raw) == want


def test_lists_and_totals():
    assert [listed(x) for x in (["A"], ["A", "B"], ["A", "B", "C"])] == ["A", "A and B", "A, B and C"]
    assert total_of("total assets") == "total assets" and total_of("revenue") == "total revenue"


def test_counts_spans_and_places():
    assert counted(1, "companies in Malta") == "1 company in Malta" and counted(1, "utilities banks") == "1 utilities bank"
    assert counted(2, "banks in Europe") == "2 banks in Europe"
    assert _span((2024, 2024)) == "2024" and _span((2021, 2025)) == "2021-2025"
    assert with_the("Cayman Islands") == "the Cayman Islands" and with_the("France") == "France"


def test_places_read_back_as_names():
    from agent.suggest import _place
    assert _place("GR") == "Greece" and _place("US") == "the United States" and _place("NL") == "the Netherlands"
