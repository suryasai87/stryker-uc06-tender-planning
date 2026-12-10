"""Live checks against the deployed app (OAuth bearer from the CLI profile; app proxies reject PATs).

    python tests/ui/live_api.py --url https://<app>.databricksapps.com [--profile fevm-serverless-stable-bico5u-oauth]

1. GET / -> 200 HTML; every GET /api/* the UI calls -> 200, data envelopes with source != synthetic.
2. End-to-end workflow (as the deployer viewing as Business Head): pick a pending priority review -> confirm ->
   the review is CONFIRMED and a PRIORITY_CONFIRMED history row exists for it (DB effect via /api/history);
   approve a seeded pending manual update made by a seeded maker -> APPROVED + FIELD_UPDATED history row.
Exits non-zero on the first failure.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import urllib.error
import urllib.request

GETS = ["/api/health", "/api/me", "/api/reference", "/api/platform/resources", "/api/dashboard", "/api/tenders",
        "/api/tenders/TND-2026-0001", "/api/priority/queue?status=all", "/api/inventory", "/api/fulfilment",
        "/api/approvals?status=ALL", "/api/notifications", "/api/history?limit=50", "/api/data-model", "/api/admin"]


def token(profile: str) -> str:
    out = subprocess.run(["databricks", "auth", "token", "--profile", profile], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)["access_token"]


class App:
    def __init__(self, url: str, tok: str) -> None:
        self.url, self.tok = url.rstrip("/"), tok

    def call(self, method: str, path: str, body=None, role: str | None = None) -> tuple[int, object]:
        headers = {"Authorization": f"Bearer {self.tok}", "Accept": "application/json"}
        if role:
            headers["X-View-As-Role"] = role
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(self.url + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                raw = r.read().decode()
                ctype = r.headers.get("content-type", "")
                return r.status, (json.loads(raw) if "json" in ctype else raw)
        except urllib.error.HTTPError as e:
            raw = e.read().decode()
            try:
                return e.code, json.loads(raw)
            except ValueError:
                return e.code, raw


def check(cond: bool, msg: str) -> None:
    print(("PASS " if cond else "FAIL ") + msg, flush=True)
    if not cond:
        sys.exit(1)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--profile", default="fevm-serverless-stable-bico5u-oauth")
    ap.add_argument("--skip-workflow", action="store_true")
    a = ap.parse_args()
    app = App(a.url, token(a.profile))

    code, body = app.call("GET", "/")
    check(code == 200 and isinstance(body, str) and "<div id=\"root\">" in body, f"GET / -> {code} HTML with the SPA root")
    for path in GETS:
        code, body = app.call("GET", path)
        ok = code == 200
        src = body.get("source") if isinstance(body, dict) else None
        if ok and isinstance(body, dict) and "data" in body:
            ok = src in ("lakebase", "warehouse") and body["data"] is not None
        check(ok, f"GET {path} -> {code}" + (f" source={src}" if src else "")
              + (f" reason={body.get('degraded_reason')}" if isinstance(body, dict) and body.get("degraded_reason") else ""))
    code, h = app.call("GET", "/api/health")
    check(h["status"] == "ok" and h["serving"]["status"] == "ready", f"health ok, serving {h['serving']['rows']}")
    if a.skip_workflow:
        return 0

    # --- priority: recommend -> confirm -> history row
    _, qd = app.call("GET", "/api/priority/queue?status=pending", role="BUSINESS_HEAD")
    items = qd["data"]["items"]
    check(bool(items), f"{len(items)} pending reviews in the Business Head queue")
    it = items[0]
    code, rv = app.call("POST", f"/api/priority/{it['tender_id']}/confirm",
                        {"cycle": it["cycle"], "comment": "Live check: confirmed by the Business Head"}, role="BUSINESS_HEAD")
    check(code == 200 and rv["status"] == "CONFIRMED", f"confirm {it['tender_id']} ({it['recommended_priority']}, "
                                                        f"SLA {it['sla']['state']}) -> {code} {rv.get('status')}")
    _, hist = app.call("GET", f"/api/history?tender_id={it['tender_id']}")
    row = next((x for x in hist["data"] if x["action"] == "PRIORITY_CONFIRMED"), None)
    check(row is not None and hist["source"] == "lakebase", f"history row in Lakebase: {row and {k: row[k] for k in ('history_id', 'actor', 'actor_role', 'new_value')}}")
    code, err = app.call("POST", f"/api/priority/{it['tender_id']}/confirm", {"cycle": it["cycle"]}, role="BUSINESS_HEAD")
    check(code == 409, f"second confirm -> {code} {err.get('code') if isinstance(err, dict) else err}")
    code, err = app.call("POST", f"/api/priority/{it['tender_id']}/override", {"cycle": it["cycle"], "priority": "P4", "reason": "x"},
                         role="SALES")
    check(code == 400, f"override with a short reason -> {code} (validation before authorisation)")
    code, err = app.call("POST", f"/api/priority/{it['tender_id']}/override",
                         {"cycle": it["cycle"], "priority": "P4", "reason": "Sales should not be able to do this"}, role="SALES")
    check(code == 403, f"override as Sales -> {code}")

    # --- maker-checker: approve a seeded request
    _, ap_ = app.call("GET", "/api/approvals?status=PENDING", role="BUSINESS_HEAD")
    cand = [x for x in ap_["data"]["items"] if x["can_approve"]]
    if cand:
        mu = cand[0]
        code, out = app.call("POST", f"/api/approvals/{mu['request_id']}/approve", {"comment": "Live check: evidence verified"},
                             role="BUSINESS_HEAD")
        check(code == 200 and out["status"] == "APPROVED", f"approve {mu['request_id']} ({mu['field']}) -> {code}")
        _, hist = app.call("GET", f"/api/history?tender_id={mu['tender_id']}")
        check(any(x["action"] == "FIELD_UPDATED" and x["entity_key"] == mu["entity_key"] for x in hist["data"]),
              f"FIELD_UPDATED history row for {mu['entity_type']} {mu['entity_key']}")
    else:
        print("INFO no seeded pending manual update left to approve (already approved in an earlier run)")
    print("ALL LIVE CHECKS PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
