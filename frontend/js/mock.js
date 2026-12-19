// In-browser mock of the Blanket Run backend. Same routes, same response shapes, same
// priority score and matching rules as the Python Lambdas, so the UI behaves the same once
// USE_MOCK is switched off. Data is kept in localStorage; "Reset demo data" clears it.
const MockAPI = (() => {
  const KEY = "blanketrun_mock_v2";
  const ITEM_TYPES = ["blanket", "coat", "sweater", "jacket", "gloves", "socks", "cap", "other"];
  const URG = { low: 1, medium: 2, high: 3 };
  const DEFAULT_MAX_DISTANCE_KM = 100; // backend SAM parameter MaxMatchDistanceKm

  // Approximate city coordinates and a fixed "forecast" min temperature for the demo.
  const CITIES = {
    delhi: { lat: 28.6139, lon: 77.209, temp: 6.5 },
    noida: { lat: 28.5355, lon: 77.391, temp: 6.0 },
    shimla: { lat: 31.1048, lon: 77.1734, temp: -1.5 },
    srinagar: { lat: 34.0837, lon: 74.7973, temp: -4.0 },
    lucknow: { lat: 26.8467, lon: 80.9462, temp: 8.0 },
    chandigarh: { lat: 30.7333, lon: 76.7794, temp: 5.0 },
    mumbai: { lat: 19.076, lon: 72.8777, temp: 19.0 },
    bengaluru: { lat: 12.9716, lon: 77.5946, temp: 16.0 },
    hyderabad: { lat: 17.385, lon: 78.4867, temp: 15.0 },
    jaipur: { lat: 26.9124, lon: 75.7873, temp: 7.0 },
  };

  const now = () => new Date().toISOString().replace(/\.\d+Z$/, "+00:00");
  const newId = (p) => `${p}_${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`;
  const delay = (ms = 250) => new Promise((r) => setTimeout(r, ms));
  const clone = (o) => JSON.parse(JSON.stringify(o));

  class ApiError extends Error {}
  const fail = (error, details) => { throw new ApiError(details ? `${error}: ${details.join(", ")}` : error); };

  function normItem(v) {
    const t = String(v || "blanket").trim().toLowerCase().replace(/s$/, "");
    return ITEM_TYPES.includes(t) ? t : "other";
  }

  function lookupCity(...names) {
    for (const n of names) {
      if (!n) continue;
      for (const part of String(n).toLowerCase().split(/[,\s]+/).reverse()) {
        if (CITIES[part]) return CITIES[part];
      }
    }
    return null;
  }

  function resolveLoc(data, placeKey) {
    const lat = data.lat !== undefined && data.lat !== "" ? Number(data.lat) : null;
    const lon = data.lon !== undefined && data.lon !== "" ? Number(data.lon) : null;
    if (lat != null && lon != null && !isNaN(lat) && !isNaN(lon)) return { lat, lon };
    const c = lookupCity(data.city, data[placeKey]);
    return c ? { lat: c.lat, lon: c.lon } : { lat: null, lon: null };
  }

  function minTemp(lat, lon) {
    if (lat == null || lon == null) return null;
    let best = null, bestD = Infinity;
    for (const c of Object.values(CITIES)) {
      const d = haversine(lat, lon, c.lat, c.lon);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best && bestD < 150 ? best.temp : null;
  }

  function haversine(lat1, lon1, lat2, lon2) {
    if ([lat1, lon1, lat2, lon2].some((v) => v == null)) return null;
    const rad = (x) => (x * Math.PI) / 180;
    const dp = rad(lat2 - lat1), dl = rad(lon2 - lon1);
    const a = Math.sin(dp / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dl / 2) ** 2;
    return Math.round(2 * 6371 * Math.asin(Math.sqrt(a)) * 100) / 100;
  }

  function priority(urgency, quantity, people, temp) {
    const u = { 1: 10, 2: 25, 3: 40 }[URG[urgency] || 2];
    const need = Math.max(Number(quantity) || 0, Number(people) || 0);
    const s = Math.min(20, Math.floor(need / 5) * 2 + (need ? 2 : 0));
    const c = temp == null ? 10 : Math.max(0, Math.min(40, Math.round((15 - temp) * 2)));
    const total = u + c + s;
    return {
      score: total,
      breakdown: { urgency: u, cold: c, scale: s },
      label: total >= 75 ? "critical" : total >= 55 ? "high" : total >= 35 ? "medium" : "low",
    };
  }

  function posInt(data, key, errors) {
    const v = Number(data[key]);
    if (!Number.isInteger(v) || v <= 0) { errors.push(`'${key}' must be a positive integer`); return null; }
    return v;
  }
  const str = (v, max = 300) => (v == null || String(v).trim() === "" ? undefined : String(v).trim().slice(0, max));
  const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

  // ---- rule-based free-text parser (same idea as the backend fallback) ----
  function parseText(text) {
    const t = text.toLowerCase();
    const nums = [...t.matchAll(/\b(\d{1,5})\b/g)].map((m) => Number(m[1]));
    let item = "blanket";
    for (const it of ITEM_TYPES) if (new RegExp(`\\b${it}s?\\b`).test(t)) { item = it; break; }
    const qtyMatch = t.match(new RegExp(`(\\d{1,5})\\s+(?:warm\\s+)?${item}`));
    const peopleMatch = t.match(/(\d{1,5})\s+(?:people|persons|families|kids|children|elderly|workers)/);
    const urgency = /urgent|tonight|asap|immediately|freezing|elderly|children|kids|sick|baby|babies/.test(t)
      ? "high" : /soon|this week|cold/.test(t) ? "medium" : "medium";
    const cityHit = Object.keys(CITIES).find((c) => t.includes(c));
    const locMatch = text.match(/(?:near|at|in)\s+([^.,;]+(?:,\s*[A-Za-z ]+)?)/i);
    const quantity = qtyMatch ? Number(qtyMatch[1]) : nums[0] || 1;
    return {
      item_type: item,
      quantity,
      people_count: peopleMatch ? Number(peopleMatch[1]) : null,
      location: locMatch ? locMatch[1].trim() : text.slice(0, 80),
      city: cityHit ? cityHit[0].toUpperCase() + cityHit.slice(1) : null,
      urgency,
      summary: `Needs ${quantity} ${item}(s)${cityHit ? " in " + cityHit[0].toUpperCase() + cityHit.slice(1) : ""}.`,
    };
  }

  // ---- storage ----
  function load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) return s; } catch (e) { /* ignore */ }
    return seed();
  }
  function save(db) { localStorage.setItem(KEY, JSON.stringify(db)); }

  function seed() {
    const db = { donations: [], requests: [], distributions: [] };
    const D = [
      { donor_name: "Asha Foundation", contact: "9000000001", item_type: "blanket", quantity: 40, pickup_area: "Connaught Place", city: "Delhi", lat: 28.6315, lon: 77.2167 },
      { donor_name: "Ravi Kumar", contact: "9000000002", item_type: "blanket", quantity: 12, pickup_area: "Sector 18", city: "Noida", lat: 28.5708, lon: 77.3261 },
      { donor_name: "Green Valley School", item_type: "sweater", quantity: 25, pickup_area: "Mall Road", city: "Shimla", lat: 31.1048, lon: 77.1734 },
      { donor_name: "Hope Collective", item_type: "jacket", quantity: 15, pickup_area: "Hazratganj", city: "Lucknow", lat: 26.85, lon: 80.9462 },
      { donor_name: "Meera S", item_type: "coat", quantity: 8, pickup_area: "Sector 17", city: "Chandigarh", lat: 30.7398, lon: 76.7827 },
      { donor_name: "Warm Hands NGO", item_type: "blanket", quantity: 30, pickup_area: "Lal Chowk", city: "Srinagar", lat: 34.0737, lon: 74.809 },
    ];
    const R = [
      { requester_name: "Night Shelter, Kashmere Gate", requester_type: "shelter", item_type: "blanket", quantity: 30, people_count: 45, location: "Kashmere Gate", city: "Delhi", lat: 28.667, lon: 77.228, urgency: "high" },
      { requester_name: "Old Age Home", requester_type: "shelter", item_type: "sweater", quantity: 20, people_count: 20, location: "Sanjauli", city: "Shimla", lat: 31.1033, lon: 77.189, urgency: "high" },
      { requester_name: "Construction workers camp", item_type: "blanket", quantity: 15, people_count: 15, location: "Sector 62", city: "Noida", lat: 28.627, lon: 77.372, urgency: "medium" },
      { requester_name: "Charbagh station families", item_type: "jacket", quantity: 10, location: "Charbagh", city: "Lucknow", lat: 26.832, lon: 80.922, urgency: "medium" },
      { requester_name: "Dal Lake boat community", item_type: "blanket", quantity: 25, people_count: 30, location: "Dal Gate", city: "Srinagar", lat: 34.0837, lon: 74.8355, urgency: "high" },
      { requester_name: "Street kids, Sector 22", item_type: "coat", quantity: 6, location: "Sector 22", city: "Chandigarh", lat: 30.7333, lon: 76.7794, urgency: "low" },
      // same free-text request as backend seed/seed.py
      { free_text: "Urgent: we need 12 blankets tonight for elderly people sleeping near Anand Vihar bus terminal, Delhi", city: "Delhi" },
    ];
    D.forEach((d) => db.donations.push(makeDonation(d)));
    R.forEach((r) => db.requests.push(makeRequest(r)));
    save(db);
    return db;
  }

  function makeDonation(data) {
    const errors = [];
    const donor_name = str(data.donor_name, 100);
    const pickup_area = str(data.pickup_area);
    if (!donor_name) errors.push("'donor_name' is required");
    if (!pickup_area) errors.push("'pickup_area' is required");
    const quantity = posInt(data, "quantity", errors);
    if (errors.length) fail("Validation failed", errors);
    const { lat, lon } = resolveLoc(data, "pickup_area");
    return strip({
      id: newId("don"), donor_name, contact: str(data.contact, 100), item_type: normItem(data.item_type),
      quantity, remaining_quantity: quantity, pickup_area, city: str(data.city, 100), lat, lon,
      notes: str(data.notes, 500), status: "available", created_at: now(),
    });
  }

  function makeRequest(input) {
    let data = input, parse_source;
    const free_text = str(input.free_text, 1000);
    if (free_text) {
      parse_source = "rules";
      const parsed = strip(parseText(free_text));
      data = { ...parsed, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== "" && v != null)) };
    }
    const errors = [];
    const location = str(data.location);
    if (!location) errors.push("'location' is required");
    const quantity = posInt(data, "quantity", errors);
    const urgency = String(data.urgency || "medium").toLowerCase();
    if (!URG[urgency]) errors.push("'urgency' must be one of low, medium, high");
    let people_count = null;
    if (data.people_count != null && data.people_count !== "") people_count = posInt(data, "people_count", errors);
    if (errors.length) fail("Validation failed", errors);
    const { lat, lon } = resolveLoc(data, "location");
    const t = minTemp(lat, lon);
    const p = priority(urgency, quantity, people_count, t);
    return strip({
      id: newId("req"), requester_name: str(data.requester_name, 100) || "Anonymous", contact: str(data.contact, 100),
      requester_type: str(data.requester_type, 30) || "individual", item_type: normItem(data.item_type),
      quantity, remaining_quantity: quantity, people_count, location, city: str(data.city, 100), lat, lon,
      urgency, free_text, parse_source, summary: str(data.summary, 200), min_temp_c: t,
      priority_score: p.score, priority_label: p.label, priority_breakdown: p.breakdown,
      status: "open", created_at: now(),
    });
  }

  function refreshStatus(db, donId, reqId) {
    const d = db.donations.find((x) => x.id === donId);
    const r = db.requests.find((x) => x.id === reqId);
    if (d) d.status = d.remaining_quantity <= 0 ? "exhausted" : d.remaining_quantity >= d.quantity ? "available" : "partially_allocated";
    if (r) r.status = r.remaining_quantity <= 0 ? "fulfilled" : r.remaining_quantity >= r.quantity ? "open" : "partially_fulfilled";
  }

  function computeMatches(donations, requests, maxD, itemType) {
    const stock = Object.fromEntries(donations.map((d) => [d.id, Number(d.remaining_quantity) || 0]));
    let open = requests.filter((r) => r.status !== "fulfilled" && Number(r.remaining_quantity) > 0);
    if (itemType) open = open.filter((r) => r.item_type === itemType);
    open.sort((a, b) => b.priority_score - a.priority_score || (a.created_at || "").localeCompare(b.created_at || ""));
    const matches = [], unmatched = [];
    for (const r of open) {
      let need = Number(r.remaining_quantity);
      let cands = [];
      for (const d of donations) {
        if ((stock[d.id] || 0) <= 0) continue;
        const dist = haversine(r.lat, r.lon, d.lat, d.lon);
        if (maxD != null && (dist == null || dist > maxD)) continue;
        const same = d.item_type === r.item_type;
        cands.push({ rank: same ? 0 : 1, sortD: dist ?? 1e9, d, dist, same });
      }
      if (cands.some((c) => c.rank === 0)) cands = cands.filter((c) => c.rank === 0);
      cands.sort((a, b) => a.rank - b.rank || a.sortD - b.sortD);
      for (const c of cands) {
        if (need <= 0) break;
        const qty = Math.min(need, stock[c.d.id]);
        stock[c.d.id] -= qty;
        need -= qty;
        matches.push({
          request_id: r.id, donation_id: c.d.id, quantity: qty, item_type: r.item_type, item_type_match: c.same,
          distance_km: c.dist, priority_score: r.priority_score, priority_label: r.priority_label, urgency: r.urgency,
          min_temp_c: r.min_temp_c, request_location: r.location, requester_name: r.requester_name,
          donation_pickup_area: c.d.pickup_area, donor_name: c.d.donor_name,
        });
      }
      if (need > 0) unmatched.push({ request_id: r.id, location: r.location, item_type: r.item_type, still_needed: need, priority_score: r.priority_score });
    }
    return { matches, unmatched };
  }

  const TRANSITIONS = { assigned: ["dispatched", "cancelled"], dispatched: ["delivered", "cancelled"], delivered: [], cancelled: [] };

  async function handle(method, path, body = {}, query = {}) {
    await delay();
    const db = load();
    const q = query || {};
    body = body || {};
    const byStatus = (items) => (q.status ? items.filter((i) => i.status === q.status) : items);

    if (path === "/health") return { status: "ok" };

    if (path === "/donations" && method === "POST") {
      const d = makeDonation(body); db.donations.push(d); save(db); return clone(d);
    }
    if (path === "/donations") {
      const items = byStatus(db.donations).sort((a, b) => b.created_at.localeCompare(a.created_at));
      return clone({ items, count: items.length });
    }
    if (path === "/parse") {
      const text = str(body.free_text, 1000);
      if (!text) fail("'free_text' is required");
      await delay(500);
      return { parsed: parseText(text), source: "rules" };
    }
    if (path === "/requests/refresh-priority") {
      let updated = 0;
      for (const r of db.requests) {
        if (r.status === "fulfilled") continue;
        const t = minTemp(r.lat, r.lon), p = priority(r.urgency, r.quantity, r.people_count, t);
        Object.assign(r, { min_temp_c: t ?? undefined, priority_score: p.score, priority_label: p.label, priority_breakdown: p.breakdown });
        updated++;
      }
      save(db); return { updated };
    }
    if (path === "/requests" && method === "POST") {
      const r = makeRequest(body); db.requests.push(r); save(db); return clone(r);
    }
    if (path === "/requests") {
      const items = byStatus(db.requests).sort((a, b) => b.priority_score - a.priority_score || a.created_at.localeCompare(b.created_at));
      return clone({ items, count: items.length });
    }
    if (path === "/matches") {
      // Same rule as the backend: default 100 km limit, ?max_distance_km overrides, 0 (or less) = no limit.
      let maxD = DEFAULT_MAX_DISTANCE_KM;
      if (q.max_distance_km != null && q.max_distance_km !== "") {
        const v = Number(q.max_distance_km);
        if (isNaN(v)) fail("'max_distance_km' must be a number");
        maxD = v > 0 ? v : null;
      }
      const limit = q.limit ? Number(q.limit) : 50;
      const { matches, unmatched } = computeMatches(db.donations, db.requests, maxD, q.item_type);
      return clone({ matches: matches.slice(0, limit), count: matches.length, unmatched_requests: unmatched, max_distance_km: maxD });
    }
    if (path === "/distributions" && method === "POST") {
      const errors = [];
      if (!str(body.donation_id)) errors.push("'donation_id' is required");
      if (!str(body.request_id)) errors.push("'request_id' is required");
      const quantity = posInt(body, "quantity", errors);
      if (errors.length) fail("Validation failed", errors);
      const d = db.donations.find((x) => x.id === body.donation_id);
      const r = db.requests.find((x) => x.id === body.request_id);
      if (!d) fail(`Donation ${body.donation_id} not found`);
      if (!r) fail(`Request ${body.request_id} not found`);
      if (d.remaining_quantity < quantity || r.remaining_quantity < quantity)
        fail("Not enough remaining quantity on the donation or the request");
      d.remaining_quantity -= quantity; r.remaining_quantity -= quantity;
      refreshStatus(db, d.id, r.id);
      const ts = now();
      const item = strip({
        id: newId("dist"), donation_id: d.id, request_id: r.id, quantity, item_type: r.item_type,
        from_area: d.pickup_area, to_location: r.location, donor_name: d.donor_name, requester_name: r.requester_name,
        volunteer_name: str(body.volunteer_name, 100), status: "assigned", history: [{ status: "assigned", at: ts }],
        created_at: ts, updated_at: ts,
      });
      db.distributions.push(item); save(db); return clone(item);
    }
    if (path === "/distributions") {
      const items = byStatus(db.distributions).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return clone({ items, count: items.length });
    }
    if (path.startsWith("/distributions/") && method === "PATCH") {
      const id = decodeURIComponent(path.split("/").pop());
      const item = db.distributions.find((x) => x.id === id);
      if (!item) fail(`Distribution ${id} not found`);
      const ns = String(body.status || "").toLowerCase();
      if (!TRANSITIONS[item.status].includes(ns))
        fail(`Cannot change status from '${item.status}' to '${ns}'`, [`Allowed: ${JSON.stringify(TRANSITIONS[item.status])}`]);
      if (ns === "cancelled") {
        const d = db.donations.find((x) => x.id === item.donation_id), r = db.requests.find((x) => x.id === item.request_id);
        if (d) d.remaining_quantity += item.quantity;
        if (r) r.remaining_quantity += item.quantity;
        refreshStatus(db, item.donation_id, item.request_id);
      }
      const ts = now(), entry = { status: ns, at: ts };
      if (str(body.note)) entry.note = str(body.note);
      item.status = ns; item.updated_at = ts; item.history.push(entry);
      if (str(body.volunteer_name)) item.volunteer_name = str(body.volunteer_name, 100);
      if (ns === "delivered") item.delivered_at = ts;
      save(db); return clone(item);
    }
    fail(`Mock: no route for ${method} ${path}`);
  }

  return { handle, reset: () => { localStorage.removeItem(KEY); seed(); } };
})();
