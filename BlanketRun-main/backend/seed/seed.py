"""Load demo data into a deployed (or `sam local start-api`) Blanket Run API.
Usage:  python seed/seed.py https://xxxx.execute-api.ap-south-1.amazonaws.com/prod
Uses only the Python standard library."""
import json
import sys
import urllib.request

DONATIONS = [
    {"donor_name": "Asha Foundation", "contact": "9000000001", "item_type": "blanket", "quantity": 40, "pickup_area": "Connaught Place", "city": "Delhi", "lat": 28.6315, "lon": 77.2167},
    {"donor_name": "Ravi Kumar", "contact": "9000000002", "item_type": "blanket", "quantity": 12, "pickup_area": "Sector 18", "city": "Noida", "lat": 28.5708, "lon": 77.3261},
    {"donor_name": "Green Valley School", "item_type": "sweater", "quantity": 25, "pickup_area": "Mall Road", "city": "Shimla", "lat": 31.1048, "lon": 77.1734},
    {"donor_name": "Hope Collective", "item_type": "jacket", "quantity": 15, "pickup_area": "Hazratganj", "city": "Lucknow", "lat": 26.8500, "lon": 80.9462},
    {"donor_name": "Meera S", "item_type": "coat", "quantity": 8, "pickup_area": "Sector 17", "city": "Chandigarh", "lat": 30.7398, "lon": 76.7827},
    {"donor_name": "Warm Hands NGO", "item_type": "blanket", "quantity": 30, "pickup_area": "Lal Chowk", "city": "Srinagar", "lat": 34.0737, "lon": 74.8090},
]

REQUESTS = [
    {"requester_name": "Night Shelter, Kashmere Gate", "requester_type": "shelter", "item_type": "blanket", "quantity": 30, "people_count": 45, "location": "Kashmere Gate", "city": "Delhi", "lat": 28.6670, "lon": 77.2280, "urgency": "high"},
    {"requester_name": "Old Age Home", "requester_type": "shelter", "item_type": "sweater", "quantity": 20, "people_count": 20, "location": "Sanjauli", "city": "Shimla", "lat": 31.1033, "lon": 77.1890, "urgency": "high"},
    {"requester_name": "Construction workers camp", "item_type": "blanket", "quantity": 15, "people_count": 15, "location": "Sector 62", "city": "Noida", "lat": 28.6270, "lon": 77.3720, "urgency": "medium"},
    {"requester_name": "Charbagh station families", "item_type": "jacket", "quantity": 10, "location": "Charbagh", "city": "Lucknow", "lat": 26.8320, "lon": 80.9220, "urgency": "medium"},
    {"requester_name": "Dal Lake boat community", "item_type": "blanket", "quantity": 25, "people_count": 30, "location": "Dal Gate", "city": "Srinagar", "lat": 34.0837, "lon": 74.8355, "urgency": "high"},
    {"requester_name": "Street kids, Sector 22", "item_type": "coat", "quantity": 6, "location": "Sector 22", "city": "Chandigarh", "lat": 30.7333, "lon": 76.7794, "urgency": "low"},
    # Free-text request: parsed by Bedrock (or the rule-based fallback)
    {"free_text": "Urgent: we need 12 blankets tonight for elderly people sleeping near Anand Vihar bus terminal, Delhi", "city": "Delhi"},
]


def post(base, path, body):
    req = urllib.request.Request(base.rstrip("/") + path, data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read())


def main():
    if len(sys.argv) != 2:
        sys.exit("Usage: python seed/seed.py <API_BASE_URL>")
    base = sys.argv[1]
    for d in DONATIONS:
        r = post(base, "/donations", d)
        print(f"donation {r['id']}  {r['quantity']:>3} {r['item_type']:<8} {r['pickup_area']}")
    for q in REQUESTS:
        r = post(base, "/requests", q)
        print(f"request  {r['id']}  {r['quantity']:>3} {r['item_type']:<8} {r['location']:<35} "
              f"min {r.get('min_temp_c')}C  priority {r['priority_score']} ({r['priority_label']})")
    print("\nDone. Open GET /matches to see the suggested pairings.")


if __name__ == "__main__":
    main()
