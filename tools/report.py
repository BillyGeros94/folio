"""Tell the private analytics how the scheduled update went, so a missed or failed one is noticed: the result, the
time and, after a failure, the name of the step (never the details, which stay in the private dataset, D54).

It never fails the workflow, and without ANALYTICS_TOKEN it does nothing.   python tools/report.py update success
"""
import json
import os
import sys
import time
import urllib.request

EVENT_URL = "https://site-analytics.billymatrix7.workers.dev/event"


def send(body, token, opener=urllib.request.urlopen):
    """Post one event. Problems are printed, never raised."""
    request = urllib.request.Request(EVENT_URL, data=json.dumps({"app": "folio", **body}).encode(), method="POST", headers={
        "Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": "folio-update"})
    try:
        with opener(request, timeout=15):
            return True
    except Exception as error:
        print("Analytics not told:", type(error).__name__, getattr(error, "code", ""))
        return False


def failed_step(environ, opener=urllib.request.urlopen):
    """The name of the step this run failed at, or "" if GitHub does not say."""
    try:
        url = f"https://api.github.com/repos/{environ['GITHUB_REPOSITORY']}/actions/runs/{environ['GITHUB_RUN_ID']}/jobs"
        request = urllib.request.Request(url, headers={"Authorization": f"Bearer {environ['GH_TOKEN']}", "User-Agent": "folio-update"})
        with opener(request, timeout=15) as response:
            jobs = json.load(response)["jobs"]
        return next((s["name"] for job in jobs for s in job.get("steps", []) if s.get("conclusion") == "failure"), "")
    except Exception as error:
        print("Failed step not found:", type(error).__name__)
        return ""


def event(name, status, seconds=None, step=""):
    """How the job ended, as one event."""
    ok = status == "success"
    job = {"kind": "job", "name": name, "ok": ok}
    if seconds is not None:
        job["ms"] = round(seconds * 1000)
    if not ok:
        job["text"] = f"stopped at: {step}" if step else status
    return job


def main(argv=None, environ=os.environ):
    name, status = argv or sys.argv[1:3]
    token = environ.get("ANALYTICS_TOKEN")
    if not token:
        print("No ANALYTICS_TOKEN: nothing sent")
        return
    started = environ.get("JOB_STARTED", "")
    seconds = time.time() - int(started) if started.isdigit() else None
    step = failed_step(environ) if status != "success" else ""
    if send(event(name, status, seconds, step), token):
        print("Analytics told")


if __name__ == "__main__":
    main()
