"""Playwright smoke of every page on the DEPLOYED app + one UI workflow, with screenshots.

    uv run --no-project --python 3.11 --with playwright --index-url https://pypi-proxy.dev.databricks.com/simple/ \
        python tests/ui/smoke.py --url https://<app>.databricksapps.com --shots docs/screenshots

* Chrome (``channel="chrome"``); the OAuth bearer is added by ``context.route`` ONLY for the app host (fonts get none).
* Starts from a clean demo (POST /api/admin/reset-demo), so every run sees the same seeded state.
* Each page: navigates, waits for the page header, fails on an ErrorBoundary, on a synthetic source pill or on any
  console error / page error coming from the app; saves a viewport screenshot.
* UI workflow: view as Business Head -> Priority Review -> confirm the escalated PGIMER review -> the decision shows,
  and the change-history row is verified through /api/history (Lakebase).
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

PAGES = [
    ("01-how-it-works", "/how-it-works", None),
    ("02-dashboard", "/dashboard", None),
    ("03-tenders", "/tenders", None),
    ("04-tender-detail", "/tenders/TND-2026-0001", None),
    ("05-priority-review", "/priority", "BUSINESS_HEAD"),
    ("06-inventory", "/inventory", None),
    ("07-fulfilment", "/fulfilment", None),
    ("08-approvals", "/approvals", "BUSINESS_HEAD"),
    ("09-notifications", "/notifications", None),
    ("10-data-model", "/data-model", None),
    ("11-admin", "/admin", None),
]


def bearer(profile: str) -> str:
    out = subprocess.run(["databricks", "auth", "token", "--profile", profile], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)["access_token"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--profile", default="fevm-serverless-stable-bico5u-oauth")
    ap.add_argument("--shots", default="docs/screenshots")
    a = ap.parse_args()
    base = a.url.rstrip("/")
    host = urlparse(base).netloc
    shots = Path(a.shots)
    shots.mkdir(parents=True, exist_ok=True)
    tok = bearer(a.profile)
    auth = {"Authorization": f"Bearer {tok}"}
    failures: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        ctx = browser.new_context(viewport={"width": 1600, "height": 1000}, color_scheme="dark")

        def add_auth(route):
            if urlparse(route.request.url).netloc == host:
                route.continue_(headers={**route.request.headers, **auth})
            else:
                route.continue_()

        ctx.route("**/*", add_auth)
        page = ctx.new_page()
        errors: list[str] = []
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text} @ {m.location.get('url', '')}")
                if m.type == "error" and host in (m.location.get("url") or base) else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))

        r = page.request.post(f"{base}/api/admin/reset-demo", data=json.dumps({"reason": "Playwright smoke: start from the seed"}),
                              headers={**auth, "Content-Type": "application/json"})
        print(f"reset-demo -> {r.status}")
        if r.status != 200:
            failures.append(f"reset-demo {r.status} {r.text()[:200]}")

        page.goto(f"{base}/how-it-works", wait_until="domcontentloaded")
        for name, path, role in PAGES:
            page.evaluate("r => { if (r) localStorage.setItem('tp-view-as-role', r); else localStorage.removeItem('tp-view-as-role'); }", role)
            errors.clear()
            page.goto(f"{base}{path}", wait_until="domcontentloaded")
            try:
                page.wait_for_selector('[data-testid="page-header"]', timeout=45000)
                page.wait_for_load_state("networkidle", timeout=45000)
            except Exception as exc:  # noqa: BLE001
                failures.append(f"{path}: header/network wait failed ({type(exc).__name__})")
            page.wait_for_timeout(1200)
            if page.locator('[data-testid="error-boundary"]').count():
                failures.append(f"{path}: ErrorBoundary shown")
            if page.locator('[data-testid="screen-forbidden"]').count():
                failures.append(f"{path}: forbidden for the role used")
            pills = page.locator('[data-testid="source-pill"]')
            srcs = [pills.nth(i).get_attribute("data-source") for i in range(pills.count())]
            if "synthetic" in srcs:
                failures.append(f"{path}: synthetic source pill")
            page.screenshot(path=str(shots / f"{name}.png"))
            app_errors = [e for e in errors if "favicon" not in e]
            if app_errors:
                failures.append(f"{path}: {app_errors[:3]}")
            print(f"{'OK  ' if not app_errors else 'ERR '} {path:28s} source={srcs} role={role or 'admin'}")

        # ER explorer: switch levels
        page.evaluate("() => localStorage.removeItem('tp-view-as-role')")
        page.goto(f"{base}/data-model", wait_until="domcontentloaded")
        page.wait_for_selector('[data-testid="page-header"]', timeout=45000)
        page.wait_for_timeout(2500)
        for level in ("Domains", "Entities", "Columns"):
            btn = page.get_by_role("radio", name=level)
            if btn.count():
                btn.first.click()
                page.wait_for_timeout(1500)
        page.screenshot(path=str(shots / "10b-data-model-columns.png"))

        # UI workflow: Business Head confirms the escalated PGIMER review
        page.evaluate("() => localStorage.setItem('tp-view-as-role', 'BUSINESS_HEAD')")
        page.goto(f"{base}/priority", wait_until="domcontentloaded")
        item = page.locator('[data-testid="queue-item"][data-tender="TND-2026-0003"]')
        item.wait_for(timeout=45000)
        item.locator('[data-testid="toggle-factors"]').click()
        page.wait_for_timeout(800)
        page.screenshot(path=str(shots / "12-priority-factors-pgimer.png"))
        item.locator('[data-testid="confirm-btn"]').click()
        page.locator('[data-testid="confirm-dialog"]').wait_for(timeout=10000)
        page.locator('[data-testid="confirm-dialog-text"]').fill("Strategic PGIMER spine tender - release Gurugram stock first")
        page.locator('[data-testid="confirm-dialog-submit"]').click()
        page.wait_for_timeout(4000)
        res = page.request.get(f"{base}/api/history?tender_id=TND-2026-0003", headers=auth).json()
        row = next((h for h in res["data"] if h["action"] == "PRIORITY_CONFIRMED"), None)
        if not row or res["source"] != "lakebase":
            failures.append(f"UI confirm: no PRIORITY_CONFIRMED history row in Lakebase ({res.get('source')})")
        else:
            print(f"OK   UI workflow: PGIMER confirmed -> history #{row['history_id']} by {row['actor']} as {row['actor_role']}: "
                  f"{row['reason']}")
        q = page.request.get(f"{base}/api/priority/queue?status=all", headers={**auth, "X-View-As-Role": "BUSINESS_HEAD"}).json()
        st = next(i for i in q["data"]["items"] if i["tender_id"] == "TND-2026-0003")
        if st["status"] != "CONFIRMED":
            failures.append(f"UI confirm: review status {st['status']}")
        page.goto(f"{base}/tenders/TND-2026-0003", wait_until="domcontentloaded")
        page.wait_for_selector('[data-testid="page-header"]', timeout=45000)
        page.wait_for_timeout(1500)
        page.screenshot(path=str(shots / "13-tender-pgimer-after-confirm.png"))
        page.evaluate("() => localStorage.removeItem('tp-view-as-role')")
        browser.close()

    if failures:
        print("FAILURES:\n  " + "\n  ".join(failures))
        return 1
    print(f"SMOKE PASSED: {len(PAGES)} pages, screenshots in {shots}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
