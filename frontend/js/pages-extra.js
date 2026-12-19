// Extra pages: Live map, Impact dashboard, Browse + Track.
// Loaded before app.js; uses its helpers (esc, t, item, badge, ...) at run time.

// ================= MAP =================
let _map = null;
window.teardownMap = () => { if (_map) { _map.remove(); _map = null; } };

// Cold regions: lowest forecast temperature over the next 3 days for North Indian places (Open-Meteo, no key).
const COLD_PLACES = [
  ["Leh", 34.15, 77.58], ["Kargil", 34.56, 76.13], ["Srinagar", 34.08, 74.80], ["Jammu", 32.73, 74.86],
  ["Manali", 32.24, 77.19], ["Dharamshala", 32.22, 76.32], ["Shimla", 31.10, 77.17], ["Amritsar", 31.63, 74.87],
  ["Chandigarh", 30.73, 76.78], ["Dehradun", 30.32, 78.03], ["Nainital", 29.38, 79.46], ["Delhi", 28.61, 77.21],
  ["Bikaner", 28.02, 73.31], ["Jaipur", 26.91, 75.79], ["Agra", 27.18, 78.01], ["Lucknow", 26.85, 80.95],
  ["Gwalior", 26.22, 78.18], ["Kanpur", 26.45, 80.33], ["Varanasi", 25.32, 82.97], ["Patna", 25.59, 85.14],
  ["Bhopal", 23.26, 77.41],
];
const COLD_BANDS = [[0, "#b388ff", "\u2264 0\u00b0C"], [5, "#4d7cff", "0 to 5\u00b0C"], [10, "#38b6ff", "5 to 10\u00b0C"], [15, "#9fe3ff", "10 to 15\u00b0C"], [Infinity, "#cfd8e3", "> 15\u00b0C"]];
const coldColor = (c) => COLD_BANDS.find(([max]) => c <= max)[1];
let _coldCache = null;

async function coldForecast() {
  if (_coldCache && Date.now() - _coldCache.at < 30 * 60 * 1000) return _coldCache.data;
  const q = new URLSearchParams({
    latitude: COLD_PLACES.map((p) => p[1]).join(","), longitude: COLD_PLACES.map((p) => p[2]).join(","),
    daily: "temperature_2m_min", forecast_days: "3", timezone: "auto",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const data = (await res.json()).map((x, i) => {
    const temps = (x.daily?.temperature_2m_min || []).filter((v) => v != null);
    const [name, lat, lon] = COLD_PLACES[i];
    return temps.length ? { name, lat, lon, min: Math.min(...temps) } : null;
  }).filter(Boolean);
  _coldCache = { at: Date.now(), data };
  return data;
}

function mapLegend() {
  const ctl = L.control({ position: "bottomright" });
  ctl.onAdd = () => {
    const div = L.DomUtil.create("div", "map-legend");
    div.innerHTML = legendHTML();
    return div;
  };
  return ctl;
}
function legendHTML() {
  return `<strong>${t("legend")}</strong>
      ${["critical", "high", "medium", "low"].map((p) => `<div><span class="lg-dot" style="background:${PRIORITY_COLORS[p]}"></span>${t("legend_request")} · ${esc(tv("prio", p))}</div>`).join("")}
      <div><span class="lg-dot covered"></span>${t("legend_covered")}</div>
      <div><span class="lg-dot donation"></span>${t("legend_donation")}</div>
      <div><span class="lg-line"></span>${t("legend_match")}</div>
      <strong>${t("legend_cold")}</strong>
      ${COLD_BANDS.map(([, color, label]) => `<div><span class="lg-dot" style="background:${color}"></span>${esc(label)}</div>`).join("")}`;
}

async function pageMap() {
  app.innerHTML = `
    <div class="row"><h1>${t("map_title")}</h1><div id="live-slot"></div></div>
    <p class="sub">${t("map_sub")}</p>
    <div class="stats compact" id="map-stats"></div>
    <div id="map" class="mapbox" role="region" aria-label="${t("map_title")}"></div>
    <div class="map-legend inline">${legendHTML()}</div>
    <p class="hint">${t("map_hint")}</p>`;
  if (typeof L === "undefined") {
    document.getElementById("map").innerHTML = `<div class="empty">${t("map_failed")}</div>`;
    return;
  }
  _map = L.map("map", { worldCopyJump: true, zoomControl: true }).setView([28.6, 77.2], 5);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(_map);
  _map.createPane("cold").style.zIndex = 350; // under the pins and match lines
  const coldLayer = L.layerGroup().addTo(_map);
  const reqLayer = L.layerGroup().addTo(_map);
  const donLayer = L.layerGroup().addTo(_map);
  const lineLayer = L.layerGroup().addTo(_map);
  L.control.layers(null, {
    [t("layer_cold")]: coldLayer, [t("layer_requests")]: reqLayer, [t("layer_donations")]: donLayer, [t("layer_matches")]: lineLayer,
  }, { collapsed: window.innerWidth < 640 }).addTo(_map);
  mapLegend().addTo(_map);
  let fitted = false;
  const has = (o) => o && o.lat != null && o.lon != null;
  let requests = [], donations = [];
  const near = (p, list) => list.filter((o) => has(o) && L.latLng(p.lat, p.lon).distanceTo([o.lat, o.lon]) <= 100000);

  // Drawn separately so a weather outage never hides the donors and requesters.
  const loadCold = async () => {
    try {
      const places = await coldForecast();
      if (!_map) return;
      coldLayer.clearLayers();
      for (const p of places) {
        const color = coldColor(p.min);
        const label = `${p.name}: ${Math.round(p.min)}\u00b0C`;
        L.circle([p.lat, p.lon], { pane: "cold", radius: 70000, color, weight: 1, fillColor: color, fillOpacity: 0.35 })
          .bindTooltip(esc(label), { sticky: true })
          .bindPopup(() => {
            const open = near(p, requests).filter((r) => r.status !== "fulfilled");
            const stock = near(p, donations).filter((d) => d.remaining_quantity > 0);
            return `<strong>${esc(label)}</strong><br>${esc(t("cold_note"))}<br>
              ${esc(t("cold_nearby", { req: open.length, don: stock.length }))}`;
          })
          .addTo(coldLayer);
      }
    } catch (e) {
      toast(`${t("cold_failed")}: ${e.message}`, "error");
    }
  };

  const load = async () => {
    if (!_map) return;
    try {
      const [don, req, mat] = await Promise.all([BlanketRunAPI.listDonations(), BlanketRunAPI.listRequests(), BlanketRunAPI.getMatches()]);
      if (!_map) return;
      requests = req.items; donations = don.items;
      reqLayer.clearLayers(); donLayer.clearLayers(); lineLayer.clearLayers();
      const donById = Object.fromEntries(don.items.map((x) => [x.id, x]));
      const reqById = Object.fromEntries(req.items.map((x) => [x.id, x]));
      const pts = [];

      for (const m of mat.matches) {
        const d = donById[m.donation_id], r = reqById[m.request_id];
        if (!has(d) || !has(r)) continue;
        L.polyline([[d.lat, d.lon], [r.lat, r.lon]], { color: "#9fdcff", weight: 2.5, dashArray: "6 6", opacity: 0.9 })
          .bindTooltip(`${m.quantity} ${item(m.item_type)} · ${m.distance_km ?? "?"} km`, { sticky: true })
          .addTo(lineLayer);
      }
      for (const d of don.items.filter(has)) {
        pts.push([d.lat, d.lon]);
        L.circleMarker([d.lat, d.lon], {
          radius: 8, color: "#338ced", weight: 3, fillColor: "#ffffff", fillOpacity: d.remaining_quantity > 0 ? 1 : 0.35,
        }).bindPopup(`<strong>🎁 ${esc(d.donor_name)}</strong><br>${esc(t("left_of", { rem: d.remaining_quantity, qty: d.quantity, item: item(d.item_type) }))}
          <br>${esc(d.pickup_area)}${d.city ? ", " + esc(d.city) : ""}<br>${statusBadge(d.status)}`).addTo(donLayer);
      }
      // draw requests last so they sit on top; most urgent drawn last of all
      for (const r of req.items.filter(has).sort((a, b) => a.priority_score - b.priority_score)) {
        pts.push([r.lat, r.lon]);
        const covered = r.status === "fulfilled";
        L.circleMarker([r.lat, r.lon], {
          radius: covered ? 6 : 7 + Math.round((r.priority_score || 0) / 14), color: "#0a1a33", weight: 2,
          fillColor: covered ? "#8aa0b8" : PRIORITY_COLORS[r.priority_label] || "#ffd98a", fillOpacity: 0.95,
        }).bindPopup(`<strong>${esc(r.requester_name)}</strong> ${badge(r.priority_label)}<br>
          ${esc(t("still_needed_of", { rem: r.remaining_quantity, qty: r.quantity, item: item(r.item_type) }))}<br>
          ${esc(r.location)}${r.city ? ", " + esc(r.city) : ""}<br>${t("priority")} <strong>${esc(r.priority_score)}</strong> · ${temp(r.min_temp_c)}<br>${statusBadge(r.status)}`)
          .addTo(reqLayer);
      }
      const open = req.items.filter((r) => r.status !== "fulfilled");
      const cold = req.items.filter((r) => r.min_temp_c != null).sort((a, b) => a.min_temp_c - b.min_temp_c)[0];
      document.getElementById("map-stats").innerHTML = [
        [open.length, t("stat_open")], [don.items.filter((d) => d.remaining_quantity > 0).length, t("map_stat_donors")],
        [mat.count, t("map_stat_matches")], [cold ? `${cold.min_temp_c}°C` : "-", cold ? t("coldest_at", { place: cold.city || cold.location }) : t("coldest")],
      ].map(([n, l]) => `<div class="stat"><div class="n">${esc(n)}</div><div class="l">${esc(l)}</div></div>`).join("");
      if (!fitted && pts.length) { _map.fitBounds(pts, { padding: [40, 40], maxZoom: 11 }); fitted = true; }
    } catch (e) {
      toast(`${t("load_failed")}: ${e.message}`, "error");
    }
  };
  setupLive(document.getElementById("live-slot"), () => { loadCold(); return load(); });
  loadCold();
  load();
}

// ================= IMPACT =================
// Charts are plain HTML bars: every value is printed next to its bar, and the city chart has a table view.
const SERIES = { available: "#338ced", needed: "#e76624" }; // validated pair (dark surface, CVD-safe)

function hbar({ label, value, max, color, tip, swatchLabel }) {
  const pct = max > 0 && value > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return `<div class="hb-row">
    <div class="hb-label">${swatchLabel || esc(label)}</div>
    <div class="hb-track"><div class="hb-bar" tabindex="0" data-tip="${esc(tip)}" style="width:${pct}%;background:${color}"></div></div>
    <div class="hb-val">${esc(value)}</div>
  </div>`;
}

function attachTips(root) {
  let tipEl = document.getElementById("chart-tip");
  if (!tipEl) { tipEl = document.createElement("div"); tipEl.id = "chart-tip"; tipEl.className = "chart-tip"; tipEl.hidden = true; document.body.appendChild(tipEl); }
  const show = (el, x, y) => { tipEl.textContent = el.dataset.tip; tipEl.hidden = false; tipEl.style.left = `${x + 14}px`; tipEl.style.top = `${y + 14}px`; };
  root.querySelectorAll("[data-tip]").forEach((el) => {
    el.addEventListener("pointermove", (e) => show(el, e.clientX, e.clientY));
    el.addEventListener("pointerleave", () => (tipEl.hidden = true));
    el.addEventListener("focus", () => { const r = el.getBoundingClientRect(); show(el, r.right, r.top); });
    el.addEventListener("blur", () => (tipEl.hidden = true));
  });
}

async function pageImpact() {
  app.innerHTML = `
    <div class="row"><h1>${t("impact_title")}</h1><div id="live-slot"></div></div>
    <p class="sub">${t("impact_sub")}</p>
    <div class="stats" id="kpis"><div class="spinner">${t("loading")}</div></div>
    <h2>${t("pipeline")}</h2>
    <div class="stats compact" id="pipeline"></div>
    <div class="charts">
      <section class="card chart"><h3>${t("chart_priority")}</h3><div id="c-prio"></div></section>
      <section class="card chart"><h3>${t("chart_cold")}</h3><p class="hint">${t("chart_cold_sub")}</p><div id="c-cold"></div></section>
      <section class="card chart wide"><h3>${t("chart_city")}</h3>
        <div class="legend"><span><i style="background:${SERIES.available}"></i>${t("series_available")}</span><span><i style="background:${SERIES.needed}"></i>${t("series_needed")}</span></div>
        <div id="c-city"></div>
        <details class="table-view"><summary>${t("view_table")}</summary><div id="t-city"></div></details>
      </section>
    </div>`;
  const load = async () => {
    try {
      const [don, req, dist] = await Promise.all([BlanketRunAPI.listDonations(), BlanketRunAPI.listRequests(), BlanketRunAPI.listDistributions()]);
      if (!document.getElementById("kpis")) return;
      const reqById = Object.fromEntries(req.items.map((x) => [x.id, x]));
      const delivered = dist.items.filter((d) => d.status === "delivered");
      const people = Math.round(sum(delivered, (d) => {
        const r = reqById[d.request_id];
        return r && r.people_count ? (r.people_count * d.quantity) / r.quantity : d.quantity;
      }));
      const vols = new Set(dist.items.filter((d) => d.status !== "cancelled" && d.volunteer_name).map((d) => d.volunteer_name.trim().toLowerCase()));
      document.getElementById("kpis").innerHTML = [
        [sum(delivered, (d) => d.quantity), t("kpi_delivered")], [people, t("kpi_people")],
        [req.items.filter((r) => r.status === "fulfilled").length + " / " + req.count, t("kpi_covered")],
        [vols.size, t("kpi_volunteers")], [sum(don.items, (d) => d.quantity), t("kpi_donated")],
      ].map(([n, l]) => `<div class="stat"><div class="n">${esc(n)}</div><div class="l">${esc(l)}</div></div>`).join("");

      const st = (s) => dist.items.filter((d) => d.status === s).length;
      document.getElementById("pipeline").innerHTML = ["assigned", "dispatched", "delivered", "cancelled"]
        .map((s) => `<div class="stat"><div class="n">${st(s)}</div><div class="l">${esc(tv("status", s))}</div></div>`).join("");

      // 1) open requests by priority label
      const open = req.items.filter((r) => r.status !== "fulfilled");
      const prios = ["critical", "high", "medium", "low"].map((p) => [p, open.filter((r) => r.priority_label === p).length]);
      const pmax = Math.max(1, ...prios.map((x) => x[1]));
      document.getElementById("c-prio").innerHTML = prios.map(([p, n]) => hbar({
        swatchLabel: badge(p), value: n, max: pmax, color: PRIORITY_COLORS[p], tip: `${tv("prio", p)}: ${n} ${t("open_requests_lc")}`,
      })).join("") || `<div class="empty">${t("no_open")}</div>`;

      // 2) coldest places (one hue, longer bar = colder)
      const byPlace = {};
      for (const r of req.items) {
        if (r.min_temp_c == null) continue;
        const key = r.city || r.location;
        if (byPlace[key] == null || r.min_temp_c < byPlace[key]) byPlace[key] = r.min_temp_c;
      }
      const coldest = Object.entries(byPlace).sort((a, b) => a[1] - b[1]).slice(0, 6);
      document.getElementById("c-cold").innerHTML = coldest.map(([place, tc]) => {
        const v = Math.max(0, 15 - tc);           // degrees below 15 C, same scale the priority score uses
        return `<div class="hb-row"><div class="hb-label">${esc(place)}</div>
          <div class="hb-track"><div class="hb-bar" tabindex="0" data-tip="${esc(`${place}: ${tc}°C`)}" style="width:${Math.max(3, Math.min(100, (v / 20) * 100))}%;background:#338ced"></div></div>
          <div class="hb-val">${esc(tc)}°C</div></div>`;
      }).join("") || `<div class="empty">${t("no_forecast")}</div>`;

      // 3) items available vs still needed, by city
      const cities = {};
      const cityOf = (o) => (o.city || t("unknown_city")).trim();
      for (const d of don.items) (cities[cityOf(d)] ||= { a: 0, n: 0 }).a += Number(d.remaining_quantity) || 0;
      for (const r of open) (cities[cityOf(r)] ||= { a: 0, n: 0 }).n += Number(r.remaining_quantity) || 0;
      const rows = Object.entries(cities).sort((a, b) => b[1].n - a[1].n || b[1].a - a[1].a);
      const cmax = Math.max(1, ...rows.flatMap(([, v]) => [v.a, v.n]));
      document.getElementById("c-city").innerHTML = rows.map(([c, v]) => `
        <div class="hb-group"><div class="hb-glabel">${esc(c)}</div>
          ${hbar({ label: t("series_available"), value: v.a, max: cmax, color: SERIES.available, tip: `${c} · ${t("series_available")}: ${v.a}` })}
          ${hbar({ label: t("series_needed"), value: v.n, max: cmax, color: SERIES.needed, tip: `${c} · ${t("series_needed")}: ${v.n}` })}
        </div>`).join("") || `<div class="empty">${t("no_data")}</div>`;
      document.getElementById("t-city").innerHTML = `<table><thead><tr><th>${t("city")}</th><th>${t("series_available")}</th><th>${t("series_needed")}</th></tr></thead>
        <tbody>${rows.map(([c, v]) => `<tr><td>${esc(c)}</td><td>${v.a}</td><td>${v.n}</td></tr>`).join("")}</tbody></table>`;
      attachTips(app);
    } catch (e) {
      const k = document.getElementById("kpis");
      if (k) k.innerHTML = `<div class="empty">${t("load_failed")}: ${esc(e.message)}</div>`;
    }
  };
  setupLive(document.getElementById("live-slot"), load);
  load();
}

// ================= BROWSE + TRACK =================
async function pageBrowse(params) {
  let kind = params?.get("tab") === "requests" ? "requests" : "donations";
  app.innerHTML = `
    <h1>${t("browse_title")}</h1>
    <p class="sub">${t("browse_sub")}</p>
    <form class="card track" id="track">
      <label>${t("track_label")}<input id="ref" placeholder="${t("ph_ref")}" autocomplete="off" /></label>
      <button class="btn" type="submit">🔎 ${t("track_btn")}</button>
    </form>
    <div id="track-result"></div>
    <h2>${t("all_records")}</h2>
    <div class="toolbar">
      <div class="tabs" id="kind">
        <button data-k="donations" class="${kind === "donations" ? "active" : ""}">${t("tab_donations")}</button>
        <button data-k="requests" class="${kind === "requests" ? "active" : ""}">${t("tab_requests")}</button>
      </div>
      <label>${t("status")}<select id="status"></select></label>
      <label>${t("search")}<input id="q" placeholder="${t("ph_search")}" /></label>
    </div>
    <p class="hint" id="count"></p>
    <div class="list" id="list"></div>`;

  const STATUSES = { donations: ["available", "partially_allocated", "exhausted"], requests: ["open", "partially_fulfilled", "fulfilled"] };
  let cache = [];
  const fillStatus = () => {
    document.getElementById("status").innerHTML = `<option value="">${t("all")}</option>` +
      STATUSES[kind].map((s) => `<option value="${s}">${esc(tv("status", s))}</option>`).join("");
  };
  const draw = () => {
    const q = document.getElementById("q").value.trim().toLowerCase();
    const items = cache.filter((x) => !q || [x.donor_name, x.requester_name, x.pickup_area, x.location, x.city, x.id, x.item_type]
      .some((v) => v && String(v).toLowerCase().includes(q)));
    document.getElementById("count").textContent = t("showing_n", { n: items.length });
    document.getElementById("list").innerHTML = items.map(kind === "donations" ? donationCard : requestCard).join("")
      || `<div class="empty">${t("no_records")}</div>`;
  };
  const load = async () => {
    const list = document.getElementById("list");
    list.innerHTML = `<div class="spinner">${t("loading")}</div>`;
    try {
      const status = document.getElementById("status").value;
      const res = kind === "donations" ? await BlanketRunAPI.listDonations(status) : await BlanketRunAPI.listRequests(status);
      cache = res.items;
      draw();
    } catch (e) { list.innerHTML = `<div class="empty">${t("load_failed")}: ${esc(e.message)}</div>`; }
  };
  document.querySelectorAll("#kind button").forEach((b) => (b.onclick = () => {
    kind = b.dataset.k;
    document.querySelectorAll("#kind button").forEach((x) => x.classList.toggle("active", x === b));
    fillStatus(); load();
  }));
  document.getElementById("status").onchange = load;
  document.getElementById("q").oninput = draw;

  const track = async (ref) => {
    const out = document.getElementById("track-result");
    ref = ref.trim();
    if (!ref) return;
    out.innerHTML = `<div class="spinner">${t("loading")}</div>`;
    try {
      const [don, req, dist] = await Promise.all([BlanketRunAPI.listDonations(), BlanketRunAPI.listRequests(), BlanketRunAPI.listDistributions()]);
      const d = don.items.find((x) => x.id === ref), r = req.items.find((x) => x.id === ref), x = dist.items.find((y) => y.id === ref);
      const related = dist.items.filter((y) => y.donation_id === ref || y.request_id === ref || y.id === ref);
      if (!d && !r && !x) { out.innerHTML = `<div class="empty">${esc(t("not_found", { ref }))}</div>`; return; }
      const deliveries = related.map((y) => `<div class="card">
          ${statusBadge(y.status)} <strong>${esc(y.quantity)} ${esc(item(y.item_type))}</strong> · ${esc(y.donor_name)} <span class="arrow">→</span> ${esc(y.requester_name)}
          ${y.volunteer_name ? ` · ${t("volunteer")} ${esc(y.volunteer_name)}` : ""}
          <ol class="timeline">${(y.history || []).map((h) => `<li><strong>${esc(tv("status", h.status))}</strong> <span class="hint">${esc(when(h.at))}</span></li>`).join("")}</ol>
        </div>`).join("");
      out.innerHTML = `<h2>${t("track_result")}</h2>
        ${d ? donationCard(d) : ""}${r ? requestCard(r) : ""}
        <h3>${t("related_deliveries")}</h3>
        <div class="list">${deliveries || `<div class="empty">${t("no_deliveries_yet")}</div>`}</div>`;
    } catch (e) { out.innerHTML = `<div class="empty">${t("load_failed")}: ${esc(e.message)}</div>`; }
  };
  document.getElementById("track").onsubmit = (e) => { e.preventDefault(); track(document.getElementById("ref").value); };

  fillStatus();
  load();
  const id = params?.get("id");
  if (id) { document.getElementById("ref").value = id; track(id); }
}
