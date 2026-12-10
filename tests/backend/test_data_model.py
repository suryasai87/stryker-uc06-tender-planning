"""ER payload: domains cover every table once, declared relationships point at real tables/columns, the workflow
table documentation matches the real DDL, the architecture has nodes and edges."""
from __future__ import annotations

from conftest import ADMIN, q

from backend.governance import data_model


def test_domains_cover_every_table_exactly_once():
    p = data_model.payload()
    ids = [t["id"] for t in p["tables"]]
    assigned = [i for d in p["domains"] for i in d["tables"]]
    assert sorted(assigned) == sorted(ids) and len(set(ids)) == len(ids)


def test_relationship_ends_exist():
    p = data_model.payload()
    cols = {t["id"]: {c["name"] for c in t["columns"]} for t in p["tables"]}
    for r in p["relationships"]:
        assert r["from_table"] in cols and r["to_table"] in cols, r
        assert r["from_columns"][0] in cols[r["from_table"]] and r["to_columns"][0] in cols[r["to_table"]], r


def test_primary_keys_and_architecture():
    p = data_model.payload()
    assert all(p["primary_keys"][t["id"]] for t in p["tables"])
    kinds = {n["kind"] for n in p["architecture"]["nodes"]}
    assert {"external", "uc", "lakebase", "app"} <= kinds and p["architecture"]["edges"]


def test_app_table_docs_match_real_ddl(pg):
    from backend.domain.schema import APP_TABLES

    for name, doc in APP_TABLES.items():
        real = {r[0] for r in q(pg, "SELECT column_name FROM information_schema.columns WHERE table_schema = 'tp_test' "
                                    "AND table_name = %s", (name,))}
        assert real == {c[0] for c in doc["columns"]}, name


def test_endpoint(client):
    body = client.get("/api/data-model", headers=ADMIN).json()
    assert body["data"]["tables"] and body["source"] == "lakebase"
