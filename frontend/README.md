# Blanket Run - Frontend

Plain HTML + CSS + JavaScript. No npm, no build step. It talks to the Blanket Run backend
(API Gateway + Lambda + DynamoDB + Bedrock) through `js/api.js`, which has the same functions
as `blanket-run-backend/frontend-connector/api.js`.

```
index.html            page shell + navigation + language button
css/styles.css        snowy winter-night theme (frosted cards, icicles, snowy hills), works on mobile
js/snow.js            falling snow animation (canvas, off for reduced-motion users)
js/config.js          THE ONLY FILE YOU EDIT: API_BASE_URL and USE_MOCK
js/i18n.js            all English + Hindi text (ask a Hindi speaker to proofread)
js/mock.js            in-browser fake backend (same responses, same priority + matching rules)
js/api.js             BlanketRunAPI client (real API or mock, based on config.js)
js/pages-extra.js     Live map, Impact dashboard, Browse & track pages
js/app.js             Overview, Donate, Request, Matches, Deliveries + router, live refresh, WhatsApp, CSV
vendor/leaflet/       Leaflet 1.9.4 map library (BSD-2, bundled so no CDN is needed)
```

Fonts (Nunito + Mountains of Christmas) load from Google Fonts; without internet the page falls back to system fonts.

## Pages
| Page | URL | What it does | Backend calls |
|---|---|---|---|
| Overview | `#/` | stats + 5 most urgent requests | GET /donations, /requests, /distributions |
| Donate | `#/donate` | donation form, GPS button, reference ID + "Track it" link | POST /donations |
| Request help | `#/request` | AI fills the form from free text, shows the priority score | POST /parse, POST /requests |
| Matches | `#/matches` | priority-sorted matches, Assign volunteer, "Needs local donors", live refresh | GET /matches (100 km default, 0 = no limit), POST /distributions, POST /requests/refresh-priority |
| Deliveries | `#/deliveries` | status tabs, dispatch/deliver/cancel, WhatsApp share, CSV export, live refresh | GET /distributions, PATCH /distributions/{id} |
| Live map | `#/map` | pins coloured by priority, donations, dashed match lines, layer toggles, live refresh | GET /donations, /requests, /matches |
| Impact | `#/impact` | KPIs, delivery pipeline, charts: requests by priority, coldest places, available vs needed by city (+ table view) | GET /donations, /requests, /distributions |
| Browse & track | `#/browse` | track any don_/req_/dist_ reference with its delivery timeline; browse all donations/requests with status filter + search | GET lists |

Extras: **हिंदी / English** button in the top bar (remembered per browser) · **Live (30 s)** switch on
Matches, Deliveries, Map and Impact (pauses while you type or the tab is hidden) · **WhatsApp** button
sends the volunteer pickup + drop details with Google Maps links · **Export CSV** opens in Excel (Hindi safe).

Fonts load from Google Fonts and map tiles from OpenStreetMap (both need internet; the app still works without them).

---|---|---|
| Overview | `#/` | GET /donations, GET /requests, GET /distributions (stats + top 5 urgent requests) |
| Donate | `#/donate` | POST /donations |
| Request help | `#/request` | POST /parse (AI fills the form), POST /requests (shows the priority score) |
| Matches | `#/matches` | GET /matches (default 100 km limit, 0 = no limit; "Needs local donors" lists unmatched), POST /requests/refresh-priority, POST /distributions ("Assign") |
| Deliveries | `#/deliveries` | GET /distributions?status=, PATCH /distributions/{id} (dispatched / delivered / cancelled) |

---

## Step 1 - Get the files
1. Download the `blanket-run-frontend` folder (or `blanket-run-frontend.zip` and unzip it).
2. Put it somewhere simple, for example `D:\NAAC\blanket-run-frontend`.

## Step 2 - Run it on your laptop with demo data (no backend needed)
`js/config.js` points at the live API. To use demo data, first set `USE_MOCK: true`.

**Option A (demo data only):** double-click `index.html`. This works ONLY while `USE_MOCK: true`.
With the live API, a double-clicked file is blocked by the browser (CORS, origin `null`), so use Option B.

**Option B (use this for the live API):** open a terminal in the folder and run
```
python -m http.server 5500
```
then open http://localhost:5500 in the browser. Stop it with Ctrl+C.

Try the full flow: Request help -> paste a sentence -> "Fill the form from my text" -> Submit,
then Matches -> type a volunteer name -> Assign, then Deliveries -> Mark dispatched -> Mark delivered.
The yellow "Demo data" badge in the top right means you are on mock data.
"Reset demo data" in the footer puts the demo data back to the start.

## Step 3 - Connect to the real backend
`js/config.js` is ALREADY set to the deployed backend
(`https://2g9xyamwn0.execute-api.ap-south-1.amazonaws.com/prod`, `USE_MOCK: false`).
To go back to demo data, set `USE_MOCK: true`. For reference, this is how it was set up:
1. Sandeep runs `sam deploy` and copies **ApiUrl** from the Outputs,
   e.g. `https://abc123.execute-api.ap-south-1.amazonaws.com/prod`.
2. Open `js/config.js` and change it to:
   ```js
   window.BR_CONFIG = {
     API_BASE_URL: "https://abc123.execute-api.ap-south-1.amazonaws.com/prod",
     USE_MOCK: false,
   };
   ```
   No trailing slash. Keep the quotes.
3. Save, run `python -m http.server 5500`, open http://localhost:5500 and refresh (Ctrl+F5). The badge now says **Live API** in green.
4. Check: Overview shows the seeded donations and requests (Sandeep runs `python seed/seed.py <ApiUrl>`).
5. If something fails, press F12 -> Console:
   - `CORS` error with origin `null`: you double-clicked the file. Use `python -m http.server 5500`.
   - Other `CORS` error: the backend's `AllowedOrigin` must be `*` or exactly your site URL. Ask Sandeep to redeploy.
   - `Failed to fetch` / 404: the ApiUrl is wrong or missing `/prod`.

## Step 4 - Host it on AWS Amplify (recommended, no Git needed)
1. Make a zip of the **contents** of the folder, so `index.html` is at the top level of the zip
   (select `index.html`, `css`, `js`, `vendor`, `README.md` -> right-click -> Send to -> Compressed folder).
   Do not zip the outer folder itself.
2. AWS Console -> region **Asia Pacific (Mumbai) ap-south-1** -> search **Amplify** -> open it.
3. **Create new app** -> choose **Deploy without Git** -> Next.
4. App name `blanket-run`, environment/branch name `main`.
5. Method **Drag and drop** -> drop the zip -> **Save and deploy**.
6. Wait for the deployment to show **Deployed**, then open the domain it shows,
   e.g. `https://main.d1abc2xyz.amplifyapp.com`.
7. To update later: Amplify -> your app -> **Deploy updates** -> drop the new zip.
8. Send the Amplify URL to Sandeep. He locks CORS to it with
   `sam deploy --parameter-overrides AllowedOrigin=https://main.d1abc2xyz.amplifyapp.com` (no trailing slash).

Reference: [Deploying an app to Amplify without a Git repository](https://docs.aws.amazon.com/amplify/latest/userguide/manual-deploys.html).

### Alternative: S3 static website
1. S3 -> Create bucket (e.g. `blanket-run-web-<yourname>`, ap-south-1), **uncheck** "Block all public access", confirm.
2. Upload `index.html`, `css/`, `js/`, `vendor/` (keep the folders).
3. Bucket -> Properties -> Static website hosting -> Enable, index document `index.html`.
4. Bucket -> Permissions -> Bucket policy:
   ```json
   {"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":"*","Action":"s3:GetObject",
     "Resource":"arn:aws:s3:::blanket-run-web-<yourname>/*"}]}
   ```
5. Open the "Bucket website endpoint" URL from Properties. Amplify is easier and gives HTTPS, so prefer it.

## Demo-day checklist
- [ ] `config.js` has the real ApiUrl and `USE_MOCK: false`, badge shows **Live API**.
- [ ] Press **Refresh forecast** on Matches before recording, so temperatures are current.
- [ ] Record: Overview -> Request help with AI text -> priority score -> Matches -> Assign -> Deliveries -> delivered.
