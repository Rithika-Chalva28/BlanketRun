"""GET /matches - suggest donation -> request pairings (priority first, nearest donation first).
Donations farther than MAX_MATCH_DISTANCE_KM (default 100) are not suggested; ?max_distance_km=0 means no limit."""
import os

from common import bad_request, haversine_km, ok, query_params, scan_all, table


def _limit_or_none(value):
    v = float(value)
    return v if v > 0 else None


try:
    DEFAULT_MAX_DISTANCE_KM = _limit_or_none(os.environ.get("MAX_MATCH_DISTANCE_KM", "100"))
except ValueError:
    DEFAULT_MAX_DISTANCE_KM = 100.0


def _num(v, default=0):
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def compute_matches(donations, requests, max_distance_km=None, item_type=None):
    stock = {d["id"]: int(_num(d.get("remaining_quantity"))) for d in donations}
    open_reqs = [r for r in requests if r.get("status") != "fulfilled" and _num(r.get("remaining_quantity")) > 0]
    if item_type:
        open_reqs = [r for r in open_reqs if r.get("item_type") == item_type]
    open_reqs.sort(key=lambda r: (-_num(r.get("priority_score")), r.get("created_at", "")))

    matches, unmatched = [], []
    for r in open_reqs:
        need = int(_num(r.get("remaining_quantity")))
        cands = []
        for d in donations:
            if stock.get(d["id"], 0) <= 0:
                continue
            dist = haversine_km(r.get("lat"), r.get("lon"), d.get("lat"), d.get("lon"))
            if max_distance_km is not None and (dist is None or dist > max_distance_km):
                continue
            same = d.get("item_type") == r.get("item_type")
            cands.append((0 if same else 1, dist if dist is not None else 1e9, d, dist, same))
        if any(c[0] == 0 for c in cands):
            cands = [c for c in cands if c[0] == 0]
        cands.sort(key=lambda c: (c[0], c[1]))

        for _, _, d, dist, same in cands:
            if need <= 0:
                break
            qty = min(need, stock[d["id"]])
            stock[d["id"]] -= qty
            need -= qty
            matches.append({
                "request_id": r["id"],
                "donation_id": d["id"],
                "quantity": qty,
                "item_type": r.get("item_type"),
                "item_type_match": same,
                "distance_km": dist,
                "priority_score": r.get("priority_score"),
                "priority_label": r.get("priority_label"),
                "urgency": r.get("urgency"),
                "min_temp_c": r.get("min_temp_c"),
                "request_location": r.get("location"),
                "requester_name": r.get("requester_name"),
                "donation_pickup_area": d.get("pickup_area"),
                "donor_name": d.get("donor_name"),
            })
        if need > 0:
            unmatched.append({"request_id": r["id"], "location": r.get("location"),
                              "item_type": r.get("item_type"), "still_needed": need,
                              "priority_score": r.get("priority_score")})
    return matches, unmatched


def handler(event, context):
    qp = query_params(event)
    max_d = DEFAULT_MAX_DISTANCE_KM
    if qp.get("max_distance_km") not in (None, ""):
        try:
            max_d = _limit_or_none(qp["max_distance_km"])
        except ValueError:
            return bad_request("'max_distance_km' must be a number")
    try:
        limit = int(qp.get("limit", 50))
    except ValueError:
        return bad_request("'limit' must be an integer")

    donations = scan_all(table("DONATIONS_TABLE"))
    requests = scan_all(table("REQUESTS_TABLE"))
    matches, unmatched = compute_matches(donations, requests, max_d, qp.get("item_type"))
    return ok({"matches": matches[:limit], "count": len(matches), "unmatched_requests": unmatched,
               "max_distance_km": max_d})