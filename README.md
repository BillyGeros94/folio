# Folio

Ask about a listed company or an economy in plain English. Folio answers with a short summary, a chart, a table and a link to every report the figures came from.

**[Ask Folio → folio-research.pages.dev](https://folio-research.pages.dev)**

![Folio comparing the 2024 revenue of BP, TotalEnergies and Shell](assets/folio.png)

Questions it handles:

- *Top 10 European banks by return on equity in 2024*
- *How did Eurobank's net income change since 2021?*, then *and its net margin?*
- *Compare Microsoft and ASML revenue in dollars*
- *Which Greek banks are the largest?*

## The rule: the model never does the maths

Language models are good at understanding a question and poor at being a source of numbers. Folio splits the work accordingly:

| The language model | The code |
|---|---|
| chooses which analysis answers the question | matches names, countries and years to the data |
| writes database queries for unusual questions | checks each query and runs it read-only |
| writes the summary | computes every amount, ratio and growth rate |
| | checks every number and direction in the summary |

If the summary doesn't match the data, it is written again. If it still doesn't, Folio shows its own plain sentences with the same figures. When a name fits several companies it asks which one, and when the data can't answer, it says so.

## Does it work?

| | Right answers |
|---|---:|
| Full evaluation through the live site: look-ups, rankings, custom queries, follow-ups, questions to decline | **113 of 113** |
| The same evaluation before launch | 112 of 113 |
| 40-question sample, standard analyses and custom queries together | **40 of 40** |
| Same sample, standard analyses only | 36 of 40 |
| Same sample, custom queries only | 25 of 40 |

Each answer is compared with a reference computed separately from the same data. **The last three rows explain the design:** letting a model write every query is the flexible option and the least reliable one. The 17 standard analyses carry most questions and queries fill the gaps.

The questions were written alongside Folio and used to improve it, so results on new questions may be lower.

## Where the figures come from

More than 410,000 figures from over 83,000 annual filings, for 4,304 companies in 67 countries (December 2026):

| Register | Companies | From |
|---|---|---|
| SEC, United States | 1,397 American companies and companies from around the world that file there | fiscal 2009 |
| ESEF, Europe | 2,477 companies in the EU and UK electronic format | fiscal 2020 |
| EDINET, Japan | 230 companies in the Nikkei 225 and TOPIX 100 | fiscal 2016 |
| OpenDART, Korea | 200 companies in the KOSPI 200 | fiscal 2015 |

Share prices come from Yahoo Finance, exchange rates from the ECB, and 19 economic indicators from the World Bank and the IMF.

New filings and prices are read every weeknight by GitHub Actions. Before new data replaces the old, balance sheets must add up, and signs, scales and currencies are checked. If a check fails, the previous data stays.

## How it fits together

```mermaid
flowchart LR
    F[Official filings,<br/>prices, rates] --> P[Pipeline<br/>extract, map, check]
    P --> D[(DuckDB)]
    U[Question] --> W[Site<br/>Cloudflare Pages]
    W --> A[API and agent<br/>Render]
    D --> A
    A <--> L[Language models<br/>Groq]
    A --> W
```

- **Site** (`site/`): plain HTML, CSS and JavaScript. Its functions check that a visitor is human, limit how often they can ask and save each answer for 180 days, so it can be shared.
- **API** (`api.py`): a small Starlette service that keeps the conversation and returns each answer as data for the site to draw.
- **Agent** (`agent/`): name matching, the 17 analyses, the query checks, the summary and its checks. It is written directly against the models' API, without an agent framework, so every step can be read and tested.
- **Pipeline** (`pipeline/`): reads each register's own format into one set of measures.

`gpt-oss-120b` chooses the analysis and writes queries, and `gpt-oss-20b` writes the summary.

## Limits

- Company figures are annual, as filed, and share prices are month-end. There are no forecasts.
- Companies from Germany, Switzerland, Ireland and mainland China are covered mainly where they file with the SEC.
- It reports that a figure rose or fell. It doesn't explain why with events from outside the filings.
- A custom query compares amounts in euros, so over several years it can include exchange-rate effects.
- The models run on a free quota of about 100 questions a day, shared by all visitors.
- Filings contain errors and automatic checks can miss one. For a decision that matters, open the linked report.

Nothing here is investment advice.

## Run it

Python 3.13. The code is published to be read and tested. The database and the reviewed mapping files behind it are kept in a private dataset, so the repository alone can't rebuild them.

```bash
python -m venv .venv
.venv\Scripts\activate                    # Windows; elsewhere: source .venv/bin/activate
pip install -r requirements-pipeline.txt  # the agent, the API, the pipeline and the tests
python -m pytest tests                    # tests that need the private files fail or are skipped
```

With the serving database in `data/serving.duckdb` and a `GROQ_API_KEY`, `uvicorn api:app --port 7860` starts the API. `deploy/Dockerfile` is the image that runs on Render.

## Licence

The code is under the [MIT License](LICENSE). The filings belong to the companies and registers that publish them. Prices from Yahoo Finance are used here for a non-commercial project.
