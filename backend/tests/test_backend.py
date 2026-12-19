"""Offline end-to-end tests with mocked DynamoDB (moto). Weather/geocode/Bedrock are stubbed.
Run:  pip install "moto[dynamodb]" boto3 pytest  &&  pytest -q tests/"""
import json
import os
import sys

import boto3
import pytest
from moto import mock_aws

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ.update({
    "AWS_DEFAULT_REGION": "ap-south-1", "AWS_ACCESS_KEY_ID": "x", "AWS_SECRET_ACCESS_KEY": "x",
    "DONATIONS_TABLE": "Donations", "REQUESTS_TABLE": "Requests", "DISTRIBUTIONS_TABLE": "Distributions",
    "USE_BEDROCK": "false",
})

COORDS = {"Delhi": (28.61, 77.21), "Noida": (28.54, 77.39), "Shimla": (31.10, 77.17)}
TEMPS = {(28.6, 77.2): 6.0, (28.5, 77.4): 7.0, (31.1, 77.2): -3.0}


def ev(method, path, body=None, qs=None, path_params=None):
    return {"rawPath": "/prod" + path, "requestContext": {"stage": "prod", "http": {"method": method}},
            "body": json.dumps(body) if body is not None else None,
            "queryStringParameters": qs, "pathParameters": path_params}


def call(handler, *a, **kw):
    r = handler(ev(*a, **kw), None)
    return r["statusCode"], json.loads(r["body"])


@pytest.fixture
def api(monkeypatch):
    with mock_aws():
        ddb = boto3.resource("dynamodb")
        for name in ("Donations", "Requests", "Distributions"):
            ddb.create_table(TableName=name, BillingMode="PAY_PER_REQUEST",
                             AttributeDefinitions=[{"AttributeName": "id", "AttributeType": "S"}],
                             KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}])
        for m in [m for m in sys.modules if m in ("common", "donations", "requests_api", "matches", "distributions", "ai_parser", "health")]:
            del sys.modules[m]
        import common
        monkeypatch.setattr(common, "geocode", lambda p: COORDS.get(p, (None, None)))
        monkeypatch.setattr(common, "min_temp_forecast",
                            lambda lat, lon, days=3: TEMPS.get((round(lat, 1), round(lon, 1))) if lat else None)
        import donations, requests_api, matches, distributions, health
        monkeypatch.setattr(requests_api, "min_temp_forecast", common.min_temp_forecast)
        monkeypatch.setattr(common, "resolve_location", common.resolve_location)
        yield {"don": donations.handler, "req": requests_api.handler, "match": matches.handler,
               "dist": distributions.handler, "health": health.handler}


def test_full_flow(api):
    assert call(api["health"], "GET", "/health")[0] == 200

    s, d1 = call(api["don"], "POST", "/donations", {"donor_name": "Asha", "quantity": 20, "pickup_area": "Delhi", "item_type": "blankets"})
    assert s == 201 and d1["item_type"] == "blanket" and d1["lat"] == 28.61
    s, d2 = call(api["don"], "POST", "/donations", {"donor_name": "Ravi", "quantity": 10, "pickup_area": "Noida"})
    assert s == 201

    # validation
    s, err = call(api["don"], "POST", "/donations", {"donor_name": "", "quantity": -1})
    assert s == 400 and len(err["details"]) >= 2

    s, r_cold = call(api["req"], "POST", "/requests", {"requester_name": "Shelter A", "location": "Shimla", "quantity": 15, "urgency": "high"})
    assert s == 201 and r_cold["min_temp_c"] == -3.0 and r_cold["priority_label"] == "critical"
    s, r_mild = call(api["req"], "POST", "/requests", {"location": "Noida", "quantity": 8, "urgency": "low"})
    assert r_mild["priority_score"] < r_cold["priority_score"]

    # free text (rule-based fallback because USE_BEDROCK=false)
    s, r_text = call(api["req"], "POST", "/requests", {"free_text": "Urgent: 12 blankets needed for elderly people near Delhi"})
    assert s == 201 and r_text["quantity"] == 12 and r_text["urgency"] == "high" and r_text["parse_source"] == "rules"
    s, p = call(api["req"], "POST", "/parse", {"free_text": "need 5 coats at Noida bus stand"})
    assert p["parsed"]["item_type"] == "coat" and p["parsed"]["quantity"] == 5

    s, lst = call(api["req"], "GET", "/requests")
    scores = [i["priority_score"] for i in lst["items"]]
    assert scores == sorted(scores, reverse=True)

    s, m = call(api["match"], "GET", "/matches")
    assert s == 200 and m["matches"][0]["request_id"] == r_cold["id"]
    assert sum(x["quantity"] for x in m["matches"]) == 30  # all stock allocated

    first = m["matches"][0]
    s, dist = call(api["dist"], "POST", "/distributions", {"donation_id": first["donation_id"], "request_id": first["request_id"], "quantity": first["quantity"], "volunteer_name": "Kiran"})
    assert s == 201 and dist["status"] == "assigned"

    # over-allocation -> 409
    s, _ = call(api["dist"], "POST", "/distributions", {"donation_id": first["donation_id"], "request_id": r_mild["id"], "quantity": 999})
    assert s == 409

    s, up = call(api["dist"], "PATCH", f"/distributions/{dist['id']}", {"status": "dispatched"}, path_params={"id": dist["id"]})
    assert s == 200 and up["status"] == "dispatched"
    s, up = call(api["dist"], "PATCH", f"/distributions/{dist['id']}", {"status": "delivered"}, path_params={"id": dist["id"]})
    assert up["status"] == "delivered" and len(up["history"]) == 3
    s, _ = call(api["dist"], "PATCH", f"/distributions/{dist['id']}", {"status": "dispatched"}, path_params={"id": dist["id"]})
    assert s == 400

    s, reqs = call(api["req"], "GET", "/requests", qs={"status": "partially_fulfilled"})
    s2, reqs_f = call(api["req"], "GET", "/requests", qs={"status": "fulfilled"})
    assert any(r["id"] == r_cold["id"] for r in reqs["items"] + reqs_f["items"])


def test_cancel_restores_stock(api):
    _, d = call(api["don"], "POST", "/donations", {"donor_name": "A", "quantity": 5, "pickup_area": "Delhi"})
    _, r = call(api["req"], "POST", "/requests", {"location": "Delhi", "quantity": 5})
    _, dist = call(api["dist"], "POST", "/distributions", {"donation_id": d["id"], "request_id": r["id"], "quantity": 5})
    _, dons = call(api["don"], "GET", "/donations")
    assert dons["items"][0]["status"] == "exhausted"
    s, _ = call(api["dist"], "PATCH", f"/distributions/{dist['id']}", {"status": "cancelled"}, path_params={"id": dist["id"]})
    assert s == 200
    _, dons = call(api["don"], "GET", "/donations")
    assert dons["items"][0]["remaining_quantity"] == 5 and dons["items"][0]["status"] == "available"
