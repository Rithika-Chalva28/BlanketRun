// Blanket Run API client (same functions as backend/frontend-connector/api.js).
// Reads its settings from js/config.js. When USE_MOCK is true every call goes to MockAPI
// (js/mock.js), which returns data in exactly the same shape as the real backend.
const API_BASE_URL = (window.BR_CONFIG.API_BASE_URL || "").replace(/\/+$/, "");

async function apiCall(path, { method = "GET", body, query } = {}) {
  if (window.BR_CONFIG.USE_MOCK) return MockAPI.handle(method, path, body, query);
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
  listDonations: (status) => apiCall("/donations", { query: { status } }),

  // Structured {location*, quantity*, ...} or just {free_text}
  createRequest: (request) => apiCall("/requests", { method: "POST", body: request }),
  listRequests: (status) => apiCall("/requests", { query: { status } }),
  parseText: (free_text) => apiCall("/parse", { method: "POST", body: { free_text } }),
  refreshPriority: () => apiCall("/requests/refresh-priority", { method: "POST" }),

  getMatches: (opts = {}) => apiCall("/matches", { query: opts }),

  createDistribution: (d) => apiCall("/distributions", { method: "POST", body: d }),
  listDistributions: (status) => apiCall("/distributions", { query: { status } }),
  updateDistribution: (id, status, extra = {}) =>
    apiCall(`/distributions/${encodeURIComponent(id)}`, { method: "PATCH", body: { status, ...extra } }),
};
