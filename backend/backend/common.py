"""Shared helpers: DynamoDB access, JSON responses, validation, geo + weather."""
import json
import math
import os
import time
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from decimal import Decimal

import boto3

_dynamodb = boto3.resource("dynamodb")

ITEM_TYPES = {"blanket", "coat", "sweater", "jacket", "gloves", "socks", "cap", "other"}
URGENCY_LEVELS = {"low": 1, "medium": 2, "high": 3}
ALLOWED_ORIGIN = os.environ.get("ALLOWED_ORIGIN", "*")


def table(env_name):
    return _dynamodb.Table(os.environ[env_name])


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_id(prefix):
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


# ---------- HTTP ----------
def _default(o):
    if isinstance(o, Decimal):
        return int(o) if o == o.to_integral_value() else float(o)
    raise TypeError(f"Not serializable: {type(o)}")


def response(status, body):
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
        },
        "body": json.dumps(body, default=_default),
    }


def ok(body):
    return response(200, body)


def created(body):
    return response(201, body)


def bad_request(msg, details=None):
    body = {"error": msg}
    if details:
        body["details"] = details
    return response(400, body)


def not_found(msg="Not found"):
    return response(404, {"error": msg})


def parse_body(event):
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        import base64
        raw = base64.b64decode(raw).decode("utf-8")
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        raise ValueError("Body must be valid JSON")
    if not isinstance(data, dict):
        raise ValueError("Body must be a JSON object")
    return data


def route(event):
    """Return (METHOD, path) for HTTP API payload v2 (and v1 as fallback)."""
    ctx = event.get("requestContext", {}).get("http", {})
    method = ctx.get("method") or event.get("httpMethod", "GET")
    path = event.get("rawPath") or event.get("path", "/")
    stage = event.get("requestContext", {}).get("stage")
    if stage and stage != "$default" and path.startswith(f"/{stage}/"):
        path = path[len(stage) + 1:]
    return method.upper(), path


def query_params(event):
    return event.get("queryStringParameters") or {}


# ---------- DynamoDB ----------
def to_dynamo(obj):
    """Convert floats to Decimal recursively (DynamoDB rejects float)."""
    return json.loads(json.dumps(obj, default=_default), parse_float=Decimal)


def scan_all(tbl):
    items, kwargs = [], {}
    while True:
        resp = tbl.scan(**kwargs)
        items.extend(resp.get("Items", []))
        if "LastEvaluatedKey" not in resp:
            return items
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]


# ---------- Validation ----------
def require_positive_int(data, key, errors):
    val = data.get(key)
    try:
        val = int(val)
        if val <= 0:
            raise ValueError
        return val
    except (TypeError, ValueError):
        errors.append(f"'{key}' must be a positive integer")
        return None


def clean_str(data, key, errors=None, required=False, max_len=300):
    val = data.get(key)
    if val is None or str(val).strip() == "":
        if required and errors is not None:
            errors.append(f"'{key}' is required")
        return None
    return str(val).strip()[:max_len]


def normalize_item_type(value):
    v = (value or "blanket").strip().lower().rstrip("s")
    return v if v in ITEM_TYPES else "other"


def optional_float(data, key, errors, lo, hi):
    val = data.get(key)
    if val in (None, ""):
        return None
    try:
        f = float(val)
        if not lo <= f <= hi:
            raise ValueError
        return f
    except (TypeError, ValueError):
        errors.append(f"'{key}' must be a number between {lo} and {hi}")
        return None


# ---------- Geo ----------
def haversine_km(lat1, lon1, lat2, lon2):
    if None in (lat1, lon1, lat2, lon2):
        return None
    lat1, lon1, lat2, lon2 = map(float, (lat1, lon1, lat2, lon2))
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(a)), 2)


def _http_get_json(url, timeout=5):
    req = urllib.request.Request(url, headers={"User-Agent": "blanket-run-hackathon/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def geocode(place):
    """Area/city name -> (lat, lon) using Open-Meteo geocoding (free, no key). None on failure."""
    if not place:
        return None, None
    try:
        q = urllib.parse.urlencode({"name": place, "count": 1, "language": "en", "format": "json"})
        data = _http_get_json(f"https://geocoding-api.open-meteo.com/v1/search?{q}")
        results = data.get("results") or []
        if results:
            return round(results[0]["latitude"], 4), round(results[0]["longitude"], 4)
    except Exception as exc:  # network issues must not break form submission
        print(f"[geocode] failed for '{place}': {exc}")
    return None, None


def resolve_location(data, errors, place_key):
    """Use lat/lon if given, else geocode the area/city text."""
    lat = optional_float(data, "lat", errors, -90, 90)
    lon = optional_float(data, "lon", errors, -180, 180)
    if lat is None or lon is None:
        for query in _geocode_candidates(clean_str(data, "city"), clean_str(data, place_key)):
            lat, lon = geocode(query)
            if lat is not None:
                break
    return lat, lon


def _geocode_candidates(city, place):
    """Open-Meteo geocodes place names (cities/towns), not full addresses, so try
    the city first, then each comma-separated chunk of the address from the end."""
    seen, out = set(), []
    parts = [city] + ([p.strip() for p in reversed(place.split(","))] if place else []) + [place]
    if place:
        parts.append(place.replace(",", " ").split()[-1])  # e.g. "old age home in Shimla" -> "Shimla"
    for p in parts:
        if p and p.lower() not in seen:
            seen.add(p.lower())
            out.append(p)
    return out[:5]


# ---------- Weather + priority ----------
_weather_cache = {}  # survives between warm Lambda invocations


def min_temp_forecast(lat, lon, days=3):
    """Lowest forecast min temperature (deg C) over the next `days` days via Open-Meteo. None on failure."""
    if lat is None or lon is None:
        return None
    key = (round(float(lat), 1), round(float(lon), 1))
    cached = _weather_cache.get(key)
    if cached and time.time() - cached[0] < 1800:
        return cached[1]
    try:
        q = urllib.parse.urlencode({
            "latitude": lat, "longitude": lon,
            "daily": "temperature_2m_min", "forecast_days": days, "timezone": "auto",
        })
        data = _http_get_json(f"https://api.open-meteo.com/v1/forecast?{q}")
        temps = [t for t in data.get("daily", {}).get("temperature_2m_min", []) if t is not None]
        value = round(min(temps), 1) if temps else None
        _weather_cache[key] = (time.time(), value)
        return value
    except Exception as exc:
        print(f"[weather] failed for {lat},{lon}: {exc}")
        return None


def cold_score(min_temp):
    """0..40 points. 15C or warmer = 0, every degree colder adds 2, capped at 40 (<= -5C)."""
    if min_temp is None:
        return 10  # unknown weather -> neutral bump
    return max(0, min(40, round((15 - float(min_temp)) * 2)))


def priority_score(urgency, quantity, people_count, min_temp):
    """0..100. Urgency (max 40) + cold forecast (max 40) + scale of need (max 20)."""
    urgency_pts = {1: 10, 2: 25, 3: 40}[URGENCY_LEVELS.get(urgency, 2)]
    need = max(int(quantity or 0), int(people_count or 0))
    scale_pts = min(20, need // 5 * 2 + (2 if need else 0))
    cold_pts = cold_score(min_temp)
    total = urgency_pts + cold_pts + scale_pts
    return {
        "score": total,
        "breakdown": {"urgency": urgency_pts, "cold": cold_pts, "scale": scale_pts},
        "label": "critical" if total >= 75 else "high" if total >= 55 else "medium" if total >= 35 else "low",
    }
