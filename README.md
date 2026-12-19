# Blanket Run

Blanket Run matches winter donations (blankets and warm clothes) with the people and shelters who need them, serving the most urgent and coldest requests first.

Built for the WeMakeDevs AWS Winter hackathon (open innovation).

## The problem

Warm clothes are often available, but not where the cold is worst. Blanket Run puts donors, requesters and volunteers in one place and decides who should be served first.

## How it works

1. **Donors** post what they can give and where it can be picked up.
2. **Requesters** (individuals, shelters, NGOs) post what they need, using a form or a sentence in their own words.
3. The backend gives every request a **priority score from 0 to 100** and pairs requests with nearby donations.
4. **Volunteers** assign, dispatch and deliver, and each step is recorded.

## Priority score

| Part | Points | Based on |
|---|---|---|
| Urgency | up to 40 | low, medium or high |
| Cold | up to 40 | lowest forecast temperature over the next 3 days |
| Scale | up to 20 | number of items or people |

Requests are matched highest score first. Each one is filled from the nearest donations of the same item type (any type if none match), within 100 km by default.

## Features

- Donation and request forms, with text that pre-fills the request form
- Priority-ranked matches and volunteer assignment
- Delivery tracking: assigned, dispatched, delivered or cancelled (cancelling returns the stock)
- Live map, impact dashboard, and tracking by reference ID
- English and Hindi interface
- WhatsApp sharing and CSV export

## Architecture

```mermaid
flowchart LR
    U[Browser<br>HTML, CSS, JS] --> G[Amazon API Gateway<br>HTTP API]
    G --> L[AWS Lambda<br>Python 3.12, 5 functions]
    L --> D[(Amazon DynamoDB<br>3 tables)]
    L -. text parsing .-> B[Amazon Bedrock<br>Nova Lite]
    L --> W[Open-Meteo<br>forecast and geocoding]
```

**AWS services:** API Gateway, Lambda, DynamoDB and Bedrock, defined with AWS SAM in the Mumbai region (ap-south-1).

**Text parsing:** the code calls Amazon Bedrock and falls back to a rule-based parser if Bedrock is disabled or unavailable. The `source` field of `POST /parse` shows which one answered (`bedrock` or `rules`).

**External service:** [Open-Meteo](https://open-meteo.com/) provides forecasts and geocoding.

## Repository

| Folder | Contents |
|---|---|
| [`backend/`](backend/README.md) | SAM template, Lambda code, seed data, tests, API reference and deploy steps |
| [`frontend/`](frontend/README.md) | Static web app with no build step, and hosting steps |

## Run the frontend locally

```bash
cd frontend
python -m http.server 5500
```

Open http://localhost:5500. The app uses the deployed API set in `frontend/js/config.js`, so anything you submit is saved there. To try it with in-browser demo data instead, set `USE_MOCK: true`.

## Current limitations

This is a hackathon prototype:

- The API has no sign-in, so anyone with the URL can read and write data, including any contact details entered. Use test data only.
- The rule-based parser can pick up extra words as part of the location, so check the pre-filled form before submitting.
