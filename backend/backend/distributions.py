"""Distribution log (volunteer view).

POST  /distributions            confirm a match: {donation_id, request_id, quantity, volunteer_name?}
                                 -> stock is reserved atomically, status 'assigned'
GET   /distributions            list (?status=assigned|dispatched|delivered|cancelled)
PATCH /distributions/{id}       {status: dispatched|delivered|cancelled, volunteer_name?, note?}
                                 cancelled returns the quantity to the donation and request."""
import os

from botocore.exceptions import ClientError

from common import (_dynamodb, bad_request, clean_str, created, new_id, not_found, now_iso, ok,
                    parse_body, query_params, require_positive_int, response, route, scan_all,
                    table, to_dynamo)

# The resource's client auto-serializes plain Python values (no {"S": ...} wrappers needed).
_client = _dynamodb.meta.client

# allowed status transitions
TRANSITIONS = {
    "assigned": {"dispatched", "cancelled"},
    "dispatched": {"delivered", "cancelled"},
    "delivered": set(),
    "cancelled": set(),
}


def _adjust_stock(donation_id, request_id, delta):
    """delta < 0 reserves stock, delta > 0 releases it. Atomic across both tables."""
    cond = "attribute_exists(id)"
    if delta < 0:
        cond += " AND remaining_quantity >= :need"
    vals = {":d": delta}
    if delta < 0:
        vals[":need"] = -delta
    _client.transact_write_items(TransactItems=[
        {"Update": {
            "TableName": os.environ["DONATIONS_TABLE"],
            "Key": {"id": donation_id},
            "UpdateExpression": "SET remaining_quantity = remaining_quantity + :d",
            "ConditionExpression": cond,
            "ExpressionAttributeValues": vals,
        }},
        {"Update": {
            "TableName": os.environ["REQUESTS_TABLE"],
            "Key": {"id": request_id},
            "UpdateExpression": "SET remaining_quantity = remaining_quantity + :d",
            "ConditionExpression": cond,
            "ExpressionAttributeValues": vals,
        }},
    ])
    _refresh_status("DONATIONS_TABLE", donation_id,
                    lambda rem, total: "exhausted" if rem <= 0 else "available" if rem >= total else "partially_allocated")
    _refresh_status("REQUESTS_TABLE", request_id,
                    lambda rem, total: "fulfilled" if rem <= 0 else "open" if rem >= total else "partially_fulfilled")


def _refresh_status(env, item_id, rule):
    tbl = table(env)
    item = tbl.get_item(Key={"id": item_id}).get("Item")
    if item:
        status = rule(int(item["remaining_quantity"]), int(item["quantity"]))
        tbl.update_item(Key={"id": item_id}, UpdateExpression="SET #s = :s",
                        ExpressionAttributeNames={"#s": "status"}, ExpressionAttributeValues={":s": status})


def create_distribution(event):
    try:
        data = parse_body(event)
    except ValueError as e:
        return bad_request(str(e))
    errors = []
    donation_id = clean_str(data, "donation_id", errors, required=True, max_len=40)
    request_id = clean_str(data, "request_id", errors, required=True, max_len=40)
    quantity = require_positive_int(data, "quantity", errors)
    if errors:
        return bad_request("Validation failed", errors)

    donation = table("DONATIONS_TABLE").get_item(Key={"id": donation_id}).get("Item")
    req = table("REQUESTS_TABLE").get_item(Key={"id": request_id}).get("Item")
    if not donation:
        return not_found(f"Donation {donation_id} not found")
    if not req:
        return not_found(f"Request {request_id} not found")

    try:
        _adjust_stock(donation_id, request_id, -quantity)
    except ClientError as e:
        if e.response["Error"]["Code"] in ("TransactionCanceledException", "ConditionalCheckFailedException"):
            return response(409, {"error": "Not enough remaining quantity on the donation or the request",
                                  "donation_remaining": donation.get("remaining_quantity"),
                                  "request_remaining": req.get("remaining_quantity")})
        raise

    ts = now_iso()
    item = {
        "id": new_id("dist"),
        "donation_id": donation_id,
        "request_id": request_id,
        "quantity": quantity,
        "item_type": req.get("item_type"),
        "from_area": donation.get("pickup_area"),
        "to_location": req.get("location"),
        "donor_name": donation.get("donor_name"),
        "requester_name": req.get("requester_name"),
        "volunteer_name": clean_str(data, "volunteer_name", max_len=100),
        "status": "assigned",
        "history": [{"status": "assigned", "at": ts}],
        "created_at": ts,
        "updated_at": ts,
    }
    item = {k: v for k, v in item.items() if v is not None}
    table("DISTRIBUTIONS_TABLE").put_item(Item=to_dynamo(item))
    return created(item)


def update_distribution(event, dist_id):
    try:
        data = parse_body(event)
    except ValueError as e:
        return bad_request(str(e))
    new_status = str(data.get("status") or "").lower()
    tbl = table("DISTRIBUTIONS_TABLE")
    item = tbl.get_item(Key={"id": dist_id}).get("Item")
    if not item:
        return not_found(f"Distribution {dist_id} not found")
    if new_status not in TRANSITIONS.get(item["status"], set()):
        return bad_request(f"Cannot change status from '{item['status']}' to '{new_status}'",
                           [f"Allowed: {sorted(TRANSITIONS.get(item['status'], set()))}"])

    if new_status == "cancelled":
        _adjust_stock(item["donation_id"], item["request_id"], int(item["quantity"]))

    ts = now_iso()
    entry = {"status": new_status, "at": ts}
    note = clean_str(data, "note", max_len=300)
    if note:
        entry["note"] = note
    item["status"] = new_status
    item["updated_at"] = ts
    item["history"] = list(item.get("history", [])) + [entry]
    volunteer = clean_str(data, "volunteer_name", max_len=100)
    if volunteer:
        item["volunteer_name"] = volunteer
    if new_status == "delivered":
        item["delivered_at"] = ts
    tbl.put_item(Item=to_dynamo(item))
    return ok(item)


def list_distributions(event):
    items = scan_all(table("DISTRIBUTIONS_TABLE"))
    status = query_params(event).get("status")
    if status:
        items = [i for i in items if i.get("status") == status]
    items.sort(key=lambda i: i.get("updated_at", ""), reverse=True)
    return ok({"items": items, "count": len(items)})


def handler(event, context):
    method, path = route(event)
    if method == "POST":
        return create_distribution(event)
    if method == "GET":
        return list_distributions(event)
    if method == "PATCH":
        dist_id = (event.get("pathParameters") or {}).get("id") or path.rstrip("/").split("/")[-1]
        return update_distribution(event, dist_id)
    return bad_request(f"Unsupported method {method}")
