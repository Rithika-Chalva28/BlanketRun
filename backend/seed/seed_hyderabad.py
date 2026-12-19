"""Extra demo data for Hyderabad / Secunderabad and Adilabad. Safe to re-run (existing names skipped).
Usage: python seed/seed_hyderabad.py <API_BASE_URL>. Names and phones are fictional."""
import json
import sys
import urllib.request

DONATIONS = [
    {"donor_name": "Deccan Warmth Collective", "contact": "9000000101", "item_type": "blanket", "quantity": 50,
     "pickup_area": "Begumpet", "city": "Hyderabad", "lat": 17.4447, "lon": 78.4664},
    {"donor_name": "Gachibowli Tech Park Volunteers", "contact": "9000000102", "item_type": "blanket", "quantity": 35,
     "pickup_area": "Gachibowli", "city": "Hyderabad", "lat": 17.4401, "lon": 78.3489},
    {"donor_name": "Old City Traders Group", "contact": "9000000103", "item_type": "blanket", "quantity": 45,
     "pickup_area": "Charminar", "city": "Hyderabad", "lat": 17.3616, "lon": 78.4747},
    {"donor_name": "Osmania Campus Student Volunteers", "contact": "9000000104", "item_type": "sweater", "quantity": 30,
     "pickup_area": "Osmania University", "city": "Hyderabad", "lat": 17.4126, "lon": 78.5287},
    {"donor_name": "Kukatpally Residents Welfare Association", "contact": "9000000105", "item_type": "jacket", "quantity": 20,
     "pickup_area": "Kukatpally", "city": "Hyderabad", "lat": 17.4948, "lon": 78.3996},
    {"donor_name": "Dilsukhnagar Youth Club", "contact": "9000000106", "item_type": "socks", "quantity": 60,
     "pickup_area": "Dilsukhnagar", "city": "Hyderabad", "lat": 17.3688, "lon": 78.5247},
    {"donor_name": "Banjara Hills Families", "contact": "9000000107", "item_type": "coat", "quantity": 15,
     "pickup_area": "Banjara Hills", "city": "Hyderabad", "lat": 17.4156, "lon": 78.4347},
    {"donor_name": "Adilabad District Volunteers", "contact": "9000000108", "item_type": "blanket", "quantity": 40,
     "pickup_area": "Adilabad town", "city": "Adilabad", "lat": 19.6641, "lon": 78.5320},
]

REQUESTS = [
    {"requester_name": "Night Shelter, Secunderabad Station", "requester_type": "shelter", "item_type": "blanket",
     "quantity": 40, "people_count": 50, "location": "Secunderabad Railway Station", "city": "Secunderabad",
     "lat": 17.4337, "lon": 78.5016, "urgency": "high"},
    {"requester_name": "Families at MGBS bus station", "item_type": "blanket", "quantity": 25, "people_count": 30,
     "location": "MGBS, Imlibun", "city": "Hyderabad", "lat": 17.3784, "lon": 78.4842, "urgency": "high"},
    {"requester_name": "Construction workers camp, Kondapur", "item_type": "blanket", "quantity": 30, "people_count": 30,
     "location": "Kondapur", "city": "Hyderabad", "lat": 17.4700, "lon": 78.3630, "urgency": "medium"},
    {"requester_name": "Old Age Home, Mehdipatnam", "requester_type": "shelter", "item_type": "sweater",
     "quantity": 20, "people_count": 20, "location": "Mehdipatnam", "city": "Hyderabad",
     "lat": 17.3950, "lon": 78.4400, "urgency": "high"},
    {"requester_name": "Street children, Koti", "requester_type": "ngo", "item_type": "jacket", "quantity": 12,
     "location": "Koti", "city": "Hyderabad", "lat": 17.3850, "lon": 78.4867, "urgency": "medium"},
    {"requester_name": "Footpath dwellers, Nampally Station", "item_type": "socks", "quantity": 40, "people_count": 40,
     "location": "Hyderabad Deccan (Nampally) Station", "city": "Hyderabad", "lat": 17.3924, "lon": 78.4675,
     "urgency": "low"},
    {"requester_name": "Patient attendants, Afzalgunj", "item_type": "blanket", "quantity": 20, "people_count": 25,
     "location": "Afzalgunj (Osmania General Hospital)", "city": "Hyderabad", "lat": 17.3713, "lon": 78.4776,
     "urgency": "medium"},
    {"requester_name": "Tribal hamlet near Utnoor", "requester_type": "ngo", "item_type": "blanket",
     "quantity": 45, "people_count": 60, "location": "Utnoor, Adilabad district", "city": "Adilabad",
     "lat": 19.3667, "lon": 78.7667, "urgency": "high"},
        {"requester_name": "Gandhi Hospital volunteers", "location": "Gandhi Hospital, Secunderabad", "city": "Secunderabad", "lat": 17.4241, "lon": 78.5042,
     "free_text": "Urgent: we need 15 blankets tonight for families sleeping outside Gandhi Hospital, Secunderabad"},
]


def call(base, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base.rstrip("/") + path, data=data, method="POST" if body is not None else "GET",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read())


def main():
    if len(sys.argv) != 2:
        sys.exit("Usage: python seed/seed_hyderabad.py <API_BASE_URL>")
    base = sys.argv[1]
    have_donors = {d.get("donor_name") for d in call(base, "/donations")["items"]}
    have_requesters = {r.get("requester_name") for r in call(base, "/requests")["items"]}
    added = skipped = 0
    for d in DONATIONS:
        if d["donor_name"] in have_donors:
            print(f"skip     (exists)  {d['donor_name']}"); skipped += 1; continue
        r = call(base, "/donations", d)
        print(f"donation {r['id']}  {r['quantity']:>3} {r['item_type']:<8} {r['pickup_area']}, {d['city']}")
        added += 1
    for q in REQUESTS:
        if q["requester_name"] in have_requesters:
            print(f"skip     (exists)  {q['requester_name']}"); skipped += 1; continue
        r = call(base, "/requests", q)
        print(f"request  {r['id']}  {r['quantity']:>3} {r['item_type']:<8} {r['location']:<40} "
              f"min {r.get('min_temp_c')}C  priority {r['priority_score']} ({r['priority_label']})")
        added += 1
    print(f"\nDone: {added} added, {skipped} skipped. Open GET /matches to see the new pairings.")


if __name__ == "__main__":
    main()