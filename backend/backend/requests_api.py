"""POST /requests, GET /requests, POST /parse, POST /requests/refresh-priority.
(Named requests_api.py so it does not shadow the popular 'requests' library.)"""
from ai_parser import parse_request_text
from common import (URGENCY_LEVELS, bad_request, clean_str, created, min_temp_forecast, new_id,
                    normalize_item_type, now_iso, ok, parse_body, priority_score, query_params,
                    require_positive_int, resolve_location, route, scan_all, table, to_dynamo)


def parse_text(event):
    try:
        data = parse_body(event)
    except ValueError as e:
        return bad_request(str(e))
    text = clean_str(data, "free_text", max_len=1000)
    if not text:
        return bad_request("'free_text' is required")
    parsed, source = parse_request_text(text)
    return ok({"parsed": parsed, "source": source})


def create_request(event):
    try:
        data = parse_body(event)
    except ValueError as e:
        return bad_request(str(e))

    parse_source = None
    free_text = clean_str(data, "free_text", max_len=1000)
    if free_text:
        parsed, parse_source = parse_request_text(free_text)
        # Fields typed in the form win over AI-parsed ones.
        merged = {k: v for k, v in parsed.items() if v is not None}
        merged.update({k: v for k, v in data.items() if v not in (None, "")})
        data = merged

    errors = []
    requester_name = clean_str(data, "requester_name", max_len=100) or "Anonymous"
    location = clean_str(data, "location", errors, required=True)
    quantity = require_positive_int(data, "quantity", errors)
    urgency = str(data.get("urgency") or "medium").lower()
    if urgency not in URGENCY_LEVELS:
        errors.append("'urgency' must be one of low, medium, high")
    people_count = None
    if data.get("people_count") not in (None, ""):
        people_count = require_positive_int(data, "people_count", errors)
    lat, lon = resolve_location(data, errors, "location")
    if errors:
        return bad_request("Validation failed", errors)

    min_temp = min_temp_forecast(lat, lon)
    prio = priority_score(urgency, quantity, people_count, min_temp)

    item = {
        "id": new_id("req"),
        "requester_name": requester_name,
        "contact": clean_str(data, "contact", max_len=100),
        "requester_type": clean_str(data, "requester_type", max_len=30) or "individual",  # individual | shelter | ngo
        "item_type": normalize_item_type(data.get("item_type")),
        "quantity": quantity,
        "remaining_quantity": quantity,
        "people_count": people_count,
        "location": location,
        "city": clean_str(data, "city", max_len=100),
        "lat": lat,
        "lon": lon,
        "urgency": urgency,
        "free_text": free_text,
        "parse_source": parse_source,
        "summary": clean_str(data, "summary", max_len=200),
        "min_temp_c": min_temp,
        "priority_score": prio["score"],
        "priority_label": prio["label"],
        "priority_breakdown": prio["breakdown"],
        "status": "open",  # open | partially_fulfilled | fulfilled
        "created_at": now_iso(),
    }
    item = {k: v for k, v in item.items() if v is not None}
    table("REQUESTS_TABLE").put_item(Item=to_dynamo(item))
    return created(item)


def list_requests(event):
    items = scan_all(table("REQUESTS_TABLE"))
    status = query_params(event).get("status")
    if status:
        items = [i for i in items if i.get("status") == status]
    items.sort(key=lambda i: (-float(i.get("priority_score", 0)), i.get("created_at", "")))
    return ok({"items": items, "count": len(items)})


def refresh_priority(event):
    """Re-pull the forecast for every open request and recompute its score (use before the demo)."""
    tbl = table("REQUESTS_TABLE")
    updated = 0
    for r in scan_all(tbl):
        if r.get("status") == "fulfilled":
            continue
        min_temp = min_temp_forecast(r.get("lat"), r.get("lon"))
        prio = priority_score(r.get("urgency"), r.get("quantity"), r.get("people_count"), min_temp)
        r.update({"min_temp_c": min_temp, "priority_score": prio["score"],
                  "priority_label": prio["label"], "priority_breakdown": prio["breakdown"]})
        tbl.put_item(Item=to_dynamo({k: v for k, v in r.items() if v is not None}))
        updated += 1
    return ok({"updated": updated})


def handler(event, context):
    method, path = route(event)
    if method == "POST" and path.endswith("/parse"):
        return parse_text(event)
    if method == "POST" and path.endswith("/refresh-priority"):
        return refresh_priority(event)
    if method == "POST":
        return create_request(event)
    if method == "GET":
        return list_requests(event)
    return bad_request(f"Unsupported method {method}")
