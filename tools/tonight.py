"""Has tonight's update already succeeded? Two things start it at 22:30 UTC: the analytics Worker, on time, and GitHub's
own schedule, often hours late. The late one asks here first and prints done=yes or done=no for the workflow.

Any doubt (no answer from GitHub) means done=no: a second update costs time, a missed one costs a day of prices.
Standard library only: it runs before anything is installed.   python tools/tonight.py
"""
import json
import os
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

START = (22, 30)               # UTC, as in update.yml and the Worker


def tonight(now):
    """The latest 22:30 UTC that has passed."""
    start = now.replace(hour=START[0], minute=START[1], second=0, microsecond=0)
    return start if start <= now else start - timedelta(days=1)


def done(runs, now, this_run=""):
    """Did another update that started tonight succeed?"""
    since = tonight(now)
    return any(r.get("conclusion") == "success" and str(r.get("id")) != str(this_run)
               and datetime.fromisoformat(r["created_at"].replace("Z", "+00:00")) >= since for r in runs)


def main(environ=os.environ, opener=urllib.request.urlopen, now=None):
    try:
        url = f"https://api.github.com/repos/{environ['GITHUB_REPOSITORY']}/actions/workflows/update.yml/runs?per_page=10"
        request = urllib.request.Request(url, headers={"Authorization": f"Bearer {environ['GH_TOKEN']}", "User-Agent": "folio-update"})
        with opener(request, timeout=15) as response:
            runs = json.load(response)["workflow_runs"]
        answer = done(runs, now or datetime.now(timezone.utc), environ.get("GITHUB_RUN_ID", ""))
    except Exception as error:
        print("Runs not read:", type(error).__name__, file=sys.stderr)
        answer = False
    print("done=yes" if answer else "done=no")


if __name__ == "__main__":
    main()
