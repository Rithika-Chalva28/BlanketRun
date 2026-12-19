// Blanket Run frontend: hash-routed single page app, plain JavaScript (no build step).
// Text goes through t() from js/i18n.js so the whole UI switches between English and Hindi.
const app = document.getElementById("app");
const ITEM_TYPES = ["blanket", "coat", "sweater", "jacket", "gloves", "socks", "cap", "other"];
const PRIORITY_COLORS = { critical: "#ff6b7a", high: "#ffa552", medium: "#ffd98a", low: "#8ff0c0" };
const LIVE_MS = 30000;

// ---------- helpers ----------
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const tv = (group, v) => t(`${group}.${v}`, {}, cap(v));           // translated enum value
const item = (v) => tv("item", v);
const badge = (label) => `<span class="badge ${esc(label)}">${esc(tv("prio", label))}</span>`;
const statusBadge = (s) => `<span class="badge status">${esc(tv("status", s))}</span>`;
const temp = (x) => (x == null ? `<span class="meta">${t("forecast_na")}</span>` : `<span class="temp">${esc(x)}°C ${t("min")}</span>`);
const when = (iso) => (iso ? new Date(iso).toLocaleString(currentLang() === "hi" ? "hi-IN" : "en-IN") : "");
const itemOptions = (sel = "blanket") => ITEM_TYPES.map((x) => `<option value="${x}" ${x === sel ? "selected" : ""}>${esc(item(x))}</option>`).join("");
const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0);

let toastTimer;
function toast(msg, kind = "ok") {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4000);
}

function formData(form) {
  const out = {};
  new FormData(form).forEach((v, k) => { if (String(v).trim() !== "") out[k] = String(v).trim(); });
  ["quantity", "people_count", "lat", "lon"].forEach((k) => out[k] && (out[k] = Number(out[k])));
  return out;
}

async function withBusy(btn, fn) {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = t("working");
  try { return await fn(); }
  catch (e) { toast(e.message || t("err_generic"), "error"); }
  finally { btn.disabled = false; btn.textContent = old; }
}

function useMyLocation(form, btn) {
  if (!navigator.geolocation) return toast(t("geo_unsupported"), "error");
  btn.disabled = true;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      form.lat.value = pos.coords.latitude.toFixed(4);
      form.lon.value = pos.coords.longitude.toFixed(4);
      btn.disabled = false;
      toast(t("geo_added"));
    },
    () => { btn.disabled = false; toast(t("geo_failed"), "error"); },
    { timeout: 8000 }
  );
}

function priorityBar(b) {
  if (!b) return "";
  return `<div class="bar" title="${esc(t("bar_title", b))}">
    <span style="width:${b.urgency}%"></span><span style="width:${b.cold}%"></span><span style="width:${b.scale}%"></span></div>
    <div class="hint">${esc(t("bar_title", b))}</div>`;
}

// ---------- auto-refresh ("live") ----------
let liveTimer = null;
let liveOn = localStorage.getItem("br_live") !== "off";
function stopLive() { clearInterval(liveTimer); liveTimer = null; }
// Adds a "Live" switch into `slot` and re-runs `reload` every 30 s while it is on.
// A refresh is skipped while the tab is hidden, a button is busy, or the user is typing in a field.
function setupLive(slot, reload) {
  stopLive();
  slot.innerHTML = `<label class="live"><input type="checkbox" ${liveOn ? "checked" : ""}/> <span class="dot"></span>
    ${t("live_label")} <span class="hint" id="live-time"></span></label>`;
  const box = slot.querySelector("input");
  const stamp = () => { const el = document.getElementById("live-time"); if (el) el.textContent = t("updated_at", { time: new Date().toLocaleTimeString() }); };
  const tick = async () => {
    if (document.hidden || document.querySelector(".btn:disabled")) return;
    const a = document.activeElement;
    if (a && app.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== "checkbox") return;
    await reload(true);
    stamp();
  };
  const arm = () => { stopLive(); if (liveOn) liveTimer = setInterval(tick, LIVE_MS); slot.querySelector(".live").classList.toggle("on", liveOn); };
  box.onchange = () => { liveOn = box.checked; localStorage.setItem("br_live", liveOn ? "on" : "off"); arm(); };
  stamp();
  arm();
}

// ---------- pages ----------
async function pageOverview() {
  app.innerHTML = `
    <section class="hero">
      <svg class="hero-art" viewBox="0 0 800 260" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0,260 L120,120 L190,190 L300,70 L410,180 L500,110 L610,200 L700,130 L800,190 L800,260 Z" fill="#2c5590" opacity=".75"/>
        <path d="M300,70 L272,103 L288,98 L300,110 L314,97 L330,104 Z M120,120 L98,146 L112,142 L122,152 L134,141 L144,148 Z M500,110 L478,136 L493,131 L503,141 L514,131 L524,136 Z M700,130 L680,153 L693,150 L702,158 L712,150 L722,154 Z" fill="#ffffff"/>
        <path d="M0,260 L0,215 C120,195 260,232 400,212 C540,192 660,228 800,208 L800,260 Z" fill="#eaf4ff"/>
        <g fill="#163a66">
          <path d="M80,222 l14,-40 l14,40 z M86,204 l8,-24 l8,24 z"/><path d="M118,226 l10,-30 l10,30 z"/>
          <path d="M600,214 l16,-46 l16,46 z M606,194 l10,-28 l10,28 z"/><path d="M640,218 l11,-32 l11,32 z"/>
        </g>
        <g fill="#ffffff"><path d="M88,186 l6,-6 l6,6 z"/><path d="M609,176 l7,-8 l7,8 z"/></g>
      </svg>
      <h1>${t("hero_title")}</h1>
      <p class="sub">${t("hero_sub")}</p>
      <div class="actions">
        <a class="btn" href="#/donate">${t("cta_donate")}</a>
        <a class="btn warn" href="#/request">${t("cta_request")}</a>
        <a class="btn secondary" href="#/matches">${t("cta_volunteer")}</a>
        <a class="btn secondary" href="#/map">🗺 ${t("nav_map")}</a>
      </div>
    </section>
    <div class="stats" id="stats"><div class="spinner">${t("loading")}</div></div>
    <h2>${t("top_urgent")}</h2>
    <div class="list" id="top"></div>`;
  try {
    const [don, req, dist] = await Promise.all([BlanketRunAPI.listDonations(), BlanketRunAPI.listRequests(), BlanketRunAPI.listDistributions()]);
    const open = req.items.filter((r) => r.status !== "fulfilled");
    const delivered = sum(dist.items.filter((d) => d.status === "delivered"), (d) => d.quantity);
    document.getElementById("stats").innerHTML = [
      [don.count, t("stat_donations")], [sum(don.items, (d) => d.remaining_quantity), t("stat_available")],
      [open.length, t("stat_open")], [delivered, t("stat_delivered")],
    ].map(([n, l]) => `<div class="stat"><div class="n">${n}</div><div class="l">${l}</div></div>`).join("");
    document.getElementById("top").innerHTML = open.slice(0, 5).map(requestCard).join("") || `<div class="empty">${t("no_open")}</div>`;
  } catch (e) {
    document.getElementById("stats").innerHTML = `<div class="empty">${t("api_unreachable")}: ${esc(e.message)}</div>`;
  }
}

function requestCard(r) {
  return `<div class="card row">
    <div class="score">${esc(r.priority_score)}</div>
    <div class="grow">
      <div><strong>${esc(r.requester_name)}</strong> ${badge(r.priority_label)} ${statusBadge(r.status)}</div>
      <div class="meta">${esc(t("still_needed_of", { rem: r.remaining_quantity, qty: r.quantity, item: item(r.item_type) }))} · ${esc(r.location)}${r.city ? ", " + esc(r.city) : ""} · ${t("urgency")} ${esc(tv("urg", r.urgency))} · ${temp(r.min_temp_c)}</div>
      ${priorityBar(r.priority_breakdown)}
      <div class="hint">${t("ref")} <code>${esc(r.id)}</code></div>
    </div>
  </div>`;
}

function donationCard(d) {
  return `<div class="card row">
    <div class="grow">
      <div><strong>${esc(d.donor_name)}</strong> ${statusBadge(d.status)}</div>
      <div class="meta">${esc(t("left_of", { rem: d.remaining_quantity, qty: d.quantity, item: item(d.item_type) }))} · ${esc(d.pickup_area)}${d.city ? ", " + esc(d.city) : ""}${d.notes ? " · " + esc(d.notes) : ""}</div>
      <div class="hint">${t("ref")} <code>${esc(d.id)}</code> · ${esc(when(d.created_at))}</div>
    </div>
  </div>`;
}

function pageDonate() {
  app.innerHTML = `
    <h1>${t("donate_title")}</h1>
    <p class="sub">${t("donate_sub")}</p>
    <form class="card" id="f">
      <div class="grid2">
        <label><span>${t("f_donor")} <span class="req">*</span></span><input name="donor_name" required maxlength="100" /></label>
        <label>${t("f_contact")}<input name="contact" maxlength="100" /></label>
        <label>${t("f_item")}<select name="item_type">${itemOptions()}</select></label>
        <label><span>${t("f_qty")} <span class="req">*</span></span><input name="quantity" type="number" min="1" required /></label>
        <label><span>${t("f_pickup")} <span class="req">*</span></span><input name="pickup_area" required placeholder="${t("ph_pickup")}" /></label>
        <label>${t("f_city")}<input name="city" placeholder="${t("ph_city")}" /></label>
      </div>
      <label>${t("f_notes")}<textarea name="notes" maxlength="500" placeholder="${t("ph_notes")}"></textarea></label>
      <input type="hidden" name="lat" /><input type="hidden" name="lon" />
      <div class="row">
        <button type="button" class="btn secondary" id="geo">📍 ${t("use_location")}</button>
        <button class="btn" type="submit">${t("post_donation")}</button>
      </div>
      <p class="hint">${t("city_hint")}</p>
    </form>
    <div id="result"></div>`;
  const f = document.getElementById("f");
  document.getElementById("geo").onclick = (e) => useMyLocation(f, e.currentTarget);
  f.onsubmit = (e) => {
    e.preventDefault();
    withBusy(f.querySelector("[type=submit]"), async () => {
      const d = await BlanketRunAPI.createDonation(formData(f));
      f.reset();
      toast(t("donation_thanks"));
      document.getElementById("result").innerHTML = `<h2>${t("donation_posted")}</h2>${donationCard(d)}
        <p><a href="#/browse?id=${encodeURIComponent(d.id)}">${t("track_it")}</a> · <a href="#/matches">${t("see_needed")}</a></p>`;
    });
  };
}

function pageRequest() {
  app.innerHTML = `
    <h1>${t("request_title")}</h1>
    <p class="sub">${t("request_sub")}</p>
    <div class="ai-box">
      <label>${t("describe_need")}
        <textarea id="free" placeholder="${t("ph_free")}"></textarea>
      </label>
      <div class="row"><span class="hint" id="ai-src">${t("powered_bedrock")}</span>
        <button class="btn secondary" id="parse">✨ ${t("fill_from_text")}</button></div>
    </div>
    <form class="card" id="f">
      <div class="grid2">
        <label>${t("f_requester")}<input name="requester_name" maxlength="100" /></label>
        <label>${t("f_for_whom")}<select name="requester_type">
          <option value="individual">${t("rt.individual")}</option><option value="shelter">${t("rt.shelter")}</option><option value="ngo">${t("rt.ngo")}</option></select></label>
        <label>${t("f_item")}<select name="item_type">${itemOptions()}</select></label>
        <label><span>${t("f_qty_needed")} <span class="req">*</span></span><input name="quantity" type="number" min="1" required /></label>
        <label>${t("f_people")}<input name="people_count" type="number" min="1" /></label>
        <label>${t("urgency_cap")}<select name="urgency"><option value="low">${t("urg.low")}</option><option value="medium" selected>${t("urg.medium")}</option><option value="high">${t("urg.high")}</option></select></label>
        <label><span>${t("f_location")} <span class="req">*</span></span><input name="location" required placeholder="${t("ph_location")}" /></label>
        <label>${t("f_city")}<input name="city" placeholder="${t("ph_city")}" /></label>
        <label>${t("f_contact")}<input name="contact" maxlength="100" /></label>
      </div>
      <input type="hidden" name="lat" /><input type="hidden" name="lon" /><input type="hidden" name="summary" />
      <div class="row">
        <button type="button" class="btn secondary" id="geo">📍 ${t("use_location")}</button>
        <button class="btn warn" type="submit">${t("submit_request")}</button>
      </div>
    </form>
    <div id="result"></div>`;
  const f = document.getElementById("f");
  const free = document.getElementById("free");
  document.getElementById("geo").onclick = (e) => useMyLocation(f, e.currentTarget);

  document.getElementById("parse").onclick = (e) => {
    const text = free.value.trim();
    if (!text) return toast(t("type_first"), "error");
    withBusy(e.currentTarget, async () => {
      const { parsed, source } = await BlanketRunAPI.parseText(text);
      for (const [k, v] of Object.entries(parsed)) if (v != null && f.elements[k]) f.elements[k].value = v;
      document.getElementById("ai-src").textContent = source === "bedrock" ? t("filled_bedrock") : t("filled_rules");
      toast(t("form_filled"));
    });
  };

  f.onsubmit = (e) => {
    e.preventDefault();
    withBusy(f.querySelector("[type=submit]"), async () => {
      const body = formData(f);
      if (free.value.trim()) body.free_text = free.value.trim();
      const r = await BlanketRunAPI.createRequest(body);
      f.reset(); free.value = "";
      toast(t("request_submitted"));
      document.getElementById("result").innerHTML = `<h2>${t("your_priority")}</h2>${requestCard(r)}
        <p class="hint">${t("priority_explain")}</p>
        <p><a href="#/browse?id=${encodeURIComponent(r.id)}">${t("track_it")}</a></p>`;
    });
  };
}

async function pageMatches() {
  app.innerHTML = `
    <div class="row"><h1>${t("matches_title")}</h1><div id="live-slot"></div></div>
    <p class="sub">${t("matches_sub")}</p>
    <div class="toolbar">
      <label>${t("max_distance")}<input id="maxd" type="number" min="0" placeholder="${t("ph_maxd")}" title="${t("zero_no_limit")}" /></label>
      <label>${t("f_item")}<select id="itype"><option value="">${t("all")}</option>${ITEM_TYPES.map((x) => `<option value="${x}">${esc(item(x))}</option>`).join("")}</select></label>
      <label>${t("volunteer_name")}<input id="vol" placeholder="${t("ph_volunteer")}" /></label>
      <button class="btn secondary" id="apply">${t("apply")}</button>
      <button class="btn secondary" id="refresh" title="${t("refresh_title")}">🌡 ${t("refresh_forecast")}</button>
    </div>
    <p class="hint" id="limit-note"></p>
    <div class="list" id="list"><div class="spinner">${t("loading")}</div></div>
    <h2>${t("needs_local")}</h2>
    <p class="hint">${t("needs_local_sub")}</p>
    <div class="list" id="unmatched"></div>`;
  const load = async (quiet) => {
    const list = document.getElementById("list");
    if (!list) return;
    if (!quiet) list.innerHTML = `<div class="spinner">${t("loading")}</div>`;
    try {
      const data = await BlanketRunAPI.getMatches({
        max_distance_km: document.getElementById("maxd").value,
        item_type: document.getElementById("itype").value,
      });
      document.getElementById("limit-note").textContent = data.max_distance_km == null
        ? t("limit_none") : t("limit_km", { km: data.max_distance_km });
      list.innerHTML = data.matches.map((m, i) => `
        <div class="card row">
          <div class="score">${esc(m.priority_score)}</div>
          <div class="grow">
            <div>${badge(m.priority_label)} <strong>${esc(m.quantity)} ${esc(item(m.item_type))}</strong>
              ${m.item_type_match ? "" : `<span class="badge status">${t("substitute")}</span>`}</div>
            <div style="margin-top:6px">${esc(m.donor_name)} · ${esc(m.donation_pickup_area)}
              <span class="arrow">→</span> ${esc(m.requester_name)} · ${esc(m.request_location)}</div>
            <div class="meta">${m.distance_km == null ? t("distance_unknown") : esc(m.distance_km) + " km"} · ${t("urgency")} ${esc(tv("urg", m.urgency))} · ${temp(m.min_temp_c)}</div>
          </div>
          <button class="btn" data-i="${i}">${t("assign")}</button>
        </div>`).join("") || `<div class="empty">${t("no_matches")}</div>`;
      list.querySelectorAll("button[data-i]").forEach((b) => (b.onclick = () => {
        const m = data.matches[Number(b.dataset.i)];
        withBusy(b, async () => {
          await BlanketRunAPI.createDistribution({
            donation_id: m.donation_id, request_id: m.request_id, quantity: m.quantity,
            volunteer_name: document.getElementById("vol").value.trim() || undefined,
          });
          toast(t("assigned_toast"));
          load();
        });
      }));
      document.getElementById("unmatched").innerHTML = data.unmatched_requests.map((u) => `
        <div class="card row"><div class="grow"><strong>${esc(u.location)}</strong>
          <div class="meta">${esc(t("still_needed_nearby", { n: u.still_needed, item: item(u.item_type) }))} · ${t("priority")} ${esc(u.priority_score)}</div></div>
          <a class="btn secondary small" href="#/donate">${t("donate")}</a></div>`).join("") || `<div class="empty">${t("all_matched")}</div>`;
    } catch (e) {
      if (!quiet) list.innerHTML = `<div class="empty">${t("load_failed")}: ${esc(e.message)}</div>`;
    }
  };
  document.getElementById("apply").onclick = () => load();
  document.getElementById("refresh").onclick = (e) => withBusy(e.currentTarget, async () => {
    const { updated } = await BlanketRunAPI.refreshPriority();
    toast(t("forecast_refreshed", { n: updated }));
    load();
  });
  setupLive(document.getElementById("live-slot"), load);
  load();
}

// ----- deliveries: status updates, WhatsApp share, CSV export -----
const NEXT = { assigned: ["dispatched", "cancelled"], dispatched: ["delivered", "cancelled"] };

function whatsappText(d, donation, request) {
  const lines = [
    `❄ Blanket Run - ${t("wa_delivery")} (${tv("status", d.status)})`,
    `${t("wa_items")}: ${d.quantity} ${item(d.item_type)}`,
    `${t("wa_pickup")}: ${d.donor_name || ""}, ${d.from_area || ""}${donation?.city ? ", " + donation.city : ""}${donation?.contact ? " (" + donation.contact + ")" : ""}`,
    `${t("wa_drop")}: ${d.requester_name || ""}, ${d.to_location || ""}${request?.city ? ", " + request.city : ""}${request?.contact ? " (" + request.contact + ")" : ""}`,
  ];
  if (d.volunteer_name) lines.push(`${t("wa_volunteer")}: ${d.volunteer_name}`);
  const pt = (o) => (o && o.lat != null && o.lon != null ? `https://www.google.com/maps?q=${o.lat},${o.lon}` : null);
  if (pt(donation)) lines.push(`${t("wa_pickup_map")}: ${pt(donation)}`);
  if (pt(request)) lines.push(`${t("wa_drop_map")}: ${pt(request)}`);
  lines.push(`${t("ref")}: ${d.id}`);
  return lines.join("\n");
}

function csvCell(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;               // stop spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function downloadCSV(items) {
  const cols = ["id", "status", "item_type", "quantity", "donor_name", "from_area", "requester_name", "to_location",
    "volunteer_name", "created_at", "updated_at", "delivered_at", "donation_id", "request_id"];
  const rows = [cols.join(",")].concat(items.map((d) => cols.map((c) => csvCell(d[c])).join(",")));
  const blob = new Blob(["\ufeff" + rows.join("\r\n")], { type: "text/csv;charset=utf-8" }); // BOM so Excel reads Hindi names
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `blanket-run-deliveries-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function pageDeliveries() {
  const statuses = ["", "assigned", "dispatched", "delivered", "cancelled"];
  let current = "", lastItems = [];
  app.innerHTML = `
    <div class="row"><h1>${t("deliveries_title")}</h1><div id="live-slot"></div></div>
    <p class="sub">${t("deliveries_sub")}</p>
    <div class="row" style="margin-bottom:6px">
      <div class="tabs" id="tabs">${statuses.map((s) => `<button data-s="${s}" class="${s === "" ? "active" : ""}">${s ? tv("status", s) : t("all")}</button>`).join("")}</div>
      <button class="btn secondary small" id="csv">⬇ ${t("export_csv")}</button>
    </div>
    <div class="list" id="list"></div>`;
  const load = async (quiet) => {
    const list = document.getElementById("list");
    if (!list) return;
    if (!quiet) list.innerHTML = `<div class="spinner">${t("loading")}</div>`;
    try {
      const [dist, don, req] = await Promise.all([
        BlanketRunAPI.listDistributions(current), BlanketRunAPI.listDonations(), BlanketRunAPI.listRequests(),
      ]);
      const donById = Object.fromEntries(don.items.map((x) => [x.id, x]));
      const reqById = Object.fromEntries(req.items.map((x) => [x.id, x]));
      lastItems = dist.items;
      list.innerHTML = dist.items.map((d) => `
        <div class="card row">
          <div class="grow">
            <div>${statusBadge(d.status)} <strong>${esc(d.quantity)} ${esc(item(d.item_type))}</strong>
              ${d.volunteer_name ? ` · ${t("volunteer")} ${esc(d.volunteer_name)}` : ""}</div>
            <div style="margin-top:6px">${esc(d.donor_name)} · ${esc(d.from_area)} <span class="arrow">→</span> ${esc(d.requester_name)} · ${esc(d.to_location)}</div>
            <div class="history">${(d.history || []).map((h) => `${esc(tv("status", h.status))} ${esc(when(h.at))}${h.note ? " (" + esc(h.note) + ")" : ""}`).join(" → ")}</div>
          </div>
          <div class="row">
            <a class="btn small wa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(whatsappText(d, donById[d.donation_id], reqById[d.request_id]))}">💬 ${t("share_whatsapp")}</a>
            ${(NEXT[d.status] || []).map((s) =>
              `<button class="btn small ${s === "cancelled" ? "danger" : ""}" data-id="${esc(d.id)}" data-to="${s}">${t("act." + s)}</button>`).join("")}
          </div>
        </div>`).join("") || `<div class="empty">${t("no_deliveries")}</div>`;
      list.querySelectorAll("button[data-id]").forEach((b) => (b.onclick = () => {
        if (b.dataset.to === "cancelled" && !confirm(t("confirm_cancel"))) return;
        withBusy(b, async () => {
          await BlanketRunAPI.updateDistribution(b.dataset.id, b.dataset.to);
          toast(t("marked", { status: tv("status", b.dataset.to) }));
          load();
        });
      }));
    } catch (e) {
      if (!quiet) list.innerHTML = `<div class="empty">${t("load_failed")}: ${esc(e.message)}</div>`;
    }
  };
  document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => {
    current = b.dataset.s;
    document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("active", x === b));
    load();
  }));
  document.getElementById("csv").onclick = () => {
    if (!lastItems.length) return toast(t("nothing_to_export"), "error");
    downloadCSV(lastItems);
    toast(t("csv_done", { n: lastItems.length }));
  };
  setupLive(document.getElementById("live-slot"), load);
  load();
}

// ---------- router ----------
const routes = {
  "/": pageOverview, "/donate": pageDonate, "/request": pageRequest, "/matches": pageMatches,
  "/deliveries": pageDeliveries, "/map": pageMap, "/impact": pageImpact, "/browse": pageBrowse,
};
function routeInfo() {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [path, qs] = raw.split("?");
  return { path, params: new URLSearchParams(qs || "") };
}
function renderChrome() {
  document.documentElement.lang = currentLang();
  document.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
  const mode = document.getElementById("mode-badge");
  mode.textContent = window.BR_CONFIG.USE_MOCK ? t("mode_mock") : t("mode_live");
  mode.className = `mode ${window.BR_CONFIG.USE_MOCK ? "mock" : "live"}`;
  document.getElementById("lang-btn").textContent = currentLang() === "hi" ? "English" : "हिंदी";
}
function render() {
  stopLive();
  if (window.teardownMap) window.teardownMap();
  const { path, params } = routeInfo();
  renderChrome();
  (routes[path] || pageOverview)(params);
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === "#" + path));
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", render);
document.getElementById("lang-btn").onclick = () => { setLang(currentLang() === "hi" ? "en" : "hi"); render(); };

if (window.BR_CONFIG.USE_MOCK) {
  const reset = document.getElementById("reset-mock");
  reset.hidden = false;
  reset.onclick = () => { MockAPI.reset(); toast(t("demo_reset")); render(); };
}
render();
