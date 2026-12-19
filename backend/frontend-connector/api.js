// Blanket Run API client for the frontend team. Drop this file into frontend/ and
// load it with <script src="api.js"></script> before your own script.
// Only API_BASE_URL needs changing: paste the ApiUrl output from `sam deploy`.
const API_BASE_URL = "https://REPLACE_ME.execute-api.ap-south-1.amazonaws.com/prod";

async function apiCall(path, { method = "GET", body, query } = {}) {
  const url = new URL(API_BASE_URL + path);
  if (query) Object.entries(query).forEach(([k, v]) => v != null && v !== "" && url.searchParams.set(k, v));
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.details ? `${data.error}: ${data.details.join(", ")}` : data.error || res.statusText;
    throw new Error(msg);
  }
  return data;
}

const BlanketRunAPI = {
  health: () => apiCall("/health"),

  // {donor_name*, quantity*, pickup_area*, item_type, contact, city, lat, lon, notes}
  createDonation: (donation) => apiCall("/donations", { method: "POST", body: donation }),
  listDonations: (status) => apiCall("/donations", { query: { status } }),          // -> {items, count}

  // Either structured {location*, quantity*, urgency, item_type, people_count, requester_name,
  // requester_type, contact, city, lat, lon} or just {free_text} (AI fills the rest).
  createRequest: (request) => apiCall("/requests", { method: "POST", body: request }),
  listRequests: (status) => apiCall("/requests", { query: { status } }),            // sorted by priority
  parseText: (free_text) => apiCall("/parse", { method: "POST", body: { free_text } }), // preview only
  refreshPriority: () => apiCall("/requests/refresh-priority", { method: "POST" }),

  // -> {matches: [...], count, unmatched_requests: [...]}
  getMatches: (opts = {}) => apiCall("/matches", { query: opts }),                  // {max_distance_km, item_type, limit}

  // Confirm a suggested match: {donation_id, request_id, quantity, volunteer_name}
  createDistribution: (d) => apiCall("/distributions", { method: "POST", body: d }),
  listDistributions: (status) => apiCall("/distributions", { query: { status } }),
  // status: "dispatched" | "delivered" | "cancelled"
  updateDistribution: (id, status, extra = {}) =>
    apiCall(`/distributions/${encodeURIComponent(id)}`, { method: "PATCH", body: { status, ...extra } }),
};

// Example:
// const { matches } = await BlanketRunAPI.getMatches();
// const m = matches[0];
// const dist = await BlanketRunAPI.createDistribution({ donation_id: m.donation_id, request_id: m.request_id, quantity: m.quantity, volunteer_name: "Kiran" });
// await BlanketRunAPI.updateDistribution(dist.id, "dispatched");
// await BlanketRunAPI.updateDistribution(dist.id, "delivered");
