"""The chart builders (agent step 5, D64): one look across the app, shared by the templates and later by
model-written SQL (level 2 uses the same builders through a checked spec, never model-written code).

Design (the data-viz method): a fixed colour order, colour-blind safe for adjacent series, never cycled (a
company keeps its colour within a chart: colours follow the series, not the rank); thin bars with rounded
ends; 2px lines; a legend for two or more series, none for one; a tooltip on every mark; recessive grid;
one y-axis per panel - amounts and a ratio go in two panels sharing the years, never on two scales.
Colour only where it tells series apart: one series is drawn in the app's blue ("single"), several in the fixed order.
"""

import math
import re

import plotly.graph_objects as go
from plotly.subplots import make_subplots

THEMES = {   # the app's cool neutrals (2026-12-15); the first series is the app's blue
    "light": {"surface": "#ffffff", "ink": "#0a0a0b", "single": "#0b5cb8", "ink2": "#3e424a", "muted": "#61656e", "grid": "#e3e6eb",
              "axis": "#c3c8d1", "bar": "#b8bec9",
              "series": ["#0b5cb8", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"]},
    "dark": {"surface": "#111214", "ink": "#f2f3f5", "single": "#2f86e6", "ink2": "#b5b8bf", "muted": "#8b8f98", "grid": "#23262c",
             "axis": "#363a42", "bar": "#454a54",
             "series": ["#2f86e6", "#d95926", "#199e70", "#c98500", "#d55181", "#0ca30c", "#9085e9", "#e66767"]},
}
FONT = '"Inter Tight", system-ui, -apple-system, "Segoe UI", sans-serif'
MONO = '"IBM Plex Mono", ui-monospace, "SFMono-Regular", Consolas, monospace'      # ticks and axis titles


def chart_css() -> str:
    """CSS that gives the charts their dark colours in the dark theme. The app draws every chart with the light
    colours; Plotly writes each colour into an inline fill or stroke style of the SVG, and light-dark() picks by the
    theme the page shows (the device's, or Dark chosen in Streamlit's menu), so the swap needs no rerun."""
    light, dark = THEMES["light"], THEMES["dark"]
    pairs = {light[k]: dark[k] for k in light if k != "series"} | dict(zip(light["series"], dark["series"]))
    rules = []
    for lo, hi in pairs.items():
        if lo.lower() == hi.lower():
            continue
        rgb = f"rgb({int(lo[1:3], 16)}, {int(lo[3:5], 16)}, {int(lo[5:7], 16)})"
        for prop in ("fill", "stroke"):
            rules.append(f'[data-testid="stPlotlyChart"] [style*="{prop}: {rgb}"] {{ {prop}: light-dark({lo}, {hi}) !important; }}')
    return "\n".join(rules)


def phone_pull(fig: go.Figure) -> int:
    """How far the app may slide a chart up under its title on a phone, where plotly's own title is hidden: the top
    margin, less what still shows in it - half of the top figure on the axis, a legend over the plot, a label above it
    (the peers' median) (2026-12-15 stress test)."""
    top = fig.layout.margin.t or 0
    up = (fig.layout.showlegend and (fig.layout.legend.y or 0) >= 1) or any(
        str(a.yref or "").endswith("domain") or a.yref == "paper" for a in fig.layout.annotations or [])
    return max(0, top - (66 if up else 22))       # a legend over the plot may take two rows on a phone


MAX_SERIES = 8            # more series: the template splits or folds them; never a generated colour
MAX_LABELLED = 20          # bars labelled with their value at the tip (a long ranking: the axis and tooltip carry it)


def scale(values) -> tuple[float, str]:
    """One divisor for a whole axis: bn, m, k or none, from the largest absolute value."""
    big = max((abs(v) for v in values if v is not None and not (isinstance(v, float) and math.isnan(v))), default=0)
    for div, suffix in ((1e12, "tn"), (1e9, "bn"), (1e6, "m"), (1e3, "k")):
        if big >= div:
            return div, suffix
    return 1.0, ""


LEGEND_NAME = 34            # characters of a series' name in a legend (one line; a phone is about 300px wide)
TITLE_LINE = 64            # characters on one title line before it breaks (a plotly title never wraps by itself)
PANEL_TITLE = 22            # a side title of one of two stacked panels: the panel is short


def wrap_title(title: str, width: int = TITLE_LINE) -> str:
    """A long title on two lines, broken at the most natural place near the middle: after ':' or '·', before
    ' with ', ' by ', ' against ', else at a comma or a space (2026-11-30 sweep: titles of 124-136 characters ran off
    the chart on a phone)."""
    title = (title or "").replace("<br>", " ")
    if len(title) <= width:
        return title
    mid = len(title) / 2
    cands = []
    for rx, keep_left in ((r": ", True), (r" · ", True), (r" (?=with |by |against |where )", False), (r", ", True),
                          (r" ", False)):
        for m in re.finditer(rx, title):
            # never inside an amount: "EUR | 100.0", "100.0 | m", "10.0 | %" (2026-11-30: "below EUR 100.0<br>m")
            if re.search(r"(\d|\b[A-Z]{3})$", title[:m.start()]) and re.match(r"[\d(]|(m|bn|tn|k|x|pp)\b", title[m.end():]):
                continue
            if re.search(r"\d$", title[:m.start()]) and re.match(r"(m|bn|tn|k|x|pp|%)\b", title[m.end():]):
                continue
            cut = m.end() if keep_left else m.start()
            cands.append((abs(cut - mid) + (0 if rx != r" " else 8), m.start(), m.end()))
    if not cands:
        return title
    _, s, e = min(cands)
    left = title[:s].rstrip() + (title[s:e].strip() if title[s:e].strip() in (":", ",") else "")   # "·" goes: the line breaks there
    right = title[e:].lstrip()
    # a part still too long is broken again (a title of 130+ characters: three lines)
    return "<br>".join(wrap_title(x, width) if len(x) > width * 1.25 else x for x in (left, right))


def axis_title(name: str, scale_word: str) -> str:
    """An axis title with its scale inside the brackets: "Profit before tax (GBP)" + "bn" -> "Profit before tax
    (GBP bn)", "Operating cash flow" + "m" -> "Operating cash flow (m)" (2026-11-30: "... (GBP) bn", "... flow m")."""
    if not scale_word:
        return name
    if name.endswith(")") and "(" in name:
        return f"{name[:-1]} {scale_word})"
    return f"{name} ({scale_word})"


def _layout(fig: go.Figure, title: str, mode: str, legend: bool, height: int = 420) -> go.Figure:
    t = THEMES[mode]
    title = wrap_title(title)
    lines = title.count("<br>")                # a long title takes more room above the plot
    # a legend of long names wraps to several rows and grew up over the title (2026-11-30): then it goes below the
    # plot, with room made for its rows
    if legend:
        # a legend entry never wraps, so a long name ran off a phone's screen (2026-12-15 stress test: "Taiwan
        # Semiconductor Manufacturing Company Limited"): the legend shows it shortened; each tooltip already carries
        # the whole name in its own text
        for tr in fig.data:
            if tr.name and len(tr.name) > LEGEND_NAME:
                tr.name = tr.name[:LEGEND_NAME - 1].rstrip(" ,-") + "…"
    names = [tr.name for tr in fig.data if tr.name and tr.showlegend is not False]
    rows = math.ceil(sum(len(n) + 5 for n in names) / 70) if legend and names else 0
    below = legend and rows > 1
    leg = ({"orientation": "h", "x": 0, "xref": "container", "y": 0, "yref": "container", "yanchor": "bottom"}
           if below else {"orientation": "h", "x": 0, "y": 1.0, "yanchor": "bottom"})
    fig.update_layout(
        title={"text": title, "x": 0, "xref": "container", "xanchor": "left", "pad": {"l": 12},
               "font": {"size": 17, "color": t["ink"], "family": FONT, "weight": 500}},
        font={"family": FONT, "color": t["ink2"], "size": 13},
        paper_bgcolor=t["surface"], plot_bgcolor=t["surface"], height=height + 22 * lines + (22 * rows if below else 0),
        margin={"l": 12, "r": 24, "t": (72 if legend and not below else 52) + 22 * lines,
                "b": 8 + (22 * rows + 36 if below else 0)},
        showlegend=legend,
        # maxheight: room for all eight series; plotly's own cap gave a six-part legend a scroll bar (2026-12-15)
        legend={**leg, "font": {"color": t["ink2"], "size": 12}, "title": None, "itemsizing": "constant", "maxheight": 240},
        hoverlabel={"bgcolor": t["surface"], "bordercolor": t["ink2"], "align": "left",
                    "font": {"family": FONT, "color": t["ink"], "size": 13}},
        hoverdistance=40, spikedistance=-1,
        barcornerradius=3, bargap=0.42, bargroupgap=0.12)
    # the board's look (2026-12-15): dotted hairlines, figures on the axes in mono, no axis lines but the zero
    axis = {"gridcolor": t["grid"], "gridwidth": 1, "griddash": "dot", "linecolor": t["axis"], "showline": False,
            "zerolinecolor": t["axis"], "zerolinewidth": 1, "ticks": "", "ticklen": 0,
            "tickfont": {"color": t["muted"], "family": MONO, "size": 11},
            "title": {"font": {"color": t["muted"], "family": MONO, "size": 11}, "standoff": 12}, "automargin": True}
    fig.update_xaxes(**axis)
    fig.update_yaxes(**axis)
    fig.update_xaxes(ticklabelstandoff=6)          # the first year clear of the lowest figure on the y-axis
    _flat_years(fig)
    return fig


def _latest(values: list, t: dict) -> list:
    """A time series as bars (board A): the years in a quiet grey, the latest year with a figure in the app's blue."""
    last = max((i for i, v in enumerate(values) if v is not None), default=-1)
    return [t["single"] if i == last else t["bar"] for i in range(len(values))]


def _wash(colour: str, alpha: float = 0.08) -> str:
    """A colour as a faint fill. Plotly writes it as "fill: rgb(...); fill-opacity: ...", so chart_css still swaps
    the light blue for the dark one."""
    return f"rgba({int(colour[1:3], 16)}, {int(colour[3:5], 16)}, {int(colour[5:7], 16)}, {alpha})"


YEARS = re.compile(r"^(FY\s?)?\d{4}([-/]\d{2,4})?$")


def _spikes(fig: go.Figure, t: dict) -> None:
    """A thin dotted line across the plot at the hovered year: the reader's place on a line chart."""
    fig.update_xaxes(showspikes=True, spikemode="across", spikesnap="data", spikethickness=1, spikedash="dot",
                     spikecolor=t["muted"])


def _flat_years(fig: go.Figure) -> None:
    """Years along the bottom stay level: plotly turned 17 of them on end on a phone, where they read badly. The app's
    phone CSS shows every other year instead, from the latest back (2026-12-15 stress test)."""
    xs = [x for tr in fig.data if getattr(tr, "orientation", None) != "h" and tr.x is not None for x in tr.x]
    if xs and all(YEARS.match(str(x)) for x in xs):
        fig.update_xaxes(tickangle=0)


def _colours(names: list[str], mode: str) -> dict:
    s = THEMES[mode]["series"]
    if len(names) == 1:
        return {names[0]: THEMES[mode]["single"]}          # one series: identity needs no colour
    if len(names) > MAX_SERIES:
        raise ValueError(f"{len(names)} series: at most {MAX_SERIES} per chart")
    return {n: s[i] for i, n in enumerate(names)}


def _ticks(percent: bool, div: float, values=None, pad: bool = False, fixed: bool = False):
    """Tick labels with as many decimals as the values' spread needs, so two neighbouring ticks never read the same
    (2026-11-30 sweep: "10%, 10%, 10%, 11%", "79%, 79%, 80%", "22.8, 22.9, 22.9"). pad=True (lines and dots, never
    bars, whose length must start at zero): an almost flat set of values gets a range of ±5% around it, else plotly
    zooms in until eight ticks all read "5.3"."""
    vals = [v if percent else v / div for v in (values or []) if v is not None and math.isfinite(v)]
    out: dict = {}
    if not pad and vals:                 # bars: the axis runs from zero, so the spread counts zero (one bar of -0.9%)
        vals = vals + [0.0]
    span = max(vals) - min(vals) if len(vals) > 1 else None
    if pad and vals:
        mid, big = (max(vals) + min(vals)) / 2, max(abs(v) for v in vals)
        if span is None or span < 0.01 * big:
            half = max(big * 0.05, (span or 0), 1e-9)
            out["range"] = [mid - half, mid + half]
            span = 2 * half
    if span is None or span == 0:
        span = 1.0
    # about six ticks over the spread: as many decimals as one step needs (0.07% to 0.09% needs three)
    step = (span * (100 if percent else 1)) / 6
    need = max(0, min(4, math.ceil(-math.log10(step)))) if step > 0 else 1
    if percent:
        out["tickformat"] = f".{need}%"
    elif div != 1 or fixed:                  # scaled amounts, or a published indicator: at least one decimal
        out["tickformat"] = f",.{max(1, need)}f"
    else:                                    # one number of decimals on the whole axis (was "2.5, 2, 1.5, 1")
        out["tickformat"] = f",.{need}f"
    return out


def line(series: dict, title: str, y_title: str, percent: bool = False, mode: str = "light",
         x_title: str = "", dates: bool = False, index: bool = False, marks: list | None = None) -> go.Figure:
    """series: {name: [(x, y), ...]} in the order to colour them; index=True: values as they are (100 = start),
    never scaled to k or m. marks: [(series name, x, text)] - the points the commentary names (a peak, a swing to a
    loss), labelled on the chart so text and chart tell one story (D92)."""
    vals = [y for pts in series.values() for _, y in pts]
    div, suffix = (1.0, "") if percent or index else scale(vals)
    colours = _colours(list(series), mode)
    fig = go.Figure()
    t = THEMES[mode]
    one = len(series) == 1
    for name, pts in series.items():
        xs = [x for x, _ in pts]
        ys = [None if y is None else y / div for _, y in pts]
        # the latest point a little larger: where the story ends (one series; several keep equal marks)
        last = max((i for i, y in enumerate(ys) if y is not None), default=-1)
        # a dot on every point up to 24 of them: 40 monthly dots on five lines were beads on a phone (2026-12-15)
        dots = len(pts) <= 24
        size = [11 if one and i == last else 8 for i in range(len(ys))] if dots else 8
        fig.add_trace(go.Scatter(
            x=xs, y=ys, name=name, mode="lines+markers" if dots else "lines",
            line={"width": 2, "color": colours[name], "shape": "linear"},
            marker={"size": size, "color": colours[name], "line": {"width": 2, "color": t["surface"]}},
            # one series: a faint wash of its colour under the line (several would muddy each other); never across a
            # missing year, where the wash ran on under a broken line as if the figure were there
            **({"fill": "tozeroy", "fillcolor": _wash(colours[name])} if one and None not in ys else {}),
            hovertemplate=f"<b>{name}</b><br>%{{x}}: %{{y:{'.1%' if percent else ',.2f'}}}{' ' + suffix if suffix else ''}<extra></extra>"))
    _layout(fig, title, mode, legend=len(series) > 1)
    ticks = _ticks(percent, div, vals, pad=True)
    shown = [y / div for y in vals if y is not None and math.isfinite(y)]
    if one and shown and "range" not in ticks:
        # the wash runs down to zero, and plotly would then stretch the axis to zero: keep the axis on the data, as
        # before the wash (a line's axis need not start at zero; the wash then runs off the bottom of the plot)
        lo, hi = min(shown), max(shown)
        if lo > 0 and lo > 0.35 * hi:
            span = hi - lo
            ticks["range"] = [lo - 0.12 * span, hi + 0.12 * span]
    fig.update_yaxes(title_text=axis_title(y_title, suffix), **ticks)
    fig.update_xaxes(title_text=x_title, type="date" if dates else "category", showgrid=False)
    cats_n = len(dict.fromkeys(x for pts in series.values() for x, _ in pts))
    if one and not dates and cats_n > 1:
        fig.update_xaxes(range=[-0.3, cats_n - 0.7])    # the first and last points clear of the plot's edges
    fig.update_layout(hovermode="x unified")             # the year's figures wherever the pointer is on it
    _spikes(fig, t)
    # on a category axis the browser reads an annotation's x "2021" as position 2021, not as the category: the axis
    # then stretches to 2,000 slots and the data collapses into the first. So a mark takes the category's position.
    cats = list(dict.fromkeys(x for pts in series.values() for x, _ in pts))
    for name, x, text in marks or []:
        y = dict(series.get(name, [])).get(x)
        if y is None or x not in cats:
            continue
        # a point below zero is labelled below it: above, the label sat on the line falling into the loss
        # (2026-12-15); never so near the bottom that the label would reach the years
        below = y < 0 and shown and y / div > min(shown) + 0.2 * ((max(shown) - min(shown)) or 1)
        fig.add_annotation(x=x if dates else cats.index(x), y=y / div, text=text, showarrow=True, arrowhead=0,
                           arrowwidth=1, arrowcolor=t["muted"], ax=0, ay=34 if below else -34,
                           font={"size": 11, "color": t["ink2"]}, bgcolor=t["surface"], borderpad=2)
    return fig


def slope(series: dict, title: str, y_title: str, percent: bool = False, mode: str = "light") -> go.Figure:
    """D95: two years only - one line per company from the first year to the second, its value written at both ends,
    so the change is read at a glance. series: {name: [(year0, v0), (year1, v1)]}."""
    vals = [y for pts in series.values() for _, y in pts]
    div, suffix = (1.0, "") if percent else scale(vals)
    colours = _colours(list(series), mode)
    fmt = (lambda v: f"{v:.1%}") if percent else (lambda v: f"{v:,.1f}")
    fig = go.Figure()
    for name, pts in series.items():
        ys = [None if y is None else y / div for _, y in pts]
        fig.add_trace(go.Scatter(
            x=[x for x, _ in pts], y=ys, name=name, mode="lines+markers+text",
            text=["" if y is None else fmt(y) for y in ys], textposition=["middle left", "middle right"],
            textfont={"size": 11, "color": THEMES[mode]["ink2"]},
            line={"width": 2, "color": colours[name]},
            marker={"size": 9, "color": colours[name], "line": {"width": 2, "color": THEMES[mode]["surface"]}},
            hovertemplate=f"<b>{name}</b><br>%{{x}}: %{{y:{'.1%' if percent else ',.2f'}}}{' ' + suffix if suffix else ''}<extra></extra>"))
    _layout(fig, title, mode, legend=len(series) > 1)
    # the values are written at both ends, so the axis keeps only its title: its own figures sat on the left-hand
    # values; and room inside the plot for those values, which the app's narrow margins cut ("3%", "22") on a phone
    # (2026-12-15 stress test)
    fig.update_yaxes(title_text=axis_title(y_title, suffix), showticklabels=False, showgrid=False,
                     **_ticks(percent, div, vals, pad=True))
    fig.update_xaxes(type="category", showgrid=True, range=[-0.55, 1.55])      # a hairline at each year
    return fig


def bump(series: dict, title: str, mode: str = "light") -> go.Figure:
    """D95: rank over time - many companies of very different sizes read better by their order each year than by
    their amounts. series: {name: [(year, value), ...]}; rank 1 = the largest that year, at the top."""
    years = sorted({x for pts in series.values() for x, _ in pts})
    ranks: dict = {n: {} for n in series}
    for y in years:
        here = sorted(((v, n) for n, pts in series.items() for x, v in pts if x == y and v is not None), reverse=True)
        for r, (_, n) in enumerate(here, 1):
            ranks[n][y] = r
    colours = _colours(list(series), mode)
    fig = go.Figure()
    for name in series:
        xs = [y for y in years if y in ranks[name]]
        fig.add_trace(go.Scatter(
            x=xs, y=[ranks[name][y] for y in xs], name=name, mode="lines+markers",
            line={"width": 2, "color": colours[name]},
            marker={"size": 10, "color": colours[name], "line": {"width": 2, "color": THEMES[mode]["surface"]}},
            hovertemplate=f"<b>{name}</b><br>%{{x}}: rank %{{y}}<extra></extra>"))
    _layout(fig, title, mode, legend=True)
    fig.update_yaxes(title_text="Rank (1 = largest)", autorange="reversed", dtick=1, showgrid=False)
    fig.update_xaxes(type="category")
    return fig


def common_size(parts: list[tuple[str, float]], title: str, mode: str = "light") -> go.Figure:
    """D95: an income statement as % of revenue - each line the share of revenue it is, so companies of any size
    read alike. parts: [(line, share of revenue)], revenue itself first at 100%."""
    return bars(parts, title, "% of revenue", percent=True, mode=mode, horizontal=True)


PROFIT_WORDS = ("peak", "to a loss", "back to profit")
RATE_WORDS = ("high", "below zero", "back above zero")     # an economy's rate: no profit, no loss


def trend_marks(points: list[tuple[str, float]], fmt=None, words: tuple = PROFIT_WORDS) -> list[tuple[str, str]]:
    """The points a trend's commentary names, from the data: the peak when it is not the latest year, and the first
    swing across zero. [(x, label)], at most two, so the chart stays quiet. words: the labels (a company's profit, or
    RATE_WORDS for an economy's growth or inflation)."""
    pts = [(x, y) for x, y in points if y is not None]
    out = []
    if len(pts) >= 3:
        peak = max(pts, key=lambda p: p[1])
        if peak[0] != pts[-1][0] and peak[1] > 0:
            out.append((peak[0], words[0] + (f" {fmt(peak[1])}" if fmt else "")))
    for i in range(1, len(pts)):
        if (pts[i - 1][1] < 0) != (pts[i][1] < 0):
            out.append((pts[i][0], words[1] if pts[i][1] < 0 else words[2]))
            break
    return out[:2]


NAME_LINE = 22              # characters of a bar's name on one line before it breaks


def name_lines(name: str, width: int = NAME_LINE) -> str:
    """A bar's name on at most two lines, broken between words; a name longer still ends in "…" on the second."""
    if len(name) <= width:
        return name
    lines, cur = [], ""
    for w in name.split():
        if cur and len(cur) + 1 + len(w) > width:
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    lines.append(cur)
    if len(lines) > 2:
        lines = [lines[0], " ".join(lines[1:])]
    if len(lines[-1]) > width:
        lines[-1] = lines[-1][:width - 1].rstrip() + "…"
    return "<br>".join(lines)


def bars(items: list[tuple[str, float]], title: str, x_title: str, percent: bool = False, mode: str = "light",
         horizontal: bool = True, colour_by: list[str] | None = None, multiple: bool = False) -> go.Figure:
    """items: [(label, value)] in display order (a ranking: first = top). One colour unless colour_by names
    each bar's series (then a legend). multiple=True: values are multiples (P/E, liabilities to equity), labelled
    "43.7x"; whole numbers (a count of companies) are labelled without decimals."""
    div, suffix = (1.0, "") if percent or multiple else scale([v for _, v in items])
    labels = [k for k, _ in items]
    vals = [None if v is None else v / div for _, v in items]
    t = THEMES[mode]
    fig = go.Figure()
    fmt = ".1%" if percent else ",.2f"
    if colour_by:
        cols = _colours(list(dict.fromkeys(colour_by)), mode)
        for s in cols:
            idx = [i for i, c in enumerate(colour_by) if c == s]
            fig.add_trace(_bar([labels[i] for i in idx], [vals[i] for i in idx], cols[s], s, horizontal, fmt, suffix))
    else:
        timeline = not horizontal and len(labels) > 1 and all(YEARS.match(str(k)) for k in labels)
        fig.add_trace(_bar(labels, vals, _latest(vals, t) if timeline else t["single"], "", horizontal, fmt, suffix))
    height = max(200, 30 * len(items) + 110) if horizontal else 420
    _layout(fig, title, mode, legend=bool(colour_by) and len(set(colour_by)) > 1, height=height)
    whole = not percent and not multiple and div == 1 and all(v is None or float(v).is_integer() for _, v in items)
    if len(items) <= MAX_LABELLED:
        lab = ".1%" if percent else ",.0f" if whole else ",.1f"
        tpl = f"%{{{'x' if horizontal else 'y'}:{lab}}}" + ("x" if multiple else "")
        # constraintext none: plotly shrank a label to its bar's width, to 6px on ten narrow columns (2026-12-15)
        fig.update_traces(texttemplate=tpl, textposition="outside", constraintext="none", cliponaxis=False,
                          textfont={"color": t["ink"], "size": 12, "family": FONT})
        if not horizontal and not colour_by and len(items) > 8:
            # many columns: their labels would touch on a phone, so only the latest year (or the last column) is
            # written, as on board A; the axis and the tooltip carry the rest
            last = max((i for i, v in enumerate(vals) if v is not None), default=-1)
            fig.update_traces(texttemplate=[tpl if i == last else "" for i in range(len(vals))])
        fig.update_layout(margin={"r": 64})
    vax = {"title_text": axis_title(x_title, suffix), **_ticks(percent, div, [v for _, v in items])}
    if len(items) <= MAX_LABELLED:
        # room for the labels beyond each bar's end, on the negative side too: a label of a negative bar sat on the
        # company's name (2026-11-30)
        vs = [v for v in vals if v is not None]
        if vs:
            lo, hi = min(min(vs), 0.0), max(max(vs), 0.0)
            pad = 0.2 * ((hi - lo) or abs(hi) or 1.0)
            vax["range"] = [lo - (pad if lo < 0 else 0), hi + (pad if hi > 0 else 0)]
            if horizontal and lo < 0:
                # the label of the longest negative bar needs its own width beside the names; on a phone the plot
                # is about 150px, so the negative side gets that share of the axis (at most 0.36), else "-40.0%" sat
                # on the company's name (2026-12-15 stress test)
                chars = len(f"{lo:.1%}" if percent else f"{lo:,.1f}") + (1 if multiple else 0)
                share = min(0.36, (chars * 7 + 10) / 150)
                inner = (hi + (pad if hi > 0 else 0)) - lo
                total = max(inner + pad, inner / (1 - share))
                vax["range"][0] = vax["range"][1] - total
    if multiple:
        vax["ticksuffix"] = "x"
    if whole:
        vax["tickformat"] = ",d"
    if len(items) <= MAX_LABELLED and not (not horizontal and not colour_by and len(items) > 8):
        # every bar carries its figure, so the value axis keeps only its title (and the zero line): its own figures
        # repeated them, and on a phone "200.0" ran into "400.0" (2026-12-15 stress test)
        vax.update(showticklabels=False, showgrid=False)
    if horizontal:
        fig.update_xaxes(**vax)
        # a long name on two lines (2026-12-15: "LVMH Moët Hennessy Louis Vuitton SE" took a third of the width and
        # pushed the bars right); the tooltip and the data keep the whole name
        shown = [name_lines(str(k)) for k in labels]
        fig.update_yaxes(autorange="reversed", type="category", showgrid=False, ticklabelstandoff=8,
                         tickfont={"family": FONT, "size": 13, "color": t["ink2"]},      # names, not figures
                         tickmode="array", tickvals=labels, ticktext=shown)
        if any("<br>" in s for s in shown):
            fig.update_layout(height=fig.layout.height + 10 * len(items))
    else:
        fig.update_yaxes(**vax)
        fig.update_xaxes(type="category", showgrid=False)
    return fig


def _bar(labels, vals, colour, name, horizontal, fmt, suffix):
    xy = {"y": labels, "x": vals, "orientation": "h"} if horizontal else {"x": labels, "y": vals}
    axis = "x" if horizontal else "y"
    return go.Bar(**xy, name=name, marker={"color": colour, "line": {"width": 0}}, cliponaxis=False,
                  hovertemplate=f"<b>%{{{'y' if horizontal else 'x'}}}</b><br>%{{{axis}:{fmt}}}{' ' + suffix if suffix else ''}<extra></extra>")


def grouped_bars(groups: list[str], series: dict, title: str, y_title: str, percent: bool = False,
                 mode: str = "light") -> go.Figure:
    """Columns per group (a year) and series (a company): series = {name: [value per group]}."""
    div, suffix = (1.0, "") if percent else scale([v for vs in series.values() for v in vs])
    cols = _colours(list(series), mode)
    fmt = ".1%" if percent else ",.2f"
    fig = go.Figure()
    for name, vs in series.items():
        fig.add_trace(go.Bar(x=groups, y=[None if v is None else v / div for v in vs], name=name,
                             marker={"color": cols[name], "line": {"width": 0}},
                             hovertemplate=f"<b>{name}</b><br>%{{x}}: %{{y:{fmt}}}{' ' + suffix if suffix else ''}<extra></extra>"))
    _layout(fig, title, mode, legend=len(series) > 1)
    fig.update_yaxes(title_text=axis_title(y_title, suffix),
                     **_ticks(percent, div, [v for vs in series.values() for v in vs]))
    fig.update_xaxes(type="category", showgrid=False)
    return fig


def bars_and_line(x: list, bar_values: list, bar_name: str, line_values: list, line_name: str, title: str,
                  mode: str = "light") -> go.Figure:
    """Amounts as bars above, a ratio as a line below, sharing the years: both in one figure, each on its own
    scale (never two y-axes on one plot)."""
    t = THEMES[mode]
    div, suffix = scale(bar_values)
    fig = make_subplots(rows=2, cols=1, shared_xaxes=True, row_heights=[0.62, 0.38], vertical_spacing=0.08)
    fig.add_trace(go.Bar(x=x, y=[None if v is None else v / div for v in bar_values], name=bar_name,
                         marker={"color": _latest(bar_values, t), "line": {"width": 0}},
                         hovertemplate=f"<b>{bar_name}</b><br>%{{x}}: %{{y:,.2f}} {suffix}<extra></extra>"), row=1, col=1)
    # the ratio in the app's blue, its latest year a little larger: one company's story, as on the bars above
    last = max((i for i, v in enumerate(line_values) if v is not None), default=-1)
    fig.add_trace(go.Scatter(x=x, y=line_values, name=line_name, mode="lines+markers",
                             line={"width": 2, "color": t["single"]},
                             marker={"size": [11 if i == last else 8 for i in range(len(line_values))],
                                     "color": t["single"], "line": {"width": 2, "color": t["surface"]}},
                             hovertemplate=f"<b>{line_name}</b><br>%{{x}}: %{{y:.1%}}<extra></extra>"), row=2, col=1)
    _layout(fig, title, mode, legend=False, height=520)       # each panel's axis title names it
    _spikes(fig, t)
    fig.update_xaxes(type="category", showgrid=False)
    fig.update_yaxes(title_text=axis_title(bar_name, suffix), **_ticks(False, div, bar_values), row=1, col=1)
    fig.update_yaxes(title_text=line_name, **_ticks(True, 1.0, line_values, pad=True), row=2, col=1)
    return fig


def two_panels(x: list, top: list, top_name: str, bottom: list, bottom_name: str, title: str, top_percent: bool = False,
               top_bars: bool = True, bottom_suffix: str = "", mode: str = "light", bottom_amount: bool = False) -> go.Figure:
    """A company's figure above and an economy's indicator below, sharing the years (D92: two small charts, never two
    y-axes). The top is an amount (bars, scaled to k/m/bn) or a ratio (a line, as a percentage); the bottom is the
    indicator as its source publishes it (5.2 = 5.2%: the suffix only labels it)."""
    t = THEMES[mode]
    div, suffix = (1.0, "") if top_percent else scale(top)
    ys = [None if v is None else v / div for v in top]
    fmt = ".1%" if top_percent else ",.2f"
    fig = make_subplots(rows=2, cols=1, shared_xaxes=True, row_heights=[0.55, 0.45], vertical_spacing=0.1)
    if top_bars:
        fig.add_trace(go.Bar(x=x, y=ys, name=top_name, marker={"color": _latest(ys, t), "line": {"width": 0}},
                             hovertemplate=f"<b>{top_name}</b><br>%{{x}}: %{{y:{fmt}}} {suffix}<extra></extra>"), row=1, col=1)
    else:
        fig.add_trace(go.Scatter(x=x, y=ys, name=top_name, mode="lines+markers", line={"width": 2, "color": t["single"]},
                                 marker={"size": 8, "color": t["single"], "line": {"width": 2, "color": t["surface"]}},
                                 hovertemplate=f"<b>{top_name}</b><br>%{{x}}: %{{y:{fmt}}}<extra></extra>"), row=1, col=1)
    # an amount (GDP in USD) scaled like the top: was "30,000,000,000,000.0" (2026-11-30)
    bdiv, bsuf = scale(bottom) if bottom_amount else (1.0, "")
    fig.add_trace(go.Scatter(x=x, y=[None if v is None else v / bdiv for v in bottom], name=bottom_name,
                             mode="lines+markers", line={"width": 2, "color": t["ink"]},
                             marker={"size": 8, "color": t["ink"], "line": {"width": 2, "color": t["surface"]}},
                             hovertemplate=f"<b>{bottom_name}</b><br>%{{x}}: %{{y:,.2f}}{' ' + bsuf if bsuf else ''}"
                                           f"{bottom_suffix}<extra></extra>"),
                  row=2, col=1)
    _layout(fig, title, mode, legend=False, height=540)         # each panel's axis title names it
    _spikes(fig, t)
    fig.update_xaxes(type="category", showgrid=False)
    # each panel's side title on two lines when long: a panel is short, a long title ran into the chart's (2026-11-30)
    fig.update_yaxes(title_text=wrap_title(axis_title(top_name, suffix), PANEL_TITLE),
                     **_ticks(top_percent, 1.0 if top_percent else div, top, pad=not top_bars), row=1, col=1)
    # the indicator as published (5.2 = 5.2%): numbers with the decimals its spread needs, "%" after them
    fig.update_yaxes(title_text=wrap_title(axis_title(bottom_name, bsuf), PANEL_TITLE),
                     ticksuffix="%" if bottom_suffix.strip() == "%" else "",
                     **_ticks(False, bdiv, bottom, pad=True, fixed=True), row=2, col=1)
    return fig


def segmented(parts: list[tuple[str, float]], title: str, mode: str = "light") -> go.Figure:
    """One whole split into its parts (6 or fewer, in the given order, the rest folded into the last part): each
    part's share printed inside it when it fits; the legend names them in order."""
    if not 1 <= len(parts) <= 6:
        raise ValueError("a segmented bar has 1-6 parts")
    t = THEMES[mode]
    total = sum(v for _, v in parts)
    cols = _colours([n for n, _ in parts], mode)
    fig = go.Figure()
    for name, v in parts:
        share = v / total if total else 0
        fig.add_trace(go.Bar(
            y=[""], x=[share], name=name, orientation="h", marker={"color": cols[name], "line": {"width": 2, "color": t["surface"]}},
            # a share is written level, from 8% up: "7%" stood on end in its thin slice on a phone (2026-12-15)
            text=[f"{share:.0%}" if share >= 0.08 else ""], textposition="inside", insidetextanchor="start",
            textangle=0, constraintext="none",
            # dark text on the yellow bar in both themes: #0a0a0a, one step from the ink, so chart_css leaves it
            textfont={"color": "#0a0a0a" if cols[name] in ("#eda100", "#c98500") else "#ffffff", "size": 13},
            hovertemplate=f"<b>{name}</b><br>{share:.1%} of the total<extra></extra>"))
    _layout(fig, title, mode, legend=True, height=230)
    fig.update_layout(barmode="stack", bargap=0.1, barcornerradius=4, legend={"traceorder": "normal"})
    fig.update_xaxes(tickformat=".0%", range=[0, 1], showgrid=False)
    fig.update_yaxes(showticklabels=False, showgrid=False)
    return fig


def _swarm(values: list[float], mine: list[float], step: float = 0.2, levels: int = 4) -> list[float]:
    """Heights for a strip's dots, so that peers with close values sit side by side instead of on one another (2026-12-15
    stress test: 40 banks were one grey bar). Dots closer than a thirtieth of the spread (a dot's width on a phone)
    stack up and down from the line; the ones beside the highlighted company only go down, under its name."""
    vals = [v for v in values + mine if v is not None]
    if not vals:
        return [0.0] * len(values)
    near = (max(vals) - min(vals)) / 30 or 1.0
    placed: list[tuple[float, int]] = []
    out = [0.0] * len(values)
    for i in sorted(range(len(values)), key=lambda k: (values[k] is None, values[k])):
        v = values[i]
        if v is None:
            continue
        beside = any(abs(v - m) < 1.5 * near for m in mine if m is not None)
        order = [0] + [s * k for k in range(1, levels + 1) for s in (1, -1)]
        order = [lv for lv in order if not (beside and lv >= 0)] or [-1]
        free = next((lv for lv in order if all(lv != l or abs(v - p) >= near for p, l in placed)), order[-1])
        placed.append((v, free))
        out[i] = free * step
    return out


def strip(points: list[tuple[str, float]], highlight: str, median: float, title: str, x_title: str,
          percent: bool = False, mode: str = "light") -> go.Figure:
    """Every peer as a dot on one axis, the company highlighted and named, the peers' median marked: where one
    company stands in its group at a glance."""
    t = THEMES[mode]
    div, suffix = (1.0, "") if percent else scale([v for _, v in points])
    fmt = ".1%" if percent else ",.2f"
    others = [(n, v) for n, v in points if n != highlight]
    me = [(n, v) for n, v in points if n == highlight]
    fig = go.Figure()
    fig.add_trace(go.Scatter(x=[v / div for _, v in others], y=_swarm([v for _, v in others], [v for _, v in me]),
                             text=[n for n, _ in others],
                             mode="markers", name="Peers",
                             marker={"size": 10, "color": t["muted"], "opacity": 0.55, "line": {"width": 2, "color": t["surface"]}},
                             hovertemplate=f"<b>%{{text}}</b><br>%{{x:{fmt}}}{' ' + suffix if suffix else ''}<extra></extra>"))
    fig.add_trace(go.Scatter(x=[v / div for _, v in me], y=[0] * len(me), text=[n for n, _ in me], mode="markers+text",
                             name=highlight, textposition="top center", textfont={"color": t["ink"], "size": 13},
                             marker={"size": 16, "color": t["single"], "line": {"width": 3, "color": t["surface"]}},
                             hovertemplate=f"<b>%{{text}}</b><br>%{{x:{fmt}}}{' ' + suffix if suffix else ''}<extra></extra>"))
    fig.add_vline(x=median / div, line={"color": t["ink2"], "width": 1, "dash": "dot"}, annotation_text="peers' median",
                  annotation_position="top", annotation_font={"color": t["ink2"], "size": 12})
    _layout(fig, title, mode, legend=False, height=240)
    fig.update_yaxes(visible=False, range=[-1, 1.2])
    fig.update_xaxes(title_text=axis_title(x_title, suffix), **_ticks(percent, div, [v for _, v in points], pad=True))
    return fig


def scatter(points: list[tuple[str, float, float]], title: str, x_title: str, y_title: str, x_percent: bool,
            y_percent: bool, mode: str = "light", y_range: tuple | None = None) -> go.Figure:
    """points: [(name, x, y)]; one colour (many companies: identity comes from the tooltip); a log x-axis when
    the values span more than three orders of magnitude (company sizes do)."""
    t = THEMES[mode]
    xs = [p[1] for p in points]
    xdiv, xs_suffix = (1.0, "") if x_percent else scale(xs)
    ydiv, ys_suffix = (1.0, "") if y_percent else scale([p[2] for p in points])
    pos = [v for v in xs if v and v > 0]
    log_x = not x_percent and len(pos) == len(xs) and pos and max(pos) / min(pos) > 1000
    fx, fy = (".1%" if x_percent else ",.2f"), (".1%" if y_percent else ",.2f")
    fig = go.Figure(go.Scatter(
        x=[p[1] / xdiv for p in points], y=[p[2] / ydiv for p in points], text=[p[0] for p in points],
        mode="markers", marker={"size": 9, "color": t["single"], "opacity": 0.8,
                                "line": {"width": 2, "color": t["surface"]}},
        hovertemplate=f"<b>%{{text}}</b><br>{x_title}: %{{x:{fx}}}{' ' + xs_suffix if xs_suffix else ''}"
                      f"<br>{y_title}: %{{y:{fy}}}{' ' + ys_suffix if ys_suffix else ''}<extra></extra>"))
    _layout(fig, title, mode, legend=False, height=480)
    fig.update_xaxes(title_text=axis_title(x_title, xs_suffix), type="log" if log_x else "linear",
                     **({"dtick": 1, "tickformat": ",~g"} if log_x else _ticks(x_percent, xdiv, xs, pad=True)))
    # a range cut to leave outliers out (the template's choice): the ticks' decimals follow the range drawn
    shown_y = list(y_range) if y_range else [p[2] for p in points]
    fig.update_yaxes(title_text=axis_title(y_title, ys_suffix), **_ticks(y_percent, ydiv, shown_y, pad=not y_range))
    if y_range:
        fig.update_yaxes(range=[y_range[0] / ydiv, y_range[1] / ydiv])
    return fig
