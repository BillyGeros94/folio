"""Which filing source each report of an answer came from: the counts behind the site's reading lanes."""

LANES = ["SEC", "ESEF", "EDINET", "OPENDART"]

SERIES = (("worldbank.org", "World Bank"), ("imf.org", "IMF"))     # an economy's series: read, but not a report


def lane_of(url) -> int | None:
    """The source a report's link belongs to: its lane; None for an economy's series (World Bank, IMF)."""
    u = str(url or "").lower()
    if any(host in u for host, _ in SERIES):
        return None
    if "sec.gov" in u:
        return 0
    if "edinet" in u:
        return 2
    if "dart.fss" in u:
        return 3
    return 1                                         # filings.xbrl.org and the national registers


def lane_counts(answers) -> list[int]:
    """Reports per source lane, over every answer of a reply."""
    n = [0, 0, 0, 0]
    for a in answers:
        if a.sources is not None and not a.sources.empty and "url" in a.sources:
            for url in a.sources["url"]:
                lane = lane_of(url)
                if lane is not None:
                    n[lane] += 1
    return n


def other_sources(answers) -> list[str]:
    """What else an answer was read from, beside the reports: an economy's series (World Bank, IMF), or share prices
    (market value today and price history come from month-end prices, not from a report)."""
    out = []
    for a in answers:
        urls = [str(u).lower() for u in a.sources["url"]] if a.sources is not None and "url" in a.sources else []
        for host, name in SERIES:
            if any(host in u for u in urls) and name not in out:
                out.append(name)
        prices = a.template == "price_history" or (a.template == "ranking" and a.params.get("metric") == "market_value"
                                                   and not a.params.get("year"))
        if prices and "prices" not in out:
            out.append("prices")
    return out
