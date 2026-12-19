"""POST /donations (create) and GET /donations (list)."""
from common import (bad_request, clean_str, created, new_id, normalize_item_type, now_iso, ok,
                    parse_body, query_params, require_positive_int, resolve_location, route,
                    scan_all, table, to_dynamo)


def create_donation(event):
    try:
        data = parse_body(event)
    except ValueError as e:
        return bad_request(str(e))

    errors = []
    donor_name = clean_str(data, "donor_name", errors, required=True, max_len=100)
    pickup_area = clean_str(data, "pickup_area", errors, required=True)
    quantity = require_positive_int(data, "quantity", errors)
    lat, lon = resolve_location(data, errors, "pickup_area")
    if errors:
        return bad_request("Validation failed", errors)

    item = {
        "id": new_id("don"),
        "donor_name": donor_name,
        "contact": clean_str(data, "contact", max_len=100),
        "item_type": normalize_item_type(data.get("item_type")),
        "quantity": quantity,
        "remaining_quantity": quantity,
        "pickup_area": pickup_area,
        "city": clean_str(data, "city", max_len=100),
        "lat": lat,
        "lon": lon,
        "notes": clean_str(data, "notes", max_len=500),
        "status": "available",  # available | partially_allocated | exhausted
        "created_at": now_iso(),
    }
    item = {k: v for k, v in item.items() if v is not None}
    table("DONATIONS_TABLE").put_item(Item=to_dynamo(item))
    return created(item)


def list_donations(event):
    items = scan_all(table("DONATIONS_TABLE"))
    status = query_params(event).get("status")
    if status:
        items = [i for i in items if i.get("status") == status]
    items.sort(key=lambda i: i.get("created_at", ""), reverse=True)
    return ok({"items": items, "count": len(items)})


def handler(event, context):
    method, _ = route(event)
    if method == "POST":
        return create_donation(event)
    if method == "GET":
        return list_donations(event)
    return bad_request(f"Unsupported method {method}")
