# Blanket Run - Backend

Winter donation and distribution matching. Donors post blankets and warm clothes, shelters and
people post needs, and the backend ranks requests by **urgency + the coming cold forecast + scale
of need**, then pairs them with the nearest donations. Volunteers log each delivery.

**AWS services:** API Gateway (HTTP API), AWS Lambda (Python 3.12), Amazon DynamoDB,
Amazon Bedrock (free-text request parsing), deployed with AWS SAM.
**External:** Open-Meteo forecast + geocoding API (free, no key; not an AWS service).

```
template.yaml               SAM: API, 5 Lambdas, 3 DynamoDB tables, CORS, IAM
backend/
  common.py                 helpers: responses, validation, DynamoDB, geocode, weather, priority score
  health.py                 GET  /health
  donations.py              POST/GET /donations
  requests_api.py           POST/GET /requests, POST /parse, POST /requests/refresh-priority
  ai_parser.py              Bedrock (Converse API) parser + rule-based fallback
  matches.py                GET  /matches   (priority-first, nearest-first greedy matching)
  distributions.py          POST/GET /distributions, PATCH /distributions/{id}
frontend-connector/api.js   ready-made fetch client for the frontend team
seed/seed.py                loads demo data (Delhi, Noida, Shimla, Srinagar, Lucknow, Chandigarh)
events/                     sample events for `sam local invoke`
tests/test_backend.py       offline end-to-end tests (mocked DynamoDB)
```

## 1. Prerequisites (each backend laptop)
1. AWS CLI v2, AWS SAM CLI, Python 3.12, Git. (Docker only if you want `sam local`.)
2. `aws configure` -> access key, secret, region `ap-south-1`, output `json`.
3. Check: `aws sts get-caller-identity`.
4. **Bedrock access:** AWS console -> Amazon Bedrock -> Model access -> enable **Amazon Nova Lite**.
   Then open the model in the console and copy its **inference profile ID** for your region
   (expected `apac.amazon.nova-lite-v1:0` in ap-south-1 - confirm it in the console).
   If access isn't ready, deploy with `UseBedrock=false`; the rule-based parser takes over.

## 2. Run the tests (no AWS needed)
```bash
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install "moto[dynamodb]" boto3 pytest
pytest -q tests/
```

## 3. Deploy
```bash
sam build
sam deploy --guided
```
Answers for `--guided`: stack name `blanket-run`, region `ap-south-1`,
`BedrockModelId` = the ID from step 1.4, `UseBedrock` = `true` (or `false`),
`AllowedOrigin` = `*` for now, confirm changes `y`, allow IAM role creation `y`,
"HealthFunction/... has no authentication. Is this okay?" -> `y` for every function,
save to samconfig.toml `y`. Later deploys: `sam build && sam deploy`.

Copy **ApiUrl** from the Outputs, e.g. `https://abc123.execute-api.ap-south-1.amazonaws.com/prod`.

```bash
curl <ApiUrl>/health
python seed/seed.py <ApiUrl>
curl <ApiUrl>/matches
```

After the frontend is hosted (Amplify/S3), lock CORS to it:
`sam deploy --parameter-overrides AllowedOrigin=https://main.xxxx.amplifyapp.com` (no trailing slash).

## 4. Local API (optional, needs Docker)
`sam local` cannot create DynamoDB tables, so deploy once first, then point the local functions at
the deployed tables. Copy the three table names from the deploy Outputs into `events/env.json`, then:
```bash
sam build
sam local start-api --env-vars events/env.json        # http://127.0.0.1:3000
sam local invoke DonationsFunction -e events/create_donation.json --env-vars events/env.json
```
Simplest option for the hackathon: skip this and test against the deployed ApiUrl.

## 5. API contract (for the frontend)
Base URL = ApiUrl. All bodies are JSON. Errors: `{"error": "...", "details": ["..."]}` with 400/404/409.

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/health` | - | `{status:"ok"}` |
| POST | `/donations` | `donor_name*`, `quantity*`, `pickup_area*`, `item_type`, `contact`, `city`, `lat`, `lon`, `notes` | 201 donation |
| GET | `/donations` | `?status=available\|partially_allocated\|exhausted` | `{items, count}` |
| POST | `/requests` | `location*`, `quantity*`, `urgency` (low/medium/high), `item_type`, `people_count`, `requester_name`, `requester_type` (individual/shelter/ngo), `contact`, `city`, `lat`, `lon` **or just** `free_text` | 201 request incl. `min_temp_c`, `priority_score` (0-100), `priority_label`, `priority_breakdown` |
| GET | `/requests` | `?status=open\|partially_fulfilled\|fulfilled` | `{items, count}` sorted by priority |
| POST | `/parse` | `{free_text}` | `{parsed:{item_type,quantity,people_count,location,city,urgency,summary}, source:"bedrock"\|"rules"}` - preview to pre-fill the form |
| POST | `/requests/refresh-priority` | - | `{updated}` re-pulls forecasts (run before the demo) |
| GET | `/matches` | `?max_distance_km=&item_type=&limit=` | `{matches:[{request_id, donation_id, quantity, distance_km, priority_score, priority_label, urgency, min_temp_c, request_location, requester_name, donation_pickup_area, donor_name, item_type_match}], count, unmatched_requests}` |
| POST | `/distributions` | `donation_id*`, `request_id*`, `quantity*`, `volunteer_name` | 201 distribution (`status:"assigned"`), stock reserved. 409 if not enough stock |
| GET | `/distributions` | `?status=assigned\|dispatched\|delivered\|cancelled` | `{items, count}` |
| PATCH | `/distributions/{id}` | `{status:"dispatched"\|"delivered"\|"cancelled", volunteer_name?, note?}` | updated distribution with `history`. Cancel returns stock |

Status flow: `assigned -> dispatched -> delivered` (or `cancelled` before delivery).
Location: send `lat`/`lon` if the form has them (e.g. browser geolocation); otherwise the backend
geocodes `city` / `location` / `pickup_area` with Open-Meteo. Always include the **city** for best results.

The frontend can use `frontend-connector/api.js` directly: set `API_BASE_URL` and call
`BlanketRunAPI.createDonation(...)`, `getMatches()`, `updateDistribution(id, "delivered")`, etc.

## 6. How the priority score works (0-100)
- **Urgency** (max 40): low 10, medium 25, high 40.
- **Cold forecast** (max 40): lowest min temperature over the next 3 days at the request's location;
  15 C or warmer = 0, +2 per degree colder, capped at -5 C. Unknown weather = 10.
- **Scale** (max 20): based on max(quantity, people_count).
- Label: critical >= 75, high >= 55, medium >= 35, else low.

Matching: requests are taken highest priority first; each is filled from the nearest donations
with the same item type (any type if none match), until stock runs out.

## 7. Troubleshooting
- **CORS error in browser console:** check `AllowedOrigin` matches the frontend URL exactly, then redeploy.
- **`parse_source: "rules"` when you expected Bedrock:** check CloudWatch logs for `[bedrock]`;
  usually model access not granted or wrong `BedrockModelId`.
- **`min_temp_c` missing:** geocoding found no coordinates - send `city` or `lat`/`lon`.
- Logs: `sam logs -n RequestsFunction --stack-name blanket-run --tail`.
- Delete everything after the hackathon: `sam delete --stack-name blanket-run`.
